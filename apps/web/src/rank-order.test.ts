import { describe, expect, it } from 'vitest';
import { countByFilter, isMostlyNew, metricChange, rankChange, selectRankRows } from './rank-order.ts';
import { makeEntry, makeRankedEntry, makeSnapshot } from './test-fixtures.ts';

const score = (value: number, commentCount?: number) => ({ score: value, ...(commentCount === undefined ? {} : { commentCount }) });

const snapshot = makeSnapshot(
  [
    makeRankedEntry(1, 1, { previousRank: 1, metrics: score(500, 10), previousMetrics: score(450) }),
    makeRankedEntry(2, 2, { previousRank: null, movement: 'new', metrics: score(400, 90) }),
    makeRankedEntry(3, 3, { previousRank: 20, metrics: score(300, 50), previousMetrics: score(100) }),
    makeRankedEntry(4, 4, { previousRank: 2, metrics: score(600), previousMetrics: score(590) }),
    makeRankedEntry(5, 5, { previousRank: null, movement: 'reentered' }),
  ],
  { droppedEntries: [{ ...makeEntry(6), previousRank: 3 }] },
);
const selectIds = (...options: [show?: Parameters<typeof selectRankRows>[2], sort?: Parameters<typeof selectRankRows>[3]]) =>
  selectRankRows(snapshot, 'score', ...options).map((row) => row.id);

describe('순위 변동 계산', () => {
  it('오르면 양수, 내리면 음수이고 기준에 없던 Entry는 값이 없다', () => {
    expect(snapshot.entries.map(rankChange)).toEqual([0, undefined, 17, -2, undefined]);
    expect(snapshot.entries.map((entry) => metricChange(entry, 'score'))).toEqual([50, undefined, 200, 10, undefined]);
  });

  it('필터마다 든 줄을 센다. 비교할 기준이 없는 첫 수집은 아무 데도 세지 않는다', () => {
    expect(countByFilter(snapshot)).toEqual({ new: 1, up: 1, down: 1, same: 1, reentered: 1, dropped: 1 });
    const first = makeSnapshot([makeRankedEntry(1, 1, { movement: null, previousRank: null })]);
    expect(Object.values(countByFilter(first))).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('NEW가 80%를 넘을 때만 거의 모두 NEW로 친다', () => {
    const withNew = (newCount: number) => makeSnapshot(Array.from({ length: 10 }, (_, index) => makeRankedEntry(index + 1, index + 1, index < newCount ? { movement: 'new', previousRank: null } : {})));
    expect(isMostlyNew(withNew(8))).toBe(false);
    expect(isMostlyNew(withNew(9))).toBe(true);
  });
});

describe('selectRankRows', () => {
  it('고르지 않으면 순위순이고 빠진 Entry는 빠짐에서만 나온다', () => {
    expect(selectIds()).toEqual([1, 2, 3, 4, 5]);
    expect(selectIds('dropped')).toEqual([6]);
    expect(selectIds('dropped', 'metric')).toEqual([6]);
    expect(selectIds('reentered')).toEqual([5]);
  });

  it('고른 값이 큰 순서로 정렬하고, 값이 없는 줄은 순위순으로 뒤에 둔다', () => {
    expect(selectIds(undefined, 'move')).toEqual([3, 4, 1, 2, 5]);
    expect(selectIds(undefined, 'metric')).toEqual([4, 1, 2, 3, 5]);
    expect(selectIds(undefined, 'change')).toEqual([3, 1, 4, 2, 5]);
    expect(selectIds(undefined, 'comments')).toEqual([2, 3, 1, 4, 5]);
  });
});
