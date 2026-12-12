import { describe, expect, it } from 'vitest';
import type { SidebarRow } from './feed-group.ts';
import { feedViewOf, feedViewOfId, mergeViewOrder, rowFeedView } from './feed-view.ts';
import { makeFeed, trendshiftFeeds, trendshiftGroup } from './test-fixtures.ts';

const toRow = (id: string): SidebarRow => ({ kind: 'feed', feed: makeFeed({ id }) });

describe('Feed View 분류', () => {
  it('Ranked Feed는 순위, 모집 글 카드는 모집, 나머지는 읽을거리다', () => {
    expect(feedViewOf(makeFeed({ id: 'hn-best', kind: 'ranked' }))).toBe('rankings');
    expect(feedViewOf(makeFeed({ id: 'jumpit-backend' }))).toBe('jobs');
    expect(feedViewOf(makeFeed({ id: 'wanted-backend', group: { id: 'wanted', variant: {} } }))).toBe('jobs');
    expect(feedViewOf(makeFeed({ id: 'geeknews' }))).toBe('reading');
    expect(rowFeedView({ kind: 'group', group: trendshiftGroup, feeds: trendshiftFeeds })).toBe('rankings');
  });

  it('선언에서 빠진 Feed는 카드 종류만 보고, 모르면 읽을거리로 묶는다', () => {
    expect(feedViewOfId('trendshift-weekly', trendshiftFeeds)).toBe('rankings');
    expect(feedViewOfId('jumpit-backend', [])).toBe('jobs');
    expect(feedViewOfId('trendshift-weekly', [])).toBe('reading');
  });
});

describe('mergeViewOrder', () => {
  it('옮긴 Feed View의 줄만 순서를 바꾸고 다른 Feed View의 줄은 자리를 지킨다', () => {
    const rows = [toRow('geeknews'), toRow('jumpit-backend'), toRow('openai-news'), toRow('anthropic-news')];

    const order = mergeViewOrder(rows, [toRow('anthropic-news'), toRow('geeknews'), toRow('openai-news')]);

    expect(order.map((item) => item.id)).toEqual(['anthropic-news', 'jumpit-backend', 'geeknews', 'openai-news']);
  });
});
