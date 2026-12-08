/**
 * Ranked Feed의 최신 Rank Snapshot을 직전 Snapshot과 비교해 화면용 순위표로 만든다(ADR-0009).
 *
 * "최신 Snapshot"(Rank Snapshot 행이 있는 가장 나중의 Fetch Attempt)과 "NEW"(그 수집 때 처음 발견한 Entry)의 정의는 이 파일이 소유한다.
 * 순위표(`loadRankSnapshotView`)와 Feed 목록의 NEW 수(`rankSnapshotNewCount`)는 같은 정의를 쓰므로, 정의를 바꾸면 둘을 함께 고친다.
 */
import { and, asc, desc, eq, exists, inArray, sql } from 'drizzle-orm';
import type { DroppedEntryView, RankedEntryView, RankMovement, RankSnapshotView } from '@trendboda/api-types';
import { database } from '../db/database-client.ts';
import { entry, entryTranslation, fetchAttempt, rankSnapshot } from '../db/schema.ts';
import { entryViewColumns, toEntryView, translationJoin } from './entry-view.ts';

/** 비교에 쓰는 Snapshot 수: 최신과 직전. */
const COMPARED_SNAPSHOT_COUNT = 2;

/**
 * Feed 목록(`feed` 테이블 조회)의 select에 넣는 하위 쿼리: 최신 Rank Snapshot에서 NEW인 Entry 수. Stream Feed는 Snapshot이 없어 0이다.
 * `"feed"."id"`를 바깥 쿼리에서 참조하므로 `feed` 테이블을 조회하는 쿼리에서만 쓴다. 순위표의 NEW 판정(`isNewInSnapshot`)과 같은 규칙이다.
 */
export const rankSnapshotNewCount = sql<number>`(
  select count(*)::int
  from rank_snapshot as ranked
  join entry as ranked_entry on ranked_entry.id = ranked.entry_id
  join fetch_attempt as latest_attempt on latest_attempt.id = ranked.fetch_attempt_id
  where latest_attempt.id = (
    select max(snapshot_attempt.id) from fetch_attempt as snapshot_attempt
    where snapshot_attempt.feed_id = "feed"."id"
      and exists (select 1 from rank_snapshot as any_rank where any_rank.fetch_attempt_id = snapshot_attempt.id)
  )
  and ranked_entry.first_seen_at >= latest_attempt.started_at
)`;

/**
 * Entry가 그 Snapshot에서 NEW인지. Entry는 그 수집의 트랜잭션 안에서 저장되므로, 처음 발견한 Entry의 First Seen은 수집 시작 시각보다 늦다.
 * `rankSnapshotNewCount`의 SQL 조건(`first_seen_at >= started_at`)과 같다.
 */
function isNewInSnapshot(firstSeenAt: Date, snapshotStartedAt: Date): boolean {
  return firstSeenAt >= snapshotStartedAt;
}

/**
 * Feed의 최신 Rank Snapshot을 직전 Snapshot과 비교해 돌려준다.
 * Snapshot이 없는 Fetch Attempt(실패, Ranked Feed가 되기 전의 성공)는 건너뛴다.
 */
export async function loadRankSnapshotView(feedId: string): Promise<RankSnapshotView> {
  const snapshots = await database
    .select({ id: fetchAttempt.id, startedAt: fetchAttempt.startedAt })
    .from(fetchAttempt)
    .where(
      and(
        eq(fetchAttempt.feedId, feedId),
        exists(database.select({ rank: rankSnapshot.rank }).from(rankSnapshot).where(eq(rankSnapshot.fetchAttemptId, fetchAttempt.id))),
      ),
    )
    .orderBy(desc(fetchAttempt.id))
    .limit(COMPARED_SNAPSHOT_COUNT);
  const [latest, previous] = snapshots;
  if (!latest) return { takenAt: null, previousTakenAt: null, entries: [], droppedEntries: [] };

  const rows = await database
    .select({ ...entryViewColumns, fetchAttemptId: rankSnapshot.fetchAttemptId, rank: rankSnapshot.rank, metrics: rankSnapshot.metrics })
    .from(rankSnapshot)
    .innerJoin(entry, eq(entry.id, rankSnapshot.entryId))
    .leftJoin(entryTranslation, translationJoin)
    .where(inArray(rankSnapshot.fetchAttemptId, snapshots.map((snapshot) => snapshot.id)))
    .orderBy(asc(rankSnapshot.rank));
  const latestRows = rows.filter((row) => row.fetchAttemptId === latest.id);
  const previousRowsByEntryId = new Map(rows.filter((row) => row.fetchAttemptId === previous?.id).map((row) => [row.id, row]));
  const latestEntryIds = new Set(latestRows.map((row) => row.id));

  const entries = latestRows.map(({ fetchAttemptId: _fetchAttemptId, rank, metrics, ...entryRow }): RankedEntryView => {
    const previousRow = previousRowsByEntryId.get(entryRow.id);
    const firstSeenInLatest = isNewInSnapshot(entryRow.firstSeenAt, latest.startedAt);
    return {
      ...toEntryView(entryRow),
      rank,
      metrics,
      previousRank: previousRow?.rank ?? null,
      previousMetrics: previousRow?.metrics ?? null,
      movement: decideMovement(firstSeenInLatest, previous !== undefined, previousRow !== undefined),
    };
  });
  const droppedEntries = [...previousRowsByEntryId.values()]
    .filter((row) => !latestEntryIds.has(row.id))
    .map(({ fetchAttemptId: _fetchAttemptId, rank, metrics: __, ...entryRow }): DroppedEntryView => ({ ...toEntryView(entryRow), previousRank: rank }));

  return {
    takenAt: latest.startedAt.toISOString(),
    previousTakenAt: previous?.startedAt.toISOString() ?? null,
    entries,
    droppedEntries,
  };
}

/** 직전 Snapshot과 비교한 상태를 정한다. 첫 Snapshot이면 NEW만 표시하고 나머지는 `null`이다. */
function decideMovement(firstSeenInLatest: boolean, hasPrevious: boolean, inPrevious: boolean): RankMovement | null {
  if (firstSeenInLatest) return 'new';
  if (!hasPrevious) return null;
  return inPrevious ? 'stayed' : 'reentered';
}
