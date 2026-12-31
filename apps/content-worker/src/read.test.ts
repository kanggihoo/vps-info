/** 읽기 전용 명령의 네트워크 범위와 페이지 순서, 잘못된 옵션 차단을 확인한다. */
import { expect, it, vi } from 'vitest';
import { run } from './cli.ts';
import { queries, read } from './read.ts';

const env = { INGEST_URL: 'https://example.org', VPS_INFO_ENV_FILE: '/dev/null' };
const entry = (id: number) => ({ id, feedId: 'geeknews', title: '글', url: 'https://example.org/' + id });

it('읽기 전용 명령은 토큰 없이 지정된 서버의 조회 API만 사용한다', async () => {
  for (const [command, path, value] of [
    ['feeds list --remote', 'feeds', [{ id: 'geeknews' }]],
    ['feeds rank hn-best', 'feeds/hn-best/rank-snapshot', { entries: [] }],
    ['entries get 1', 'entries/1', entry(1)],
    ['entries body 1', 'entries/1/stored-body', { markdown: null }],
    ['bookmarks list', 'bookmarks', [entry(1)]],
    ['briefing list --kind briefing.daily --limit 1', 'briefings?limit=1&kind=briefing.daily', { briefings: [] }],
  ] as const) {
    const request = vi.fn<typeof fetch>(async () => Response.json(value));
    const output = await run(command.split(' '), env, request);
    expect(JSON.parse(output.output)).toEqual(value);
    expect(request).toHaveBeenCalledExactlyOnceWith(env.INGEST_URL + '/api/' + path, { redirect: 'error', signal: expect.any(AbortSignal) });
  }
});

it('원문 수집 미지원 Feed도 최신 Entry부터 조회하고 추가 글이 있으면 표시한다', async () => {
  const remote = 'wanted-backend';
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json([{ id: remote, latestEntryId: 9 }]))
    .mockResolvedValueOnce(Response.json([2, 5, 9].map((id) => ({ id, feedId: remote }))));
  const args = ['entries', 'list', '--date-by', 'first-seen', '--feed', remote, '--limit', '2'];
  expect(JSON.parse((await run(args, env, request)).output)).toMatchObject({ truncated: true, entries: [{ id: 9 }, { id: 5 }] });
  expect(request.mock.calls[1][0]).toContain('wanted-backend/entries?before=10&limit=3');
  await expect(run(args, env, async () => Response.json([]))).rejects.toThrow('등록되지');
});

it('First Seen 범위와 Feed를 고정하고 마지막 페이지까지 읽어 최신 N개만 반환한다', async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ entries: [entry(1), entry(2)], nextAfterId: 2 }))
    .mockResolvedValueOnce(Response.json({ entries: [entry(3)], nextAfterId: null }));
  const args = ['entries', 'list', '--date-by', 'first-seen', '--feed', 'geeknews,hn-best', '--since', '7d', '--to', '2026-12-24T00:00:00Z', '--limit', '2'];
  expect(JSON.parse((await run(args, env, request)).output)).toMatchObject({
    total: 3, truncated: true, entries: [{ id: 3 }, { id: 2 }], windowStart: '2026-12-17T00:00:00.000Z',
  });
  const [first, second] = request.mock.calls.map(([url]) => new URL(url as string).searchParams);
  expect(first.get('feedId')).toBe('geeknews,hn-best');
  expect(second.get('afterId')).toBe('2');
  second.delete('afterId');
  expect(second.toString()).toBe(first.toString());
  for (const page of [{}, { entries: [], nextAfterId: 2 }, { entries: [entry(1)], nextAfterId: 2 },
    { entries: [entry(2), entry(1)], nextAfterId: null }, { entries: [{ ...entry(1), feedId: 'other' }], nextAfterId: null }]) {
    await expect(run(args, env, async () => Response.json(page))).rejects.toThrow();
  }
  await expect(run(args, env, async () => new Response(null, { status: 401 }))).rejects.toThrow('401');
});

it('잘못된 범위, 읽음 기록 경로, 쓰기 옵션 혼동은 조회와 전송 전에 중단한다', async () => {
  const request = vi.fn();
  for (const command of ['entries list --since 32d', 'entries list --since 5m', 'entries list --since 1d --from 2026-01-01',
    'entries list --feed a --feed b', 'entries list --feed a,,b', 'entries body 1/reader', 'entries get 0', 'feeds rank ..',
    'entries body 4 --apply', 'briefing push file --dry-run --apply', 'briefing push', 'briefing fetch --limit 3',
    'briefing list --kind=', 'briefing list --kind invalid', 'briefing list --limit 101', 'briefing pending --apply', 'briefing flush', 'outbox flush', 'feeds list --remote --apply']) {
    await expect(run(command.split(' '), env, request)).rejects.toThrow();
  }
  expect(request).not.toHaveBeenCalled();
});

it('원문 요청은 Entry의 URL을 로컬 추출기에 넘기고 서버에는 메타데이터만 요청한다', async () => {
  const request = vi.fn<typeof fetch>(async () => Response.json(entry(7)));
  const view = { title: '원문', markdown: '본문', byline: null, siteName: null };
  const extract = vi.fn(async () => view);
  expect(await read('entries original', '7', {}, queries(env.INGEST_URL, request), extract)).toEqual(view);
  expect(request).toHaveBeenCalledExactlyOnceWith(env.INGEST_URL + '/api/entries/7', expect.objectContaining({ redirect: 'error' }));
  expect(extract).toHaveBeenCalledExactlyOnceWith(entry(7).url);
});

const story = (id: number, publishedAt: string | null, firstSeenAt = '2026-12-25T03:00:00Z') =>
  ({ ...entry(id), publishedAt, firstSeenAt });
const start = '2026-12-23T15:00:00.000Z';
const end = '2026-12-24T15:00:00.000Z';
const period = ['entries', 'list', '--feed', 'geeknews', '--from', '2026-12-24', '--to', '2026-12-25'];

it('한국 자정으로 게시일을 필터링하고 마지막 시각과 id로 페이지를 잇는다', async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ entries: [story(3, '2026-12-24T14:59:00Z'), story(7, null, start)], nextAfterId: 7 }))
    .mockResolvedValueOnce(Response.json({ entries: [story(1, start)], nextAfterId: null }));
  expect(JSON.parse((await run([...period, '--limit', '2'], env, request)).output)).toMatchObject({
    dateBy: 'published', windowStart: start, windowEnd: end, total: 3, truncated: true, entries: [{ id: 3 }, { id: 7 }],
  });
  const [first, second] = request.mock.calls.map(([url]) => new URL(url as string));
  expect(first.pathname).toBe('/api/published-entries');
  expect(Object.fromEntries(first.searchParams)).toEqual({ from: start, to: end, feedId: 'geeknews', limit: '500' });
  expect(second.searchParams.get('afterDate')).toBe(start);
  expect(second.searchParams.get('afterId')).toBe('7');
});

it('최신 N개는 기간 없이 게시일 내림차순으로 받고 이후 페이지는 요청하지 않는다', async () => {
  const request = vi.fn<typeof fetch>(async () => Response.json({ entries: [story(3, end), story(10, start)], nextAfterId: 10 }));
  const result = await run(['entries', 'list', '--feed', 'geeknews', '--limit', '2'], env, request);
  expect(JSON.parse(result.output)).toMatchObject({ truncated: true, entries: [{ id: 3 }, { id: 10 }] });
  expect(request).toHaveBeenCalledExactlyOnceWith(env.INGEST_URL + '/api/published-entries?feedId=geeknews&limit=2', expect.anything());
});

it('게시일 조회를 지원하지 않는 서버에서는 지정한 Feed를 끝까지 조회하고 전체 서버 순회는 하지 않는다', async () => {
  const absent = () => new Response(null, { status: 404 });
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(absent())
    .mockResolvedValueOnce(Response.json([{ id: 'geeknews', title: '뉴스', latestEntryId: 201 }]))
    .mockResolvedValueOnce(Response.json(Array.from({ length: 200 }, (_, i) => story(i + 2, end, start))))
    .mockResolvedValueOnce(Response.json([story(1, start)]));
  const result = JSON.parse((await run(period, env, request)).output);
  expect(result).toMatchObject({ total: 1, truncated: false, entries: [{ id: 1, feedTitle: '뉴스' }] });
  expect(request.mock.calls[3][0]).toContain('before=2&limit=200');
  await expect(run(['entries', 'list'], env, async () => absent())).rejects.toThrow('서버 업데이트');
  await expect(run(period, env, async () => new Response(null, { status: 401 }))).rejects.toThrow('401');
});

it.each([
  ['목록 누락', {}, '게시일 조회 응답'],
  ['종료 시각 포함', { entries: [story(3, end)], nextAfterId: null }, '게시일 순서'],
  ['게시일이 같은 글의 ID 역전', { entries: [story(1, start), story(2, start)], nextAfterId: null }, '게시일 순서'],
  ['잘못된 날짜', { entries: [story(1, 'bad')], nextAfterId: null }, '게시일 또는 최초 수집 시각'],
  ['커서 누락', { entries: [story(1, start)] }, '다음 페이지 위치'],
  ['마지막 글과 다른 커서', { entries: [story(1, start)], nextAfterId: 2 }, '다음 페이지 위치'],
] as const)('게시일 조회 오류를 구분한다 (%s)', async (_, page, reason) => {
  await expect(run(period, env, async () => Response.json(page))).rejects.toThrow(reason);
});

it('알 수 없는 날짜 기준과 쓰기 명령의 날짜 기준 변경을 요청 전에 거절한다', async () => {
  const request = vi.fn();
  for (const command of ['entries list --date-by bogus', 'content status --date-by published',
    'briefing fetch --date-by published', 'content backfill --feed geeknews --all --apply --date-by published']) {
    await expect(run(command.split(' '), env, request)).rejects.toThrow();
  }
  expect(request).not.toHaveBeenCalled();
});
