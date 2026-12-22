/**
 * 어떤 Feed를 언제 수집할지 정한다: 선언된 Feed를 DB에 등록하고, 기한이 된 Feed를 순차로 실행한다(ADR-0004).
 */
import { and, asc, eq, isNotNull, lte, or, sql } from 'drizzle-orm';
import { database } from '../db/database-client.ts';
import { deletedFeed, feed } from '../db/schema.ts';
import { type FeedDefinition, initialContentPrefetchFeeds } from '../feed-definitions.ts';
import { type EntryFetcher, type FetchAttemptResult, runFetchAttempt } from '../shared/fetch-attempt.ts';
import { logger } from '../shared/logger.ts';
import { fetchEntriesWithRegisteredHandler } from './registered-handler-fetcher.ts';

/**
 * 코드에 선언된 Feed 중 DB에 없는 것만 넣는다. 이미 있는 Feed의 주기는 덮어쓰지 않는다(ADR-0004).
 * `rank_limit`도 비어 있을 때만 채운다. Standard Feed였다가 Ranked Feed로 바뀐 Feed가 여기에 해당한다(ADR-0009).
 */
export async function insertMissingFeeds(definitions: FeedDefinition[]): Promise<void> {
  if (definitions.length === 0) return;
  await database.transaction(async (transaction) => {
    // 삭제와 등록 사이에 오래된 선언으로 Feed가 다시 생기지 않도록 삭제 목록을 먼저 잠근다.
    await transaction.execute(sql`lock table ${deletedFeed} in share mode`);
    const removed = await transaction.select({ id: deletedFeed.id }).from(deletedFeed);
    const excluded = new Set(removed.map(({ id }) => id));
    const active = definitions.filter(({ id }) => !excluded.has(id));
    if (!active.length) return;
    await transaction.insert(feed)
      .values(
        active.map((definition) => ({
          id: definition.id,
          intervalMinutes: definition.intervalMinutes,
          prefetchContent: initialContentPrefetchFeeds.has(definition.id),
          rankLimit: definition.kind === 'ranked' ? definition.rankLimit : null,
        })),
      )
      .onConflictDoUpdate({
        target: feed.id,
        set: { rankLimit: sql`excluded.rank_limit` },
        setWhere: sql`${feed.rankLimit} is null and excluded.rank_limit is not null`,
      });
  });
}

/**
 * 자동 수집 기한이 된 Feed와 수동 요청을 하나씩 수집한다. 일시정지는 자동 수집만 막는다(ADR-0017).
 * 선언에서 빠진 Feed 및 실행 직전 상태가 바뀐 Feed는 건너뛴다.
 *
 * @returns 실제로 수집을 시도한 Feed의 id 목록
 */
export async function runDueFeeds(
  definitions: FeedDefinition[],
  fetchEntries: EntryFetcher = fetchEntriesWithRegisteredHandler,
  signal?: AbortSignal,
): Promise<string[]> {
  const definitionsById = new Map(definitions.map((definition) => [definition.id, definition]));
  const dueFeeds = await database
    .select({ id: feed.id })
    .from(feed)
    .where(or(isNotNull(feed.manualRequestedAt), and(eq(feed.paused, false), lte(feed.nextRunAt, sql`now()`))))
    .orderBy(asc(feed.nextRunAt));
  const attemptedFeedIds: string[] = [];
  for (const dueFeed of dueFeeds) {
    if (signal?.aborted) break;
    const definition = definitionsById.get(dueFeed.id);
    if (!definition) continue;
    const result = await runFetchAttempt(definition, fetchEntries, { onlyWhenDue: true });
    if (result.status === 'skipped') continue;
    attemptedFeedIds.push(dueFeed.id);
    if (result.status === 'success') logger.info({ feedId: dueFeed.id, inserted: result.inserted }, 'Feed 수집 완료');
  }
  return attemptedFeedIds;
}

/**
 * 기한과 상관없이 Feed 하나를 지금 수집한다(`--once`). Feed가 DB에 없으면 먼저 넣는다.
 *
 * @returns `runFetchAttempt`의 결과. 이미 실행 중이면 `skipped`.
 */
export async function runFeedOnce(
  definition: FeedDefinition,
  fetchEntries: EntryFetcher = fetchEntriesWithRegisteredHandler,
): Promise<FetchAttemptResult> {
  await insertMissingFeeds([definition]);
  return runFetchAttempt(definition, fetchEntries);
}
