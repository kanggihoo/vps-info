/** 상주 모드에서는 목록 수집과 본문 미리 수집을 독립적으로 실행한다(ADR-0004, ADR-0023). */
import type { EventEmitter } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { feedDefinitions, findFeedDefinition } from '../feed-definitions.ts';
import type { OriginalPageFetcher } from '@trendboda/reader/original-page';
import { startPublisher } from '../notifications/worker.ts';
import { startCollectorHeartbeat } from './collector-heartbeat.ts';
import { runContentPrefetchTurn } from './content-prefetch.ts';
import { insertMissingFeeds, runDueFeeds } from './feed-scheduler.ts';
import { fetchEntriesWithRegisteredHandler } from './registered-handler-fetcher.ts';
import { type EntryFetcher, markInterruptedAttemptsFailed, runFetchAttempt } from '../shared/fetch-attempt.ts';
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

/** 시작할 때 모든 선언을 한 번 등록한다. --once는 지정한 Feed의 수집 결과를 반환하고 상주 모드는 종료 신호를 기다린다. */
export async function runCollector(commandLineArguments: string[], {
  signals = process, fetchOriginalPage, fetchEntries = fetchEntriesWithRegisteredHandler,
}: { signals?: EventEmitter; fetchOriginalPage?: OriginalPageFetcher; fetchEntries?: EntryFetcher } = {}) {
  await insertMissingFeeds(feedDefinitions);
  const once = commandLineArguments.indexOf('--once');
  if (once !== -1) {
    const feedId = commandLineArguments[once + 1];
    const definition = findFeedDefinition(feedId);
    if (!definition) throw new Error(`선언되지 않은 Feed입니다: ${feedId}`);
    const result = await runFetchAttempt(definition, fetchEntries);
    logger.info({ feedId, ...result }, '단발 수집 종료');
    return result;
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
