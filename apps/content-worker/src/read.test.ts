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
  const args = ['entries', 'list', '--feed', remote, '--limit', '2'];
  expect(JSON.parse((await run(args, env, request)).output)).toMatchObject({ truncated: true, entries: [{ id: 9 }, { id: 5 }] });
  expect(request.mock.calls[1][0]).toContain('wanted-backend/entries?before=10&limit=3');
  await expect(run(args, env, async () => Response.json([]))).rejects.toThrow('등록되지');
});

it('First Seen 범위와 Feed를 고정하고 마지막 페이지까지 읽어 최신 N개만 반환한다', async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ entries: [entry(1), entry(2)], nextAfterId: 2 }))
    .mockResolvedValueOnce(Response.json({ entries: [entry(3)], nextAfterId: null }));
  const args = ['entries', 'list', '--feed', 'geeknews,hn-best', '--since', '7d', '--to', '2026-12-24', '--limit', '2'];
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
