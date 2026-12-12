/** 순위표가 펼친 화면에 넘길 순위 정보를 만들고, 바뀔 때마다 알린다. */
import { useEffect, useEffectEvent } from 'react';
import type { EntryView, RankSnapshotView } from '@trendboda/api-types';
import type { EntrySelection } from '@/entry/entry-selection';
import { baselineName } from './rank-baseline.ts';
import type { RankRowEntry } from './rank-order.ts';

/** 고른 Entry의 순위 정보. 빠진 Entry처럼 최신 순위표에 없으면 Entry만 넘긴다. */
export function makeRankSelection(entry: EntryView, snapshot: RankSnapshotView, rows: RankRowEntry[]): EntrySelection {
  const rankedEntry = snapshot.entries.find((candidate) => candidate.id === entry.id);
  if (!rankedEntry) return { entry };
  const index = rows.findIndex((row) => row.id === entry.id);
  return { entry, rank: { rankedEntry, baselineName: baselineName(snapshot), position: index < 0 ? undefined : { index: index + 1, total: rows.length } } };
}

/** 펼친 Entry가 이 순위표에 있으면 그 순위 정보를 알린다. 주소로 바로 연 경우와 새 순위표·정렬·필터로 값이 바뀐 경우를 맡는다. */
export function useResolveRankSelection(
  selectedEntryId: number | undefined,
  snapshot: RankSnapshotView | undefined,
  rows: RankRowEntry[],
  onResolveSelection: (selection: EntrySelection) => void,
): void {
  const resolve = useEffectEvent(onResolveSelection);
  useEffect(() => {
    const entry = snapshot?.entries.find((candidate) => candidate.id === selectedEntryId);
    if (snapshot && entry) resolve(makeRankSelection({ ...entry, extra: { ...entry.extra, ...entry.metrics } }, snapshot, rows));
  }, [selectedEntryId, snapshot, rows]);
}
