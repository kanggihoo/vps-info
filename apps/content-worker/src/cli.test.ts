/** 임시 SQLite와 대체 HTTP 응답으로 실제 CLI의 목록 조회, 단건 저장, 재전송을 검증한다. */
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { IngestRequest } from '@trendboda/api-types';
import { settings, missingEntries } from './api.ts';
import { run } from './cli.ts';
import { sync } from './sync.ts';
import { localReader, buildUpload } from './collection.ts';
import { openOutbox } from './outbox.ts';

let directory: string;
let env: NodeJS.ProcessEnv;
const feedId = 'geeknews';
const summary = 'FooBar는 오픈소스 프로젝트입니다. 사용법을 소개합니다.';
const view = { markdown: '[FooBar](https://example.org/project)' + summary.slice(6), title: '기사', siteName: null, byline: null };
const entry = (id: number) => ({ id, feedId, summary, url: 'https://example.org/' + id });
const scope = { feed: feedId, mode: 'apply' } as const;
const page = (ids: number[], nextAfterId: number | null = null) =>
  Response.json({ contentStatus: 'missing', entries: ids.map(entry), nextAfterId });
const ok = (body: RequestInit['body'], status = 'accepted') => {
  const { kind, idempotencyKey } = JSON.parse(body as string) as IngestRequest;
  return Response.json({ kind, idempotencyKey, status });
};
const read = async () => view;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'worker-'));
  env = { VPS_INFO_STATE_DIR: directory, VPS_INFO_ENV_FILE: join(directory, 'config'), INGEST_URL: 'http://localhost:8000', INGEST_TOKEN: 'fixture' };
});
afterEach(() => { rmSync(directory, { recursive: true, force: true }); });

it('잘못된 요청을 네트워크 접근 전에 거절하고 Feed 지원 범위와 옵션을 알려준다', async () => {
  expect((await run([], env)).output).toContain('--all');
  expect((await run(['feeds', 'list'], env)).output).toContain(feedId);
  const localFeeds = (await run(['feeds', 'list', '--json'], env)).output;
  for (const jobFeed of ['wanted-backend', 'jumpit-backend', 'saramin-backend', 'linkareer-backend']) {
    expect(localFeeds).toContain(jobFeed);
  }
  expect(localFeeds).not.toContain('openrouter-models');
  const request = vi.fn();
  for (const args of ['content status --feed openrouter-models', 'content backfill --all', 'content backfill --feed geeknews',
    'content backfill --feed geeknews --limit -1', 'content backfill --feed geeknews --limit 0', 'content status --apply',
    'content status --from bad', 'content status --from 2026-02-01 --to 2026-01-01', 'content backfill --feed geeknews --all --limit 3']) {
    await expect(run(args.split(' '), env, request)).rejects.toThrow();
  }
  expect(request).not.toHaveBeenCalled();
  expect(() => settings({ ...env, INGEST_URL: 'file:///no' })).toThrow('INGEST_URL');
  writeFileSync(env.VPS_INFO_ENV_FILE!, 'INGEST_URL=https://example.org/\n');
  expect(settings({ ...env, INGEST_URL: undefined }).base).toBe('https://example.org');
  await expect(run(['outbox', 'flush', '--apply'], { ...env, INGEST_TOKEN: undefined })).rejects.toThrow('INGEST_TOKEN');
});

it('조회 시점과 Feed를 고정한 채 다음 페이지로 이동하고 잘못된 Cursor와 구 서버를 거절한다', async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(page([3, 2], 2)).mockResolvedValueOnce(page([1]));
  const result = await run(['content', 'status', '--feed', feedId, '--json'], env, request);
  expect(JSON.parse(result.output)).toEqual({ missing: 3, feeds: { geeknews: 3 } });
  const [first, second] = request.mock.calls.map(([url]) => new URL(url as string).searchParams);
  expect(first.get('limit')).toBe('100');
  expect(first.get('from')).toBeNull();
  expect(first.get('feedId')).toBe(feedId);
  expect(second.get('to')).toBe(first.get('to'));
  expect(second.get('afterId')).toBe('2');
  for (const response of [page([2, 3]), page([3], 2), page([], 2), Response.json({ entries: [] }), new Response('', { status: 500 })]) {
    await expect(run(['content', 'status'], env, async () => response)).rejects.toThrow();
  }
  expect((await run(['content', 'status'], env, async () => page([]))).output).toContain('미수집 0건');
  const rows = missingEntries('http://localhost', { limit: 1, from: '2024-01-01' }, async (url) => {
    expect(url as string).toContain('from=2024-01-01');
    return page([9], 9);
  });
  const received = [];
  for await (const row of rows) received.push(row);
  expect(received).toEqual([entry(9)]);
});

it('발췌문 링크를 무시하고 일반 URL과 코드 예제 및 긴 Markdown을 보존한다', () => {
  const markdown = view.markdown + '\n> ~~~md\n> ![예제](data:image/png;base64,AA==)\n> ~~~\n' + '글'.repeat(8000);
  const { body } = buildUpload(entry(7), { ...view, markdown });
  expect(JSON.parse(body)).toMatchObject({ kind: 'entry.content', payload: { entryId: 7, markdown } });
  for (const patch of [{ title: '' }, { byline: '글'.repeat(2001) }, { markdown: '다른 본문' }, { siteName: 'x\0' },
    { markdown: summary + '\nAttention Required! | Cloudflare' }]) {
    expect(() => buildUpload(entry(1), { ...view, ...patch })).toThrow('unverified-content');
  }
  expect(() => buildUpload({ ...entry(1), feedId: 'samsung-tech' }, { ...view, markdown: '한'.repeat(700000) })).toThrow('too-large');
});

it('단건 거절, 차단, 개별 글 오류가 다른 글 전송을 막지 않는다', async () => {
  const responses = [400, 409, 413, 201, 200];
  const request = vi.fn<typeof fetch>(async (_, init) => {
    if (!init?.body) return page([7, 6, 5, 4, 3, 2, 1]);
    const status = responses.shift()!;
    return status >= 400 ? Response.json({ message: '본문 오류' }, { status }) : ok(init.body, status === 201 ? 'accepted' : 'duplicate');
  });
  const result = await sync(settings(env), scope, request, async (url) => {
    if (url.endsWith('7')) throw new Error('host-paused');
    if (url.endsWith('6')) return { ...view, markdown: '' };
    return view;
  });
  expect(result).toMatchObject({ examined: 7, failed: 5, accepted: 1, duplicate: 1, pending: 0, stopped: '' });
  expect(result.errors.slice(-3)).toEqual([
    { entryId: 5, reason: 'HTTP 400' }, { entryId: 4, reason: 'HTTP 409' }, { entryId: 3, reason: 'HTTP 413' },
  ]);
  expect(responses).toHaveLength(0);
});

it('전송 중단 후 같은 서버에서만 재전송하며 본문과 토큰을 목록에 출력하지 않는다', async () => {
  const config = settings(env);
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(page([2, 1])).mockRejectedValueOnce(new Error('offline'));
  expect(await sync(config, scope, request, read)).toMatchObject({ examined: 1, pending: 1, stopped: '전송 결과 미확인' });
  expect(statSync(config.path).mode & 0o777).toBe(0o600);
  const listing = (await run(['outbox', 'list', '--json'], env)).output;
  expect(JSON.parse(listing)).toMatchObject([{ entryId: 2, attempts: 1 }]);
  expect(listing).not.toContain('FooBar');
  expect(listing).not.toContain('fixture');
  const other = openOutbox(config.path, 'http://localhost:8001');
  expect(other.list()).toEqual([]);
  other.close();
  const again = vi.fn<typeof fetch>().mockResolvedValueOnce(page([2])).mockResolvedValueOnce(new Response('', { status: 401 }));
  const reader = vi.fn();
  expect(await sync(config, scope, again, reader)).toMatchObject({ pending: 1, stopped: '전송 중단 (HTTP 401)' });
  expect(reader).not.toHaveBeenCalled();
  for (const response of [Response.json({ message: '지원하지 않는 kind입니다.' }, { status: 400 }), Response.json({})]) {
    const failed = await run(['outbox', 'flush', '--apply'], env, async () => response);
    expect(failed.code).toBe(2);
  }
  const flush = await run(['outbox', 'flush', '--apply', '--feed', feedId], env, async (_, init) => ok(init!.body, 'duplicate'));
  expect(JSON.parse(flush.output)).toMatchObject({ duplicate: 1, pending: 0 });
  expect(flush.code).toBe(0);
});

it('기본 미리보기는 전송하지 않고 조회 실패 시 중단 사유를 돌려준다', async () => {
  const request = vi.fn<typeof fetch>(async () => page([1]));
  const preview = await sync(settings(env), { ...scope, mode: 'preview' }, request, read);
  expect(preview).toMatchObject({ preview: true, extracted: 1, accepted: 0 });
  expect(request).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('/api/entries?'), expect.anything());
  expect(existsSync(settings(env).path)).toBe(false);
  const args = ['content', 'backfill', '--feed', feedId, '--all', '--json'];
  expect(JSON.parse((await run(args, env, async () => page([]))).output).preview).toBe(true);
  const failed = await run([...args, '--apply'], env, async () => new Response('', { status: 500 }));
  expect(failed.code).toBe(2);
  expect(JSON.parse(failed.output).stopped).toContain('목록 조회 실패');
});

it('차단한 호스트만 건너뛰고 다른 도메인과 404 이후 글의 요청을 이어간다', async () => {
  const wait = vi.fn(async () => {});
  const fetchPage = vi.fn(async (url: string) => ({ status: Number(new URL(url).pathname.slice(1)),
    contentType: 'text/html', html: '<html><body><p>직접 읽은 본문</p></body></html>', finalUrl: url }));
  const reader = localReader(fetchPage, wait);
  for (const code of [403, 429]) {
    await expect(reader('https://h' + code + '.org/' + code)).rejects.toMatchObject({ httpStatus: code });
    await expect(reader('https://h' + code + '.org/200')).rejects.toThrow('host-paused');
  }
  for (let i = 0; i < 4; i++) await expect(reader('https://another.org/404')).rejects.toMatchObject({ httpStatus: 404 });
  expect((await reader('https://another.org/200')).markdown).toContain('본문');
  expect(wait).toHaveBeenCalledTimes(4);
  for (let i = 0; i < 3; i++) await expect(reader('https://down.org/503')).rejects.toMatchObject({ httpStatus: 503 });
  await expect(reader('https://down.org/200')).rejects.toThrow('host-paused');
});

it('한국어 Markdown이 없을 때 영어판을 받기 전에도 호스트 간격을 지킨다', async () => {
  const wait = vi.fn(async () => {});
  const reader = localReader(async (url) => ({
    status: url.includes('ko-KR') ? 404 : 200, finalUrl: url, contentType: 'text/markdown', html: '# Example\n\nBody',
  }), wait);
  expect((await reader('https://developers.openai.com/ko-KR/blog/example')).markdown).toBe('Body');
  expect(wait).toHaveBeenCalledTimes(1);
});

it('다른 도메인을 거치는 리다이렉트에는 고정 대기를 추가하지 않는다', async () => {
  const wait = vi.fn(async () => {});
  const reader = localReader(async (url, redirect) => {
    for (const host of ['a', 'b', 'c', 'c']) await redirect!(new URL('https://' + host + '.example.org'));
    return { status: 200, finalUrl: url, contentType: 'text/html', html: '<html><body><p>직접 읽은 본문</p></body></html>' };
  }, wait);
  await reader('https://example.org');
  expect(wait).toHaveBeenCalledTimes(1);
});

it('content refresh는 지정한 Entry만 검증·미리보기하고 --apply에서 overwrite: true로 새로 보낸다', async () => {
  const bad = vi.fn();
  for (const args of ['content refresh', 'content refresh --entry 0', 'content refresh --entry abc', 'content refresh --entry 1,']) {
    await expect(run(args.split(' '), env, bad)).rejects.toThrow();
  }
  expect(bad).not.toHaveBeenCalled();

  const request = vi.fn<typeof fetch>(async (url, init) => {
    if (init?.method === 'POST') return ok(init.body);
    if ((url as string).endsWith('/entries/404')) return new Response('', { status: 404 });
    if ((url as string).endsWith('/entries/99')) return Response.json({ id: 99, feedId: 'openrouter-models', url: 'https://example.org/99', summary: null });
    return Response.json(entry(7));
  });
  const preview = await sync(settings(env), { entryIds: [7, 404, 99], overwrite: true, mode: 'preview' }, request, read);
  expect(preview).toMatchObject({ preview: true, examined: 3, extracted: 1, accepted: 0, failed: 2 });
  expect(preview.errors).toEqual([{ entryId: 404, reason: 'HTTP 404' }, { entryId: 99, reason: 'unsupported-feed' }]);
  expect(existsSync(settings(env).path)).toBe(false);

  const stale = openOutbox(settings(env).path, 'http://localhost:8000');
  stale.put({ entryId: 7, feedId, body: JSON.stringify({ stale: true }) });
  stale.close();
  const applied = await sync(settings(env), { entryIds: [7], overwrite: true, mode: 'apply' }, request, read);
  expect(applied).toMatchObject({ preview: false, examined: 1, extracted: 1, accepted: 1, failed: 0, pending: 0 });
  const sent = request.mock.calls.find(([, init]) => init?.method === 'POST')!;
  expect(JSON.parse(sent[1]!.body as string)).toMatchObject({ kind: 'entry.content', payload: { entryId: 7, overwrite: true } });

  const cliPreview = await run(['content', 'refresh', '--entry', '7,7', '--json'], env, async () => Response.json(entry(7)));
  expect(JSON.parse(cliPreview.output)).toMatchObject({ preview: true, examined: 1 });
  expect(() => buildUpload(entry(7), view, { overwrite: true })).not.toThrow();
  expect(JSON.parse(buildUpload(entry(7), view, { overwrite: true }).body).payload.overwrite).toBe(true);
});
