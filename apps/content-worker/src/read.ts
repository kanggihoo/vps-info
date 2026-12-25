/** 읽음 신호를 남기지 않는 조회 경로만 사용한다(ADR-0019). 외부 원문 요청은 별도 명령이다. */
import type { BriefingListView, EntryRangePage, EntryView, FeedSummary, FeedTitledEntryView } from '@trendboda/api-types';
import { localReader } from './collection.ts';

/** 조회에는 인증 헤더를 보내지 않고 리다이렉트를 따라가지 않는다. */
export function queries(base: string, request: typeof fetch) {
  const getResponse = (path: string) => request(base + '/api/' + path, { redirect: 'error', signal: AbortSignal.timeout(30000) });
  async function decode<T>(response: Response): Promise<T> {
    if (!response.ok) throw new Error('조회 실패 (HTTP ' + response.status + ')');
    return await response.json() as T;
  }
  const get = async <T>(path: string) => decode<T>(await getResponse(path));
  return {
    feeds: () => get<FeedSummary[]>('feeds'),
    rank: (feed: string) => get('feeds/' + encodeURIComponent(feed) + '/rank-snapshot'),
    bookmarks: () => get('bookmarks'),
    entry: (id: string) => get<FeedTitledEntryView>('entries/' + id),
    body: (id: string) => get<{ markdown: string | null }>('entries/' + id + '/stored-body'),
    published: async (params: URLSearchParams) => {
      const response = await getResponse('published-entries?' + params);
      return response.status === 404 ? undefined : decode<EntryRangePage>(response);
    },
    range: (params: URLSearchParams) => get<EntryRangePage>('entries?' + params),
    before: (feed: string, before: number, limit: number) =>
      get<EntryView[]>('feeds/' + encodeURIComponent(feed) + '/entries?before=' + before + '&limit=' + limit),
    briefings: (params: URLSearchParams) => get<BriefingListView>('briefings?' + params),
  };
}

/** 조회 전용 API. */
export type Queries = ReturnType<typeof queries>;

/** 기간과 Feed를 고정한 뒤 모든 페이지를 읽는다. 일부만 받은 경우 브리핑을 만들지 않는다. */
export async function readWindow(api: Queries, feed: string | undefined, windowStart: string, windowEnd: string, limit?: number) {
  const span = Date.parse(windowEnd) - Date.parse(windowStart);
  if (!(span > 0 && span <= 31 * 86400000)) throw new Error('조회 기간은 0일 초과 31일 이하여야 합니다.');
  const params = new URLSearchParams({ from: windowStart, to: windowEnd, limit: '500' });
  if (feed) params.set('feedId', feed);
  const entries: FeedTitledEntryView[] = [];
  let after = 0;
  let total = 0;
  for (;;) {
    const page = await api.range(params);
    if (!Array.isArray(page.entries) || page.entries.length > 500) throw new Error('잘못된 기간 조회 응답입니다.');
    for (const row of page.entries) {
      if (!Number.isSafeInteger(row.id) || row.id <= after || (feed && !feed.split(',').includes(row.feedId))
        || typeof row.title !== 'string' || typeof row.url !== 'string') throw new Error('잘못된 Entry 또는 순서입니다.');
      after = row.id;
      entries.push(row);
      total++;
    }
    if (limit && entries.length > limit) entries.splice(0, entries.length - limit);
    if (page.nextAfterId === null) break;
    if (!page.entries.length || page.nextAfterId !== after) throw new Error('잘못된 다음 페이지 위치입니다.');
    params.set('afterId', String(after));
  }
  return { windowStart, windowEnd, total, truncated: total > entries.length, entries };
}

/** 기간 없는 단일 Feed는 첫 페이지부터 최신순으로 읽어 오래된 저빈도 Feed도 포함한다. */
async function* history(api: Queries, feeds: FeedSummary[], feed: string, count = Infinity) {
  const summary = feeds.find((item) => item.id === feed);
  if (!summary) throw new Error('서버에 등록되지 않은 Feed입니다.');
  if (summary.latestEntryId !== null && (!Number.isSafeInteger(summary.latestEntryId) || summary.latestEntryId < 1)) {
    throw new Error('잘못된 최신 Entry 번호입니다.');
  }
  let before = (summary.latestEntryId ?? 0) + 1;
  while (before > 1 && count > 0) {
    const size = Math.min(200, count);
    const rows = await api.before(feed, before, size);
    if (!Array.isArray(rows) || rows.length > size) throw new Error('잘못된 Feed 응답입니다.');
    for (const row of rows.reverse()) {
      if (row.feedId !== feed || !Number.isSafeInteger(row.id) || row.id < 1 || row.id >= before) throw new Error('잘못된 Entry 또는 순서입니다.');
      yield { ...row, feedTitle: summary.title };
      count--;
      before = row.id;
    }
    if (rows.length < size) break;
  }
}

/** 상대 기간은 종료 시각에서 거꾸로 계산한다. */
export function dateRange(options: { from?: string; to?: string; since?: string }) {
  const end = new Date(options.to === undefined ? Date.now() : Date.parse(options.to.trim())).toISOString();
  const since = options.since ?? '1d';
  if (!/^[1-9]\d*[dh]$/.test(since) || (options.from && options.since)) throw new Error('기간은 --from 또는 --since 7d/24h로 지정하세요.');
  const hours = Number.parseInt(since, 10) * (since.endsWith('d') ? 24 : 1);
  if (hours > 31 * 24) throw new Error('조회 기간은 최대 31일입니다.');
  const start = options.from === undefined ? Date.parse(end) - hours * 3600000 : Date.parse(options.from.trim());
  return { start: new Date(start).toISOString(), end };
}

type Window = { start: string; end: string };

function publication(entry: EntryView) {
  const date = Date.parse(entry.publishedAt ?? entry.firstSeenAt);
  if (!Number.isFinite(date)) throw new Error('게시일 또는 최초 수집 시각이 잘못되었습니다.');
  return date;
}

function byPublication(left: EntryView, right: EntryView) {
  return publication(right) - publication(left) || right.id - left.id;
}

function selection(entries: FeedTitledEntryView[], range: Window | undefined, limit: number | undefined, total = entries.length) {
  const window = range ? { windowStart: range.start, windowEnd: range.end, total } : {};
  return { ...window, dateBy: 'published', truncated: total > (limit ?? Infinity), entries: entries.slice(0, limit) };
}

/** 구 서버에서는 늦게 수집된 글도 찾도록 지정한 Feed의 전체 기록을 검사한다. 전체 서버 순회는 피한다. */
async function legacyPublished(api: Queries, feed: string | undefined, range: Window | undefined, limit?: number) {
  if (!feed) throw new Error('전체 게시일 조회에는 서버 업데이트가 필요합니다. Feed를 지정하세요.');
  const feeds = await api.feeds();
  const entries: FeedTitledEntryView[] = [];
  const start = range ? Date.parse(range.start) : -Infinity;
  const end = range ? Date.parse(range.end) : Infinity;
  for (const id of new Set(feed.split(','))) {
    for await (const row of history(api, feeds, id)) {
      const date = publication(row);
      if (start <= date && date < end) entries.push(row);
    }
  }
  return selection(entries.sort(byPublication), range, limit);
}

/** 기간 조회는 total 계산을 위해 끝까지, 단일 Feed의 최신 N건 조회는 요청 수까지만 읽는다. */
async function published(api: Queries, feed: string | undefined, range: Window | undefined, limit?: number) {
  const params = new URLSearchParams();
  if (feed) params.set('feedId', feed);
  if (range) {
    const span = Date.parse(range.end) - Date.parse(range.start);
    if (!(span > 0 && span <= 31 * 86400000)) throw new Error('조회 기간은 0일 초과 31일 이하여야 합니다.');
    params.set('from', range.start);
    params.set('to', range.end);
  }
  const entries: FeedTitledEntryView[] = [];
  let previous: FeedTitledEntryView | undefined;
  let total = 0;
  for (;;) {
    const size = range ? 500 : Math.min(500, (limit ?? 20) - entries.length);
    params.set('limit', String(size));
    const page = await api.published(params);
    if (page === undefined && entries.length === 0) return legacyPublished(api, feed, range, limit);
    if (!page || !Array.isArray(page.entries) || page.entries.length > size) throw new Error('잘못된 게시일 조회 응답입니다.');
    for (const row of page.entries) {
      const time = publication(row);
      if (!Number.isSafeInteger(row.id) || row.id < 1 || typeof row.title !== 'string' || typeof row.url !== 'string' ||
        (feed && !feed.split(',').includes(row.feedId)) || (previous && byPublication(previous, row) >= 0) ||
        (range && (time < Date.parse(range.start) || time >= Date.parse(range.end)))) throw new Error('잘못된 Entry 또는 게시일 순서입니다.');
      previous = row;
      total++;
      if (!limit || entries.length < limit) entries.push(row);
    }
    if (page.nextAfterId === null) return selection(entries, range, limit, total);
    const last = page.entries.at(-1);
    if (!last || page.nextAfterId !== last.id) throw new Error('잘못된 다음 페이지 위치입니다.');
    if (!range && entries.length === limit) return selection(entries, range, limit, total + 1);
    params.set('afterId', String(last.id));
    params.set('afterDate', last.publishedAt ?? last.firstSeenAt);
  }
}

/** Feed, Entry, Bookmark와 발행된 브리핑을 조회한다. */
export async function read(command: string, argument: string, options: {
  feed?: string; from?: string; to?: string; since?: string; limit?: string; kind?: string; 'date-by'?: string;
}, api: Queries, extract = localReader()) {
  const { feed, from, to, since, kind } = options;
  const limit = Number(options.limit ?? 20);
  switch (command) {
    case 'feeds list': return api.feeds();
    case 'feeds rank': return api.rank(argument);
    case 'bookmarks list': return api.bookmarks();
    case 'entries get': return api.entry(argument);
    case 'entries body': return api.body(argument);
    case 'entries original': {
      const entry = await api.entry(argument);
      return extract(entry.url);
    }
    case 'briefing list': {
      const params = new URLSearchParams({ limit: String(limit) });
      if (kind) params.set('kind', kind);
      return api.briefings(params);
    }
    case 'entries list': {
      const single = feed && !feed.includes(',') && !from && !to && !since;
      if (options['date-by'] !== 'first-seen') {
        return single ? published(api, feed, undefined, limit) : published(api, feed, dateRange(options), options.limit ? limit : undefined);
      }
      if (single) {
        const entries = [];
        for await (const row of history(api, await api.feeds(), feed, limit + 1)) entries.push(row);
        return { dateBy: 'first-seen', truncated: entries.length > limit, entries: entries.slice(0, limit) };
      }
      const range = dateRange(options);
      const result = await readWindow(api, feed, range.start, range.end, options.limit ? limit : undefined);
      result.entries.reverse();
      return { ...result, dateBy: 'first-seen' };
    }
    default: throw new Error('지원하지 않는 조회입니다.');
  }
}
