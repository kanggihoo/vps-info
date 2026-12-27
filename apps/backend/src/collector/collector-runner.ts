/** 상주 모드에서는 목록 수집과 본문 미리 수집을 독립적으로 실행한다(ADR-0004, ADR-0023). */
import type { EventEmitter } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { feedDefinitions, findFeedDefinition } from '../feed-definitions.ts';
import type { OriginalPageFetcher } from '@trendboda/reader/original-page';
import { startPublisher } from '../notifications/worker.ts';
import { startCollectorHeartbeat } from './collector-heartbeat.ts';
import { runContentPrefetchTurn } from './content-prefetch.ts';
import { insertMissingFeeds, runDueFeeds, runFeedOnce } from './feed-scheduler.ts';
import { type EntryFetcher, markInterruptedAttemptsFailed } from '../shared/fetch-attempt.ts';
import { logger } from '../shared/logger.ts';

const DUE_CHECK_INTERVAL_MILLISECONDS = 30_000;
const PREFETCH_INTERVAL_MILLISECONDS = 5000;

async function repeat(signal: AbortSignal, interval: number, turn: () => Promise<unknown>) {
  while (!signal.aborted) {
    await turn();
    try {
      await sleep(interval, undefined, { signal });
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }
}

/** --once는 해당 Feed만 실행한다. 상주 중 종료 신호는 대기만 깨우고 진행 중인 턴은 끝까지 기다린다. */
export async function runCollector(commandLineArguments: string[], {
  signals = process, fetchOriginalPage, fetchEntries,
}: { signals?: EventEmitter; fetchOriginalPage?: OriginalPageFetcher; fetchEntries?: EntryFetcher } = {}) {
  await insertMissingFeeds(feedDefinitions);
  const once = commandLineArguments.indexOf('--once');
  if (once !== -1) {
    const feedId = commandLineArguments[once + 1];
    const definition = findFeedDefinition(feedId);
    if (!definition) throw new Error(`선언되지 않은 Feed입니다: ${feedId}`);
    const result = await runFeedOnce(definition, fetchEntries);
    logger.info({ feedId, ...result }, '단발 수집 종료');
    return;
  }

  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  signals.on('SIGTERM', stop);
  signals.on('SIGINT', stop);
  try {
    await markInterruptedAttemptsFailed();
    const stopHeartbeat = await startCollectorHeartbeat();
    const stopPublisher = startPublisher();
    logger.info({ feeds: feedDefinitions.length }, '수집기 시작');
    const content = repeat(shutdown.signal, PREFETCH_INTERVAL_MILLISECONDS, () =>
      runContentPrefetchTurn({ fetchOriginalPage, now: () => new Date() }).catch((error: unknown) => {
        logger.error({ err: error }, '본문 미리 수집 턴 실패');
      }));
    try {
      await repeat(shutdown.signal, DUE_CHECK_INTERVAL_MILLISECONDS, () => runDueFeeds(feedDefinitions, fetchEntries, shutdown.signal));
    } finally {
      stop();
      await Promise.all([content, stopPublisher?.()]);
      await stopHeartbeat();
    }
  } finally {
    signals.off('SIGTERM', stop);
    signals.off('SIGINT', stop);
  }
  logger.info('수집기 종료');
}
