/**
 * 순위표의 줄을 거르고 정렬하는 규칙(ADR-0021). 화면에 보이는 순서와 `J`·`K`의 순서가 이 결과를 따른다.
 */
import type { DroppedEntryView, RankedEntryView, RankSnapshotView } from '@trendboda/api-types';
import { readNumber } from '@/lib/read-entry-value';

/** 주소의 `show` 값. 비우면 전체다. */
export const RANK_FILTERS = ['new', 'up', 'down', 'same', 'reentered', 'dropped'] as const;
export type RankFilter = (typeof RANK_FILTERS)[number];

/** 주소의 `sort` 값. 비우면 순위순이다. */
export const RANK_SORTS = ['move', 'metric', 'change', 'comments'] as const;
export type RankSort = (typeof RANK_SORTS)[number];

/** 순위표의 한 줄. 빠진 Entry는 지금 순위가 없다. */
export type RankRowEntry = RankedEntryView | DroppedEntryView;

/** 이 계단 이상 움직이면 강조한다. 위가 비어 함께 밀려 올라간 줄과 구분하려는 값이다. */
export const BIG_MOVE = 10;

/** NEW가 이 비율을 넘으면 줄마다 NEW 배지를 달지 않는다(ADR-0022). */
const MOSTLY_NEW_RATIO = 0.8;

/** 최신 순위표에 있는 줄인지. */
export function isRanked(entry: RankRowEntry): entry is RankedEntryView {
  return 'rank' in entry;
}

/** 움직인 계단 수. 오르면 양수, 내리면 음수다. 기준에 없던 Entry와 빠진 Entry는 `undefined`다. */
export function rankChange(entry: RankRowEntry): number | undefined {
  return isRanked(entry) && entry.movement === 'stayed' && entry.previousRank !== null ? entry.previousRank - entry.rank : undefined;
}

/** 수치 하나가 기준 이후 얼마나 바뀌었는지. 둘 중 하나라도 없으면 `undefined`다. */
export function metricChange(entry: RankRowEntry, metricKey: string): number | undefined {
  if (!isRanked(entry)) return undefined;
  const current = readNumber(entry.metrics, metricKey);
  const previous = readNumber(entry.previousMetrics, metricKey);
  return current === undefined || previous === undefined ? undefined : current - previous;
}

/** 줄이 어느 필터에 드는지. 비교할 기준이 없으면 어디에도 들지 않는다. */
function filterOf(entry: RankRowEntry): RankFilter | undefined {
  if (!isRanked(entry)) return 'dropped';
  if (entry.movement === 'new' || entry.movement === 'reentered') return entry.movement;
  const change = rankChange(entry);
  if (change === undefined) return undefined;
  return change > 0 ? 'up' : change < 0 ? 'down' : 'same';
}

/** 필터마다 든 줄 수. */
export function countByFilter(snapshot: RankSnapshotView): Record<RankFilter, number> {
  const counts: Record<RankFilter, number> = { new: 0, up: 0, down: 0, same: 0, reentered: 0, dropped: 0 };
  for (const entry of [...snapshot.entries, ...snapshot.droppedEntries]) {
    const filter = filterOf(entry);
    if (filter) counts[filter] += 1;
  }
  return counts;
}

/** NEW가 거의 전부라 줄마다 배지를 다는 것이 뜻이 없는지. */
export function isMostlyNew(snapshot: RankSnapshotView): boolean {
  return countByFilter(snapshot).new > snapshot.entries.length * MOSTLY_NEW_RATIO;
}

/**
 * 화면에 보일 줄을 고르고 정렬한다. 빠진 Entry는 `dropped` 필터에서만 나온다.
 * 정렬 값이 같거나 없으면 순위순을 지키고, 값이 없는 줄은 뒤로 보낸다.
 */
export function selectRankRows(snapshot: RankSnapshotView, metricKey: string, show?: RankFilter, sort?: RankSort): RankRowEntry[] {
  const rows: RankRowEntry[] = show === 'dropped' ? snapshot.droppedEntries : snapshot.entries.filter((entry) => !show || filterOf(entry) === show);
  if (!sort) return rows;
  const valueOf = (entry: RankRowEntry): number | undefined => {
    if (sort === 'change') return metricChange(entry, metricKey);
    if (sort === 'move') {
      const change = rankChange(entry);
      return change === undefined ? undefined : Math.abs(change);
    }
    return isRanked(entry) ? readNumber(entry.metrics, sort === 'metric' ? metricKey : 'commentCount') : undefined;
  };
  return rows.toSorted((left, right) => (valueOf(right) ?? -Infinity) - (valueOf(left) ?? -Infinity) || 0);
}
