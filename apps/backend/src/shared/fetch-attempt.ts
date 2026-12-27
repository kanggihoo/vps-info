/**
 * Fetch Attempt 한 번: 시도를 기록하고, Handler를 부르고, 새 Entry를 저장하고, 결과를 Feed에 반영한다.
 * Ranked Feed면 이번에 본 순위표를 Rank Snapshot으로 함께 저장한다(ADR-0009).
 */
import { SpanStatusCode } from '@opentelemetry/api';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { database } from '../db/database-client.ts';
import { collectionError, entry, feed, fetchAttempt, rankSnapshot } from '../db/schema.ts';
import { enqueueNotifications, notificationEvents } from '../notifications/outbox.ts';
import type { FeedDefinition } from '../feed-definitions.ts';
import type { EntryDraft } from './entry-draft.ts';
import { planFetchResult, resolveRankLimit, type PlannedRankSnapshotItem } from './fetch-result-plan.ts';
import { computeNextRunAt } from './next-run-time.ts';
import { traceWork } from './tracing.ts';
import { logger } from './logger.ts';

/** `runFetchAttempt`의 결과. 성공은 새로 저장된 Entry 수, 실패는 Fetch Attempt에 기록된 실패, 건너뜀은 시도 자체를 시작하지 않았다는 뜻이다. */
export type FetchAttemptResult = { status: 'success'; inserted: number } | { status: 'failed' } | { status: 'skipped' };

/** `runFetchAttempt` 옵션. */
export type FetchAttemptOptions = {
  /** collector 실행에서는 true. 일시정지·스케줄 변경을 실행 직전에 다시 확인한다. 수동 요청이 있으면 일시정지·기한과 상관없이 실행한다. */
  onlyWhenDue?: boolean;
};

/** Feed 정의와 가져올 순위 수를 받아 EntryDraft 목록을 가져오는 함수. 테스트에서는 가짜 함수로 바꿔 넣는다. */
export type EntryFetcher = (definition: FeedDefinition, rankLimit: number | undefined) => Promise<EntryDraft[]>;

/**
 * Feed 하나를 한 번 수집한다. 실패해도 예외를 밖으로 던지지 않고 Fetch Attempt에 기록한다.
 * 주기·연속 실패 수·`rank_limit`은 Feed 행을 잠근 뒤 그 안에서 읽은 값만 쓴다. 호출자가 미리 읽은 값은 받지 않는다.
 *
 * @param fetchEntries - EntryDraft를 가져오는 함수. 수집기는 등록된 Handler 호출(`collector/registered-handler-fetcher.ts`)을, ingest API는 받은 목록을 넘긴다.
 * @returns 성공이면 새로 저장된 Entry 수, 실패면 `failed`, 실행 조건이 바뀌었거나 이미 실행 중이면 `skipped`.
 */
export async function runFetchAttempt(
  definition: FeedDefinition,
  fetchEntries: EntryFetcher,
  options: FetchAttemptOptions = {},
): Promise<FetchAttemptResult> {
  return traceWork('feed.fetch', { attributes: { 'feed.id': definition.id } }, async (span) => {
    const start = performance.now();
    const result = await executeAttempt(definition, fetchEntries, options, start);
    span.setAttribute('fetch.status', result.status);
    if (result.status === 'failed') span.setStatus({ code: SpanStatusCode.ERROR });
    if (result.status === 'success') {
      span.setAttribute('fetch.inserted', result.inserted);
      logger.info({ event: 'feed.fetch', outcome: 'success', feedId: definition.id, inserted: result.inserted, durationMs: performance.now() - start }, 'Feed 수집 완료');
    }
    return result;
  });
}

async function executeAttempt(
  definition: FeedDefinition, fetchEntries: EntryFetcher, { onlyWhenDue = false }: FetchAttemptOptions, start: number,
): Promise<FetchAttemptResult> {
  // API의 수동 요청과 같은 Feed 행을 잠근다. 요청 소비와 running 기록 사이에 중복 요청이 들어올 틈을 없앤다.
  const started = await database.transaction(async (transaction) => {
    const [current] = await transaction.select({
      intervalMinutes: feed.intervalMinutes, consecutiveFailures: feed.consecutiveFailures, rankLimit: feed.rankLimit,
      nextRunAt: feed.nextRunAt, paused: feed.paused, manualRequestedAt: feed.manualRequestedAt, scheduleRevision: feed.scheduleRevision,
    }).from(feed).where(eq(feed.id, definition.id)).for('update');
    if (!current) return null; // 대상 선정 후 관리자가 삭제한 Feed도 건너뛴다.
    if (onlyWhenDue && !current.manualRequestedAt && (current.paused || current.nextRunAt > new Date())) return null;
    const [running] = await transaction.select({ id: fetchAttempt.id }).from(fetchAttempt)
      .where(and(eq(fetchAttempt.feedId, definition.id), eq(fetchAttempt.status, 'running'))).limit(1);
    if (running) return null;
    const [attempt] = await transaction.insert(fetchAttempt).values({ feedId: definition.id, status: 'running' }).returning({ id: fetchAttempt.id });
    await transaction.update(feed).set({ manualRequestedAt: null }).where(eq(feed.id, definition.id));
    return { attempt, current };
  });
  if (!started) return { status: 'skipped' };
  const { attempt, current } = started;
  const scheduleRevision = current.scheduleRevision;

  try {
    const rankLimit = resolveRankLimit(definition, current.rankLimit);
    const fetchedDrafts = await fetchEntries(definition, rankLimit);
    const plan = planFetchResult(fetchedDrafts, {
      rankLimit, allowEmpty: definition.allowEmpty, publishedSince: definition.publishedSince, contestSince: definition.contestSince,
    });

    let wake = false;
    const result = await database.transaction(async (transaction) => {
      // 중단 정리와 같은 행을 잠가 먼저 확정한 결과만 Entry와 순위표에 반영한다.
      const [running] = await transaction.select({ id: fetchAttempt.id }).from(fetchAttempt)
        .where(and(eq(fetchAttempt.id, attempt.id), eq(fetchAttempt.status, 'running'))).for('update');
      if (!running) return { status: 'failed' } as const;
      // allowEmpty인 Feed는 0건도 성공이다. 빈 목록은 INSERT할 수 없으므로 건너뛴다.
      const inserted =
        plan.entries.length === 0
          ? []
          : await transaction
              .insert(entry)
              .values(plan.entries.map((plannedEntry) => ({ feedId: definition.id, ...plannedEntry })))
              .onConflictDoNothing()
              .returning({ id: entry.id });
      if (plan.rankSnapshot) await insertRankSnapshot(transaction, definition.id, attempt.id, plan.rankSnapshot);
      const now = new Date();
      if (definition.notification) {
        wake = await enqueueNotifications(transaction, definition.id, definition.notification, plan.entries, inserted, now);
      }
      await transaction
        .update(fetchAttempt)
        .set({ status: 'success', finishedAt: now, insertedEntryCount: inserted.length })
        .where(eq(fetchAttempt.id, attempt.id));
      await transaction
        .update(feed)
        .set({ consecutiveFailures: 0, nextRunAt: sql`case when ${feed.scheduleRevision} = ${scheduleRevision} then ${computeNextRunAt(0, current.intervalMinutes, now)}::timestamptz else ${feed.nextRunAt} end` })
        .where(eq(feed.id, definition.id));
      return { status: 'success', inserted: inserted.length } as const;
    });
    if (wake) notificationEvents.emit('ready');
    return result;
  } catch (error) {
    const consecutiveFailures = current.consecutiveFailures + 1;
    const now = new Date();
    const recorded = await database.transaction(async (transaction) => {
      const [failed] = await transaction
        .update(fetchAttempt)
        .set({ status: 'failed', finishedAt: now, errorMessage: String(error) })
        .where(and(eq(fetchAttempt.id, attempt.id), eq(fetchAttempt.status, 'running')))
        .returning({ id: fetchAttempt.id });
      if (!failed) return false;
      await transaction.insert(collectionError).values({
        feedId: definition.id, attemptId: attempt.id, message: String(error), occurredAt: now,
      });
      await transaction
        .update(feed)
        .set({ consecutiveFailures, nextRunAt: sql`case when ${feed.scheduleRevision} = ${scheduleRevision} then ${computeNextRunAt(consecutiveFailures, current.intervalMinutes, now)}::timestamptz else ${feed.nextRunAt} end` })
        .where(eq(feed.id, definition.id));
      return true;
    });
    if (recorded) logger.error({
      event: 'feed.fetch', outcome: 'failed', feedId: definition.id, consecutiveFailures, durationMs: performance.now() - start, err: error,
    }, '수집 실패');
    return { status: 'failed' };
  }
}

/** 트랜잭션 안에서 쓰는 DB 핸들. */
type Transaction = Parameters<Parameters<typeof database.transaction>[0]>[0];

/**
 * 계획된 순위표를 Rank Snapshot으로 저장한다. Rank는 계획의 순서다(ADR-0009).
 * 방금 저장했거나 이미 있던 Entry의 id를 Dedup Key로 찾는다.
 */
async function insertRankSnapshot(transaction: Transaction, feedId: string, fetchAttemptId: number, items: PlannedRankSnapshotItem[]) {
  if (items.length === 0) return;
  const storedEntries = await transaction
    .select({ id: entry.id, dedupKey: entry.dedupKey })
    .from(entry)
    .where(and(eq(entry.feedId, feedId), inArray(entry.dedupKey, items.map((item) => item.dedupKey))));
  const entryIdsByDedupKey = new Map(storedEntries.map((storedEntry) => [storedEntry.dedupKey, storedEntry.id]));
  const rows = items.flatMap((item) => {
    const entryId = entryIdsByDedupKey.get(item.dedupKey);
    return entryId === undefined ? [] : [{ fetchAttemptId, entryId, metrics: item.metrics }];
  });
  if (rows.length === 0) return;
  await transaction.insert(rankSnapshot).values(rows.map((row, index) => ({ ...row, rank: index + 1 })));
}

/** 수집기가 시작할 때 부른다. 이전 프로세스가 도중에 죽어 `running`으로 남은 시도를 실패로 정리한다. */
export async function markInterruptedAttemptsFailed(): Promise<void> {
  const message = '수집기가 시도 도중에 종료됐습니다';
  await database.transaction(async (transaction) => {
    const now = new Date();
    const interrupted = await transaction.update(fetchAttempt)
      .set({ status: 'failed', finishedAt: now, errorMessage: message })
      .where(eq(fetchAttempt.status, 'running'))
      .returning({ feedId: fetchAttempt.feedId, attemptId: fetchAttempt.id });
    if (!interrupted.length) return;
    await transaction.insert(collectionError).values(interrupted.map((row) => ({ ...row, message, occurredAt: now })));
    for (const { feedId } of interrupted) {
      const [current] = await transaction.select({
        failures: feed.consecutiveFailures, interval: feed.intervalMinutes, nextRunAt: feed.nextRunAt,
      }).from(feed).where(eq(feed.id, feedId)).for('update');
      const consecutiveFailures = current.failures + 1;
      // 중단된 프로세스의 scheduleRevision을 알 수 없으므로 이미 잡힌 미래 일정은 보존한다.
      await transaction.update(feed).set({
        consecutiveFailures,
        nextRunAt: current.nextRunAt > now ? current.nextRunAt : computeNextRunAt(consecutiveFailures, current.interval, now),
      }).where(eq(feed.id, feedId));
    }
  });
}
