/** 읽음 신호를 남기지 않는 조회 경로만 사용한다(ADR-0019). 외부 원문 요청은 별도 명령이다. */
import type { BriefingListView, EntryRangePage, EntryView, FeedSummary, FeedTitledEntryView } from '@trendboda/api-types';
import { localReader } from './collection.ts';

/** 조회에는 인증 헤더를 보내지 않고 리다이렉트를 따라가지 않는다. */
export function queries(base: string, request: typeof fetch) {
  async function get<T>(path: string): Promise<T> {
    const response = await request(base + '/api/' + path, { redirect: 'error', signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error('조회 실패 (HTTP ' + response.status + ')');
    return await response.json() as T;
  }
  return {
    feeds: () => get<FeedSummary[]>('feeds'),
    rank: (feed: string) => get('feeds/' + encodeURIComponent(feed) + '/rank-snapshot'),
    bookmarks: () => get('bookmarks'),
    entry: (id: string) => get<FeedTitledEntryView>('entries/' + id),
    body: (id: string) => get<{ markdown: string | null }>('entries/' + id + '/stored-body'),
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
async function latest(api: Queries, feed: string, limit: number) {
  const summary = (await api.feeds()).find((item) => item.id === feed);
  if (!summary) throw new Error('서버에 등록되지 않은 Feed입니다.');
  const entries: EntryView[] = [];
  let before = (summary.latestEntryId ?? 0) + 1;
  while (before > 1 && entries.length <= limit) {
    const size = Math.min(200, limit + 1 - entries.length);
    const rows = await api.before(feed, before, size);
    if (!Array.isArray(rows) || rows.length > size) throw new Error('잘못된 Feed 응답입니다.');
    for (const row of rows.reverse()) {
      if (row.feedId !== feed || !Number.isSafeInteger(row.id) || row.id < 1 || row.id >= before) throw new Error('잘못된 Entry 또는 순서입니다.');
      entries.push(row);
      before = row.id;
    }
    if (rows.length < size) break;
  }
  return { truncated: entries.length > limit, entries: entries.slice(0, limit) };
}

/** 명시적 기간은 First Seen 기준이다. 상대 기간은 종료 시각에서 거꾸로 계산한다. */
export function dateRange(options: { from?: string; to?: string; since?: string }) {
  const end = new Date(options.to === undefined ? Date.now() : Date.parse(options.to.trim())).toISOString();
  const since = options.since ?? '1d';
  if (!/^[1-9]\d*[dh]$/.test(since) || (options.from && options.since)) throw new Error('기간은 --from 또는 --since 7d/24h로 지정하세요.');
  const hours = Number.parseInt(since, 10) * (since.endsWith('d') ? 24 : 1);
  if (hours > 31 * 24) throw new Error('조회 기간은 최대 31일입니다.');
  const start = options.from === undefined ? Date.parse(end) - hours * 3600000 : Date.parse(options.from.trim());
  return { start: new Date(start).toISOString(), end };
}

/** Feed, Entry, Bookmark와 발행된 브리핑을 조회한다. */
export async function read(command: string, argument: string, options: {
  feed?: string; from?: string; to?: string; since?: string; limit?: string; kind?: string;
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
      if (feed && !feed.includes(',') && !from && !to && !since) return latest(api, feed, limit);
      const range = dateRange(options);
      const result = await readWindow(api, feed, range.start, range.end, options.limit ? limit : undefined);
      result.entries.reverse();
      return result;
    }
    default: throw new Error('지원하지 않는 조회입니다.');
  }
}
