/** 관리자 API가 쓰는 DB 조회·변경. 라우트(`admin-routes.ts`)는 입력 검증과 HTTP 응답만 맡는다(ADR-0017). */
import { and, desc, eq, gt, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { AdminAttemptPage, AdminFetchAttempt, AdminOverview, DeleteFeedRequest, UpdateAdminFeedRequest } from '@trendboda/api-types';
import { computeNextRunAt } from '../../shared/next-run-time.ts';
import { database } from '../../db/database-client.ts';
import { collectionError, collectorHeartbeat, contentDomainCircuit as circuit, deletedFeed, entry, entryContent, feed, fetchAttempt, rankSnapshot } from '../../db/schema.ts';
import { feedDefinitions, feedKind, supportsContentPrefetch } from '../../feed-definitions.ts';
import { loadUnreadErrors } from './admin-errors.ts';
import { describeCollectorStatus } from './collector-status.ts';

const extractionFailure = and(eq(entryContent.status, 'failed'), inArray(entryContent.errorReason, ['empty', 'encoding']));

const attemptColumns = {
  id: fetchAttempt.id, feedId: fetchAttempt.feedId, status: fetchAttempt.status, startedAt: fetchAttempt.startedAt,
  finishedAt: fetchAttempt.finishedAt, insertedEntryCount: fetchAttempt.insertedEntryCount, errorMessage: fetchAttempt.errorMessage,
};

function toAttempt(row: typeof fetchAttempt.$inferSelect): AdminFetchAttempt {
  return { ...row, startedAt: row.startedAt.toISOString(), finishedAt: row.finishedAt?.toISOString() ?? null };
}

/** 관리 화면 첫 화면: Feed별 운영 상태, 수집기 상태, 미확인 오류, 막힌 원문 도메인을 모은다. */
export async function loadAdminOverview(): Promise<AdminOverview> {
  const rows = await database.select({ id: feed.id, intervalMinutes: feed.intervalMinutes, nextRunAt: feed.nextRunAt,
    prefetchContent: feed.prefetchContent, paused: feed.paused, manualRequestedAt: feed.manualRequestedAt, consecutiveFailures: feed.consecutiveFailures }).from(feed);
  const totals = await database.select({
    id: entry.feedId, entryCount: sql<number>`count(*)::int`,
    storedCount: sql<number>`count(*) filter (where ${entryContent.status} = 'ready')::int`,
    extractionFailureCount: sql<number>`count(*) filter (where ${extractionFailure})::int`,
    bookmarkCount: sql<number>`count(${entry.bookmarkedAt})::int`,
  }).from(entry).leftJoin(entryContent, eq(entry.id, entryContent.entryId)).groupBy(entry.feedId);
  const counts = new Map(totals.map(({ id, ...values }) => [id, values]));
  const latest = await database.selectDistinctOn([fetchAttempt.feedId], attemptColumns).from(fetchAttempt)
    .orderBy(fetchAttempt.feedId, desc(fetchAttempt.id));
  const successes = await database.select({ feedId: fetchAttempt.feedId, lastSuccessAt: sql<Date | string | null>`max(${fetchAttempt.finishedAt})` })
    .from(fetchAttempt).where(eq(fetchAttempt.status, 'success')).groupBy(fetchAttempt.feedId);
  const [heartbeat] = await database.select({ lastSeenAt: collectorHeartbeat.lastSeenAt, stoppedAt: collectorHeartbeat.stoppedAt })
    .from(collectorHeartbeat).where(eq(collectorHeartbeat.id, 'main'));
  const [running] = await database.select({ feedId: fetchAttempt.feedId }).from(fetchAttempt)
    .where(eq(fetchAttempt.status, 'running')).orderBy(desc(fetchAttempt.id)).limit(1);
  const circuits = await database.select({ domain: circuit.domain, state: circuit.state, consecutiveFailures: circuit.consecutiveFailures,
    openedUntil: circuit.openedUntil, nextAllowedAt: circuit.nextAllowedAt, lastError: circuit.lastError, updatedAt: circuit.updatedAt })
    .from(circuit).where(or(ne(circuit.state, 'closed'), gt(circuit.consecutiveFailures, 0)))
    .orderBy(desc(circuit.updatedAt), circuit.domain);
  const rowsById = new Map(rows.map((row) => [row.id, row]));
  const latestById = new Map(latest.map((row) => [row.feedId, toAttempt(row)]));
  const successesById = new Map(successes.map((row) => [row.feedId, row.lastSuccessAt ? new Date(row.lastSuccessAt).toISOString() : null]));
  return {
    unreadErrors: await loadUnreadErrors(),
    contentDomainCircuits: circuits.map(({ nextAllowedAt, ...row }) => ({ ...row,
      openedUntil: (row.openedUntil ?? nextAllowedAt)?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString() })),
    collector: describeCollectorStatus(heartbeat, running?.feedId ?? null),
    feeds: feedDefinitions.flatMap((definition) => {
      const row = rowsById.get(definition.id);
      return row ? [{ ...row, title: definition.title, rss: definition.handler === 'rss', kind: feedKind(definition), scheduledExternally: definition.scheduledExternally === true,
        ...(counts.get(row.id) ?? { entryCount: 0, storedCount: 0, extractionFailureCount: 0, bookmarkCount: 0 }),
        prefetchContentSupported: supportsContentPrefetch(definition),
        nextRunAt: row.nextRunAt.toISOString(), manualRequestedAt: row.manualRequestedAt?.toISOString() ?? null,
        latestAttempt: latestById.get(row.id) ?? null, lastSuccessAt: successesById.get(row.id) ?? null }] : [];
    }),
  };
}

/**
 * Feed의 주기·일시정지·본문 미리 수집 설정을 바꾼다. Feed 행을 잠근 뒤 현재 값에 덮어쓴다.
 * 주기나 일시정지가 바뀌면 다음 실행 시각을 다시 잡고 `scheduleRevision`을 올려, 실행 중인 Fetch Attempt가 옛 일정으로 덮어쓰지 않게 한다.
 * 일시정지를 풀면 바로 실행되도록 지금으로, 주기만 바꾸면 연속 실패 수를 반영한 새 주기로 잡는다.
 *
 * @returns Feed 행이 없으면 `false`
 */
export async function updateFeedSettings(feedId: string, changes: UpdateAdminFeedRequest): Promise<boolean> {
  return database.transaction(async (transaction) => {
    const [current] = await transaction.select({ intervalMinutes: feed.intervalMinutes, consecutiveFailures: feed.consecutiveFailures, paused: feed.paused,
      nextRunAt: feed.nextRunAt, scheduleRevision: feed.scheduleRevision }).from(feed).where(eq(feed.id, feedId)).for('update');
    if (!current) return false;
    const { intervalMinutes = current.intervalMinutes, paused = current.paused, prefetchContent } = changes;
    if (changes.intervalMinutes === undefined && changes.paused === undefined) {
      if (prefetchContent !== undefined) await transaction.update(feed).set({ prefetchContent }).where(eq(feed.id, feedId));
      return true;
    }
    const now = new Date();
    const nextRunAt = current.paused && !paused ? now : changes.intervalMinutes !== undefined
      ? computeNextRunAt(current.consecutiveFailures, intervalMinutes, now) : current.nextRunAt;
    await transaction.update(feed).set({ intervalMinutes, paused, prefetchContent, nextRunAt, scheduleRevision: current.scheduleRevision + 1 }).where(eq(feed.id, feedId));
    return true;
  });
}

/** 수동 수집 요청 결과. `missing`은 Feed 행 없음, `duplicate`는 이미 대기 중이거나 실행 중이라는 뜻이다. */
export type ManualFetchRequestResult = 'accepted' | 'duplicate' | 'missing';

/** collector가 다음 확인 때 실행하도록 Feed에 수동 수집 요청을 남긴다(ADR-0017). 요청 확인과 기록을 같은 행 잠금 안에서 한다. */
export async function requestManualFetch(feedId: string): Promise<ManualFetchRequestResult> {
  return database.transaction(async (transaction) => {
    const [current] = await transaction.select({ manualRequestedAt: feed.manualRequestedAt }).from(feed).where(eq(feed.id, feedId)).for('update');
    if (!current) return 'missing';
    const [running] = await transaction.select({ id: fetchAttempt.id }).from(fetchAttempt)
      .where(and(eq(fetchAttempt.feedId, feedId), eq(fetchAttempt.status, 'running'))).limit(1);
    if (current.manualRequestedAt || running) return 'duplicate';
    await transaction.update(feed).set({ manualRequestedAt: new Date() }).where(eq(feed.id, feedId));
    return 'accepted';
  });
}

/** Fetch Attempt 목록 조회 조건. `before`보다 작은 id를 최신순으로 `limit`개 읽는다. */
export type FetchAttemptPageQuery = { before?: number; status?: 'success' | 'failed'; limit: number };

/**
 * Feed의 Fetch Attempt를 최신순으로 한 페이지 읽는다. 미확인 오류가 있는 시도는 그 오류 id를 함께 준다.
 *
 * @returns 한 페이지와, 더 있으면 다음 페이지의 `before`
 */
export async function listFetchAttempts(feedId: string, { before, status, limit }: FetchAttemptPageQuery): Promise<AdminAttemptPage> {
  const rows = await database.select({ ...attemptColumns, unreadErrorId: collectionError.id }).from(fetchAttempt)
    .leftJoin(collectionError, and(eq(fetchAttempt.id, collectionError.attemptId), isNull(collectionError.readAt)))
    .where(and(eq(fetchAttempt.feedId, feedId),
      before === undefined ? undefined : lt(fetchAttempt.id, before), status === undefined ? undefined : eq(fetchAttempt.status, status)))
    .orderBy(desc(fetchAttempt.id)).limit(limit + 1);
  const page = rows.slice(0, limit);
  return { attempts: page.map(toAttempt), nextBefore: rows.length > limit ? page.at(-1)!.id : null };
}

/** 수집 시작과 삭제를 직렬화하고 Feed에 속한 데이터만 한 트랜잭션에서 제거한다(ADR-0017). */
export async function deleteFeed({ id, entryCount, bookmarkCount }: DeleteFeedRequest) {
  return database.transaction(async (transaction) => {
    // insertMissingFeeds와 같은 순서로 잠근다. 등록과 삭제가 서로를 추월하지 않는다.
    await transaction.execute(sql`lock table ${deletedFeed} in share row exclusive mode`);
    const [current] = await transaction.select({ id: feed.id }).from(feed).where(eq(feed.id, id)).for('update');
    if (!current) return 'missing';
    const [running] = await transaction.select({ id: fetchAttempt.id }).from(fetchAttempt)
      .where(and(eq(fetchAttempt.feedId, id), eq(fetchAttempt.status, 'running'))).limit(1);
    if (running) return 'running';
    // 확인한 Bookmark 수와 실제 삭제 사이에도 다른 탭의 변경을 허용하지 않는다.
    const locked = transaction.select({ bookmarkedAt: entry.bookmarkedAt }).from(entry)
      .where(eq(entry.feedId, id)).for('update').as('locked');
    const [scope] = await transaction.select({ entries: sql<number>`count(*)::int`, bookmarks: sql<number>`count(${locked.bookmarkedAt})::int` })
      .from(locked);
    if (scope.entries !== entryCount || scope.bookmarks !== bookmarkCount) return 'changed';

    await transaction.insert(deletedFeed).values({ id });
    const attempts = transaction.select({ id: fetchAttempt.id }).from(fetchAttempt).where(eq(fetchAttempt.feedId, id));
    await transaction.delete(rankSnapshot).where(inArray(rankSnapshot.fetchAttemptId, attempts));
    // rank_view, entry_content, entry_translation, collection_error는 FK로 함께 삭제된다.
    await transaction.delete(fetchAttempt).where(eq(fetchAttempt.feedId, id));
    await transaction.delete(entry).where(eq(entry.feedId, id));
    await transaction.delete(feed).where(eq(feed.id, id));
    return 'deleted';
  });
}

/** 자동 저장이 켜진 Feed의 추출 실패만 기존 재시도 대기열에 돌려놓는다. 오류 이력과 읽음 상태는 유지한다. */
export async function retryContentExtraction(feedId: string) {
  return database.transaction(async (transaction) => {
    const [current] = await transaction.select({ paused: feed.paused, enabled: feed.prefetchContent })
      .from(feed).where(eq(feed.id, feedId)).for('share');
    if (!current) return 'missing';
    if (!current.enabled || current.paused) return 'disabled';
    const entries = transaction.select({ id: entry.id }).from(entry).where(eq(entry.feedId, feedId));
    const queued = await transaction.update(entryContent)
      .set({ status: 'deferred', attemptCount: 0, nextRetryAt: sql`now()` })
      .where(and(inArray(entryContent.entryId, entries), extractionFailure))
      .returning({ id: entryContent.entryId });
    return queued.length;
  });
}
