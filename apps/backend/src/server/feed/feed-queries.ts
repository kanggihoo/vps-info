/** Feed 단위 API가 쓰는 DB 조회·변경. 라우트(`feed-routes.ts`)는 입력 검증과 HTTP 응답만 맡는다. */
import { and, asc, desc, eq, exists, gt, lt, sql } from 'drizzle-orm';
import type { EntryView, FeedSummary } from '@trendboda/api-types';
import { database } from '../../db/database-client.ts';
import { entry, entryContent, entryTranslation, feed } from '../../db/schema.ts';
import { feedDefinitions, feedKind } from '../../feed-definitions.ts';
import { contentJoin, entryViewColumns, toEntryView, translationJoin } from '../entry-view.ts';
import { rankSnapshotNewCount } from './rank-snapshot-view.ts';

/**
 * 선언된 Feed 목록을 선언 순서대로 DB 상태와 함께 돌려준다.
 * 선언에서 빠진 Feed는 DB에 남아 있어도 보이지 않는다(ADR-0004).
 */
export async function listFeedSummaries(): Promise<FeedSummary[]> {
  const rows = await database
    .select({
      id: feed.id,
      readCursorEntryId: feed.readCursorEntryId,
      consecutiveFailures: feed.consecutiveFailures,
      nextRunAt: feed.nextRunAt,
      // 한 테이블만 조회하면 Drizzle이 컬럼 앞의 테이블 이름을 생략해서 하위 쿼리의 id가 모호해진다.
      // 그래서 하위 쿼리는 별칭(candidate)과 "feed".컬럼으로 직접 쓴다.
      // ponytail: Feed마다 하위 쿼리 두 번. Feed가 수백 개가 되면 한 번의 GROUP BY로 바꾼다.
      unreadCount: sql<number>`(select count(*)::int from entry as candidate where candidate.feed_id = "feed"."id" and candidate.id > coalesce("feed"."read_cursor_entry_id", 0))`,
      latestEntryId: sql<number | null>`(select max(candidate.id)::int from entry as candidate where candidate.feed_id = "feed"."id")`,
      // 마지막으로 본 순위표 뒤에 새로 들어온 Entry 수(ADR-0022).
      rankSnapshotNewCount,
    })
    .from(feed);
  const rowsById = new Map(rows.map((row) => [row.id, row]));
  return feedDefinitions.flatMap((definition): FeedSummary[] => {
    const row = rowsById.get(definition.id);
    if (!row) return [];
    const kind = feedKind(definition);
    return [
      {
        ...row,
        title: definition.title,
        kind,
        group: definition.group ?? null,
        // Ranked Feed에는 Read Cursor가 없다(ADR-0009). Standard Feed였던 때의 커서가 남아 있어도 세지 않는다.
        unreadCount: kind === 'ranked' ? 0 : row.unreadCount,
        nextRunAt: row.nextRunAt.toISOString(),
      },
    ];
  });
}

/** Feed Entry 한 페이지의 위치. `before`가 있으면 `after`보다 먼저 쓴다. */
export type FeedEntryPageQuery = { after?: number; before?: number; limit: number };

/**
 * Feed의 Entry를 id 오름차순(오래된 것 → 새것)으로 한 페이지 읽는다.
 * - `after`: 이 id보다 새로운 Entry를 앞에서부터 (아래로 스크롤, 안 읽음 불러오기)
 * - `before`: 이 id보다 오래된 Entry 중 가장 가까운 것들 (위로 스크롤)
 */
export async function listFeedEntries(feedId: string, { after, before, limit }: FeedEntryPageQuery): Promise<EntryView[]> {
  if (before !== undefined) {
    const rows = await database
      .select(entryViewColumns)
      .from(entry)
      .leftJoin(entryTranslation, translationJoin)
      .leftJoin(entryContent, contentJoin)
      .where(and(eq(entry.feedId, feedId), lt(entry.id, before)))
      .orderBy(desc(entry.id))
      .limit(limit);
    return rows.reverse().map(toEntryView);
  }
  const rows = await database
    .select(entryViewColumns)
    .from(entry)
    .leftJoin(entryTranslation, translationJoin)
    .leftJoin(entryContent, contentJoin)
    .where(and(eq(entry.feedId, feedId), gt(entry.id, after ?? 0)))
    .orderBy(asc(entry.id))
    .limit(limit);
  return rows.map(toEntryView);
}

/**
 * Read Cursor를 옮긴다. 최신 쪽으로만 움직이므로 지금 커서보다 작은 값은 무시한다.
 *
 * @returns 옮긴 뒤의 커서. Feed가 없거나 `entryId`가 그 Feed의 Entry가 아니면 `undefined`
 */
export async function moveReadCursor(feedId: string, entryId: number): Promise<{ readCursorEntryId: number | null } | undefined> {
  const [updated] = await database
    .update(feed)
    .set({ readCursorEntryId: sql`greatest(coalesce(${feed.readCursorEntryId}, 0), ${entryId})` })
    .where(
      and(
        eq(feed.id, feedId),
        exists(
          database
            .select({ id: entry.id })
            .from(entry)
            .where(and(eq(entry.id, entryId), eq(entry.feedId, feedId))),
        ),
      ),
    )
    .returning({ readCursorEntryId: feed.readCursorEntryId });
  return updated;
}
