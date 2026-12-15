/** 화면 테스트가 함께 쓰는 Feed·Entry·순위표 예시. 시험하려는 값만 `overrides`로 바꾼다. */
import type { EntryView, FeedGroupView, FeedSummary, RankedEntryView, RankSnapshotView } from '@trendboda/api-types';

export function makeFeed(overrides: Partial<FeedSummary> & Pick<FeedSummary, 'id'>): FeedSummary {
  return {
    title: overrides.id,
    kind: 'standard',
    group: null,
    unreadCount: 0,
    rankSnapshotNewCount: 0,
    readCursorEntryId: null,
    latestEntryId: null,
    consecutiveFailures: 0,
    nextRunAt: '2026-12-13T03:00:00.000Z',
    ...overrides,
  };
}

export function makeEntry(id: number, overrides: Partial<EntryView> = {}): EntryView {
  return {
    id,
    feedId: 'geeknews',
    url: `https://example.com/${id}`,
    title: `글 ${id}`,
    publishedAt: null,
    author: null,
    summary: null,
    extra: null,
    firstSeenAt: '2026-12-12T00:00:00.000Z',
    openedAt: null,
    contentStatus: null,
    bookmarkedAt: null,
    translatedTitle: null,
    translatedSummary: null,
    ...overrides,
  };
}

export function makeRankedEntry(id: number, rank: number, overrides: Partial<RankedEntryView> = {}): RankedEntryView {
  return { ...makeEntry(id, { feedId: 'hn-best' }), rank, metrics: null, previousRank: rank, previousMetrics: null, movement: 'stayed', ...overrides };
}

/** 지난번에 본 순위표와 비교한 Rank Snapshot. */
export function makeSnapshot(entries: RankedEntryView[], overrides: Partial<RankSnapshotView> = {}): RankSnapshotView {
  return {
    snapshotId: 10,
    takenAt: '2026-12-12T13:42:00.000Z',
    previousTakenAt: '2026-12-12T00:17:00.000Z',
    previousViewedAt: '2026-12-12T01:00:00.000Z',
    entries,
    droppedEntries: [],
    ...overrides,
  };
}

/** 기간과 언어 두 축을 가진 Feed Group. */
export const trendshiftGroup: FeedGroupView = {
  id: 'trendshift',
  title: 'Trendshift',
  axes: [
    { key: 'period', title: '기간', values: [{ value: 'weekly', title: '주간' }, { value: 'monthly', title: '월간' }] },
    { key: 'language', title: '언어', values: [{ value: 'all', title: '전체 언어' }, { value: 'python', title: 'Python' }] },
  ],
};

/** `trendshiftGroup`의 Feed. 월간 Python은 없다. */
export const trendshiftFeeds: FeedSummary[] = [
  makeFeed({ id: 'trendshift-weekly', kind: 'ranked', group: { id: 'trendshift', variant: { period: 'weekly', language: 'all' } } }),
  makeFeed({ id: 'trendshift-monthly', kind: 'ranked', group: { id: 'trendshift', variant: { period: 'monthly', language: 'all' } }, rankSnapshotNewCount: 2 }),
  makeFeed({ id: 'trendshift-weekly-python', kind: 'ranked', group: { id: 'trendshift', variant: { period: 'weekly', language: 'python' } } }),
];
