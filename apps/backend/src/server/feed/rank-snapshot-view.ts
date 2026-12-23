/**
 * Ranked Feed의 최신 Rank Snapshot을 기준 Snapshot(Rank Baseline)과 비교해 화면용 순위표로 만들고, 순위표를 본 것을 기록한다(ADR-0009, ADR-0022).
 *
 * "최신 Snapshot"(Rank Snapshot 행이 있는 가장 나중의 Fetch Attempt)과 "NEW"(기준에 없고, 기준을 수집한 뒤 처음 발견한 Entry)의 정의는 이 파일이 소유한다.
 * 순위표(`loadRankSnapshotView`)와 Feed 목록의 NEW 수(`rankSnapshotNewCount`)는 같은 정의를 쓰므로, 정의를 바꾸면 둘을 함께 고친다.
 */
import { and, asc, desc, eq, exists, inArray, lt, sql } from 'drizzle-orm';
import type { DroppedEntryView, RankedEntryView, RankMovement, RankSnapshotView } from '@trendboda/api-types';
import { database } from '../../db/database-client.ts';
import { entry, entryContent, entryTranslation, feed, fetchAttempt, rankSnapshot, rankView } from '../../db/schema.ts';
import { contentJoin, entryViewColumns, toEntryView, translationJoin } from '../entry-view.ts';

/** Snapshot 하나. `id`는 그것을 만든 Fetch Attempt의 id다. */
type Snapshot = { id: number; startedAt: Date };

/** 비교 기준. `viewedAt`이 없으면 사용자가 본 것이 아니라 직전 수집이다. */
type Baseline = Snapshot & { viewedAt: Date | null };

/**
 * Feed 목록(`feed` 테이블 조회)의 select에 넣는 하위 쿼리: 마지막으로 본 Snapshot 뒤에 생긴 NEW 수(ADR-0022).
 * 최신 순위표를 이미 봤거나 한 번도 보지 않았으면 0이다. Standard Feed도 본 기록이 없어 0이다.
 * `"feed"."id"`를 바깥 쿼리에서 참조하므로 `feed` 테이블을 조회하는 쿼리에서만 쓴다. NEW 조건은 순위표의 `decideMovement`와 같다.
 */
export const rankSnapshotNewCount = sql<number>`(
  select count(*)::int
  from rank_view as viewed
  join fetch_attempt as viewed_attempt on viewed_attempt.id = viewed.viewed_attempt_id
  join rank_snapshot as ranked on ranked.fetch_attempt_id = (
    select max(snapshot_attempt.id) from fetch_attempt as snapshot_attempt
    where snapshot_attempt.feed_id = "feed"."id"
      and exists (select 1 from rank_snapshot as any_rank where any_rank.fetch_attempt_id = snapshot_attempt.id)
  )
  join entry as ranked_entry on ranked_entry.id = ranked.entry_id
  where viewed.feed_id = "feed"."id"
  and ranked.fetch_attempt_id > viewed.viewed_attempt_id
  and ranked_entry.first_seen_at >= viewed_attempt.started_at
  and not exists (
    select 1 from rank_snapshot as viewed_rank
    where viewed_rank.fetch_attempt_id = viewed.viewed_attempt_id and viewed_rank.entry_id = ranked.entry_id
  )
)`;

/** Rank Snapshot을 남긴 Fetch Attempt인지. 실패한 수집과 Ranked Feed가 되기 전의 성공은 Snapshot이 없다. */
const hasSnapshot = () => exists(database.select({ rank: rankSnapshot.rank }).from(rankSnapshot).where(eq(rankSnapshot.fetchAttemptId, fetchAttempt.id)));

/**
 * 최신 Snapshot을 무엇과 비교할지 정한다(ADR-0022).
 * - 최신을 아직 안 봤으면: 마지막으로 본 Snapshot
 * - 최신을 이미 봤으면: 그보다 먼저 봤던 Snapshot. 그래서 본 것을 기록하기 전과 후의 결과가 같다
 * - 본 기록으로 정할 수 없으면: 직전 Snapshot. 그것도 없으면 `undefined`
 */
async function findBaseline(feedId: string, latest: Snapshot): Promise<Baseline | undefined> {
  const [view] = await database
    .select({ viewedAttemptId: rankView.viewedAttemptId, viewedAt: rankView.viewedAt, baselineAttemptId: rankView.baselineAttemptId, baselineViewedAt: rankView.baselineViewedAt })
    .from(rankView)
    .where(eq(rankView.feedId, feedId));
  const lastSeen = view && view.viewedAttemptId < latest.id
    ? { id: view.viewedAttemptId, viewedAt: view.viewedAt }
    : { id: view?.baselineAttemptId ?? null, viewedAt: view?.baselineViewedAt ?? null };
  const [baseline] = await database
    .select({ id: fetchAttempt.id, startedAt: fetchAttempt.startedAt })
    .from(fetchAttempt)
    .where(lastSeen.id === null ? and(eq(fetchAttempt.feedId, feedId), lt(fetchAttempt.id, latest.id), hasSnapshot()) : eq(fetchAttempt.id, lastSeen.id))
    .orderBy(desc(fetchAttempt.id))
    .limit(1);
  return baseline && { ...baseline, viewedAt: lastSeen.viewedAt };
}

/**
 * 사용자가 순위표를 본 것을 기록한다(ADR-0022). 처음 보는 Snapshot이면 지금까지의 마지막 Snapshot이 기준이 되고,
 * 같은 Snapshot을 다시 보면 본 시각만 고친다. 이미 기록한 것보다 오래된 Snapshot은 무시한다.
 *
 * @returns 그 Feed의 Snapshot이 아니면 `false`
 */
export async function recordRankView(feedId: string, snapshotId: number): Promise<boolean> {
  // 완전 삭제가 Feed를 먼저 잠그므로 같은 행을 기록이 끝날 때까지 유지한다(ADR-0017).
  return database.transaction(async (transaction) => {
    const [snapshot] = await transaction
      .select({ id: fetchAttempt.id })
      .from(fetchAttempt).innerJoin(feed, eq(feed.id, fetchAttempt.feedId))
      .where(and(eq(fetchAttempt.id, snapshotId), eq(fetchAttempt.feedId, feedId), hasSnapshot()))
      .for('key share', { of: feed });
    if (!snapshot) return false;
    const isNewer = sql`${rankView.viewedAttemptId} < excluded.viewed_attempt_id`;
    await transaction
      .insert(rankView)
      .values({ feedId, viewedAttemptId: snapshotId, viewedAt: new Date() })
      .onConflictDoUpdate({
        target: rankView.feedId,
        set: {
          viewedAttemptId: sql`excluded.viewed_attempt_id`,
          viewedAt: sql`excluded.viewed_at`,
          baselineAttemptId: sql`case when ${isNewer} then ${rankView.viewedAttemptId} else ${rankView.baselineAttemptId} end`,
          baselineViewedAt: sql`case when ${isNewer} then ${rankView.viewedAt} else ${rankView.baselineViewedAt} end`,
        },
        setWhere: sql`${rankView.viewedAttemptId} <= excluded.viewed_attempt_id`,
      });
    return true;
  });
}

/** Feed의 최신 Rank Snapshot을 기준 Snapshot과 비교해 돌려준다. 본 기록은 바꾸지 않는다. */
export async function loadRankSnapshotView(feedId: string): Promise<RankSnapshotView> {
  const [latest] = await database
    .select({ id: fetchAttempt.id, startedAt: fetchAttempt.startedAt })
    .from(fetchAttempt)
    .where(and(eq(fetchAttempt.feedId, feedId), hasSnapshot()))
    .orderBy(desc(fetchAttempt.id))
    .limit(1);
  if (!latest) return { snapshotId: null, takenAt: null, previousTakenAt: null, previousViewedAt: null, entries: [], droppedEntries: [] };
  const previous = await findBaseline(feedId, latest);

  const rows = await database
    .select({ ...entryViewColumns, fetchAttemptId: rankSnapshot.fetchAttemptId, rank: rankSnapshot.rank, metrics: rankSnapshot.metrics })
    .from(rankSnapshot)
    .innerJoin(entry, eq(entry.id, rankSnapshot.entryId))
    .leftJoin(entryTranslation, translationJoin)
    .leftJoin(entryContent, contentJoin)
    .where(inArray(rankSnapshot.fetchAttemptId, previous ? [latest.id, previous.id] : [latest.id]))
    .orderBy(asc(rankSnapshot.rank));
  const latestRows = rows.filter((row) => row.fetchAttemptId === latest.id);
  const previousRowsByEntryId = new Map(rows.filter((row) => row.fetchAttemptId === previous?.id).map((row) => [row.id, row]));
  const latestEntryIds = new Set(latestRows.map((row) => row.id));

  const entries = latestRows.map(({ fetchAttemptId: _fetchAttemptId, rank, metrics, ...entryRow }): RankedEntryView => {
    const previousRow = previousRowsByEntryId.get(entryRow.id);
    return {
      ...toEntryView(entryRow),
      rank,
      metrics,
      previousRank: previousRow?.rank ?? null,
      previousMetrics: previousRow?.metrics ?? null,
      movement: decideMovement(entryRow.firstSeenAt, previous, previousRow !== undefined),
    };
  });
  const droppedEntries = [...previousRowsByEntryId.values()]
    .filter((row) => !latestEntryIds.has(row.id))
    .map(({ fetchAttemptId: _fetchAttemptId, rank, metrics: __, ...entryRow }): DroppedEntryView => ({ ...toEntryView(entryRow), previousRank: rank }));

  return {
    snapshotId: latest.id,
    takenAt: latest.startedAt.toISOString(),
    previousTakenAt: previous?.startedAt.toISOString() ?? null,
    previousViewedAt: previous?.viewedAt?.toISOString() ?? null,
    entries,
    droppedEntries,
  };
}

/**
 * 기준과 비교한 상태를 정한다. 기준이 없으면(첫 Snapshot) 변동을 표시하지 않는다.
 * Entry는 그 수집의 트랜잭션 안에서 저장되므로, 기준을 수집하기 시작한 뒤의 First Seen이면서 기준에 없으면 기준보다 나중에 발견한 것이다.
 */
function decideMovement(firstSeenAt: Date, previous: Baseline | undefined, inPrevious: boolean): RankMovement | null {
  if (!previous) return null;
  if (inPrevious) return 'stayed';
  return firstSeenAt >= previous.startedAt ? 'new' : 'reentered';
}
