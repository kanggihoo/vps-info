/**
 * URL 해시와 화면을 서로 바꾼다. 해시에 화면, 펼친 Entry, 순위표를 보는 방식을 두어 새로고침해도 보던 화면이 유지된다(ADR-0021).
 * 예: `#/feeds/trendshift-weekly/entries/12?view=period`, `#/rankings`, `#/bookmarks?feedView=jobs`
 */
import type { FeedView } from '@/feed/feed-view';
import { RANK_FILTERS, RANK_SORTS, type RankFilter, type RankSort } from '@/rank/rank-order';

/** 순위표를 보는 방식. 비교표의 기본값이면 비운다. */
export type RankOptions = {
  /** 값을 나란히 놓을 Feed Group 축의 key. */
  view?: string;
  show?: RankFilter;
  sort?: RankSort;
};

/** 지금 보고 있는 화면. `entryId`는 오른쪽에 펼친 Entry다(ADR-0011). */
export type Screen =
  | ({ kind: 'feed'; feedId: string; entryId?: number } & RankOptions)
  | { kind: 'rankings'; entryId?: number }
  | { kind: 'jobs'; entryId?: number }
  | { kind: 'all'; entryId?: number; query?: string }
  | { kind: 'bookmarks'; entryId?: number; feedView?: FeedView }
  | { kind: 'admin' }
  | { kind: 'none' };

const FEED_VIEWS: readonly FeedView[] = ['reading', 'rankings', 'jobs'];

/** `entries/<id>`의 id. 양의 정수가 아니면 펼친 Entry가 없는 것으로 친다. */
function readEntryId(segment: string | undefined): { entryId?: number } {
  return segment !== undefined && /^[1-9]\d*$/.test(segment) ? { entryId: Number(segment) } : {};
}

/** 쿼리 값이 아는 값일 때만 화면에 담는다. 모르는 값은 무시한다. */
function readChoice<Key extends string, Value extends string>(query: URLSearchParams, key: Key, values: readonly Value[]): Partial<Record<Key, Value>> {
  const value = values.find((candidate) => candidate === query.get(key));
  return value === undefined ? {} : ({ [key]: value } as Record<Key, Value>);
}

/**
 * URL 해시를 화면으로 해석한다.
 *
 * @param hash - `window.location.hash` 값(`#/feeds/hn-best`, `#/feeds/hn-best/entries/12?show=new` 등)
 */
export function readScreenFromHash(hash: string): Screen {
  const queryStart = hash.indexOf('?');
  const path = decodeURIComponent(queryStart < 0 ? hash : hash.slice(0, queryStart));
  const query = new URLSearchParams(queryStart < 0 ? '' : hash.slice(queryStart + 1));
  if (path === '#/admin') return { kind: 'admin' };
  const listMatch = path.match(/^#\/(rankings|bookmarks|jobs|all)(?:\/entries\/([^/]*))?$/);
  if (listMatch?.[1] === 'jobs') return { kind: 'jobs', ...readEntryId(listMatch[2]) };
  if (listMatch?.[1] === 'all') return { kind: 'all', ...readEntryId(listMatch[2]), ...(query.get('q') ? { query: query.get('q')! } : {}) };
  if (listMatch?.[1] === 'rankings') return { kind: 'rankings', ...readEntryId(listMatch[2]) };
  if (listMatch) return { kind: 'bookmarks', ...readEntryId(listMatch[2]), ...readChoice(query, 'feedView', FEED_VIEWS) };
  // Feed id에 `/`가 들어갈 수 있어서, 끝의 `/entries/<id>`만 떼어 낸다.
  const feedMatch = path.match(/^#\/feeds\/(.+?)(?:\/entries\/([^/]*))?$/);
  if (!feedMatch) return { kind: 'none' };
  const view = query.get('view');
  return {
    kind: 'feed',
    feedId: feedMatch[1],
    ...readEntryId(feedMatch[2]),
    ...(view ? { view } : {}),
    ...readChoice(query, 'show', RANK_FILTERS),
    ...readChoice(query, 'sort', RANK_SORTS),
  };
}

/** 화면으로 가는 링크의 해시를 만든다. `entryId`가 있으면 그 Entry를 펼친 화면이다. */
export function makeScreenHash(screen: Exclude<Screen, { kind: 'none' }>): string {
  if (screen.kind === 'admin') return '#/admin';
  const base = screen.kind === 'feed' ? `#/feeds/${encodeURIComponent(screen.feedId)}` : `#/${screen.kind}`;
  const query = new URLSearchParams();
  if (screen.kind === 'all' && screen.query) query.set('q', screen.query);
  if (screen.kind === 'bookmarks' && screen.feedView) query.set('feedView', screen.feedView);
  if (screen.kind === 'feed') for (const key of ['view', 'show', 'sort'] as const) if (screen[key]) query.set(key, screen[key]);
  return `${base}${screen.entryId === undefined ? '' : `/entries/${screen.entryId}`}${query.size > 0 ? `?${query}` : ''}`;
}
