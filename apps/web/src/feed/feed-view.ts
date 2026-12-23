/**
 * Feed View: Feed를 읽는 방식에 따라 나눈 화면 분류(읽을거리·순위·모집, ADR-0021). 화면에서만 쓰며 Feed 선언·DB·API에는 없다.
 * 사이드바 전환 줄에는 Feed View 셋과 Bookmark가 함께 놓인다.
 */
import type { FeedNavigationItem, FeedSummary } from '@trendboda/api-types';
import { sidebarRowItem, sidebarRowKey, type SidebarRow } from './feed-group.ts';
import { getFeedPresentation } from './feed-presentation.ts';

export type FeedView = 'reading' | 'rankings' | 'jobs';

/** 전환 줄의 칸. Bookmark는 Feed View가 아니지만 자리를 함께 쓴다. */
export type ViewTab = FeedView | 'bookmarks';

/** 전환 줄 순서. `Shift+1`~`Shift+4`의 순서이기도 하다. */
export const VIEW_TABS: readonly ViewTab[] = ['reading', 'rankings', 'jobs', 'bookmarks'];

export const VIEW_TITLES: Record<ViewTab, string> = { reading: '읽을거리', rankings: '순위', jobs: '모집', bookmarks: 'Bookmark' };

/** Feed가 속한 Feed View. Feed 종류와 카드 종류에서 계산한다. */
export function feedViewOf(feed: Pick<FeedSummary, 'id' | 'kind' | 'group'>): FeedView {
  if (feed.kind === 'ranked') return 'rankings';
  return getFeedPresentation(feed.id, feed.group).cardKind === 'job' ? 'jobs' : 'reading';
}

/** Feed id로 Feed View를 찾는다. 선언에서 빠진 Feed는 종류를 알 수 없어 카드 종류만 보고, 모집이 아니면 읽을거리로 묶는다. */
export function feedViewOfId(feedId: string, feeds: FeedSummary[]): FeedView {
  const feed = feeds.find((candidate) => candidate.id === feedId);
  return feedViewOf(feed ?? { id: feedId, kind: 'standard', group: null });
}

/** 사이드바 한 줄의 Feed View. 한 Feed Group의 Feed는 같은 Feed View에 속한다. */
export function rowFeedView(row: SidebarRow): FeedView {
  return feedViewOf(row.kind === 'feed' ? row.feed : row.feeds[0]);
}

/**
 * 한 Feed View 또는 읽을거리 한 구역의 줄만 새 순서로 바꾼 전체 배열을 만든다. 다른 Feed View의 줄은 자리를 지킨다.
 * 읽을거리와 모집이 같은 `standard` 배열에 저장되기 때문이다(ADR-0016, ADR-0021).
 *
 * @param rows - 지금 순서의 같은 종류(Standard 또는 Ranked) 줄 전부
 * @param movedRows - 순서를 바꾼 구역의 줄 전부
 */
export function mergeViewOrder(rows: SidebarRow[], movedRows: SidebarRow[]): FeedNavigationItem[] {
  const movedKeys = new Set(movedRows.map(sidebarRowKey));
  const remaining = [...movedRows];
  return rows.map((row) => sidebarRowItem(movedKeys.has(sidebarRowKey(row)) ? (remaining.shift() ?? row) : row));
}
