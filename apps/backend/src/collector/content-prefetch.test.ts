/** CI에서도 같은 마이그레이션과 SQL로 수집기와 Reader API 사이의 저장 경쟁을 확인한다(ADR-0023). */
import { eq, lt } from 'drizzle-orm';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { request } from 'undici';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import type { AdminErrorPage, AdminAttemptPage, AdminOverview, EntryView } from '@trendboda/api-types';
import { connectionPool, database } from '../db/database-client.ts';
import { collectionError, contentDomainCircuit as circuit, entry, entryContent, feed, fetchAttempt } from '../db/schema.ts';
import { createDrizzleIngestStore } from '../server/ingest/ingest-store.ts';
import { buildServer } from '../server/build-server.ts';
import { resetDatabase } from '../test-support/reset-database.ts';
import { markInterruptedAttemptsFailed, runFetchAttempt } from '../shared/fetch-attempt.ts';
import { findFeedDefinition } from '../feed-definitions.ts';
import { logger } from '../shared/logger.ts';
import { runCollector } from './collector-runner.ts';
import { runContentPrefetchTurn } from './content-prefetch.ts';

vi.mock('node:timers/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:timers/promises')>();
  return { ...original, setTimeout: vi.fn(original.setTimeout) };
});

vi.mock('undici', async (importOriginal) => ({
  ...await importOriginal<typeof import('undici')>(), request: vi.fn(),
}));

function respond(statusCode: number, headers: Record<string, string> = {}, html = '') {
  const body = Readable.from([Buffer.from(html)]);
  return { statusCode, headers, body } as unknown as Awaited<ReturnType<typeof request>>;
}

// CI에는 별도 PostgreSQL 서비스가 없다. DB 연결만 메모리 PostgreSQL로 대체한다.
vi.mock('../db/database-client.ts', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  const { migrate } = await import('drizzle-orm/pglite/migrator');
  const { MIGRATIONS_DIRECTORY } = await import('../db/migrations-directory.ts');
  const client = new PGlite();
  const database = drizzle(client);
  await migrate(database, { migrationsFolder: MIGRATIONS_DIRECTORY });
  return { database, connectionPool: { end: () => client.close() } };
});

const makeArticle = (finalUrl: string, status = 200) => ({
  finalUrl, status, contentType: 'text/html', html: '<html><body><p>직접 읽은 본문</p></body></html>',
});
const server = await buildServer({ logger: false, fetchOriginalPage: async (url) => makeArticle(url) });
const readOverview = async () => (await server.inject('/api/admin/overview')).json<AdminOverview>();
beforeEach(async () => {
  vi.mocked(request).mockReset();
  await resetDatabase();
  await runCollector(['--once', 'geeknews'], { fetchEntries: async () =>
    [1, 2, 3, 4].map((id) => ({ title: '글', url: `https://example.org/${id}`, raw: {} })) });
  await database.update(feed).set({ nextRunAt: new Date(Date.now() + 60_000) });
});
afterAll(async () => {
  await server.close();
  await connectionPool.end();
});

it('Feed와 원문 수집을 구분하고 완료된 작업에 결과와 소요 시간을 기록한다', async () => {
  const info = vi.spyOn(logger, 'info');
  const error = vi.spyOn(logger, 'error');
  try {
    await runCollector(['--once', 'geeknews'], { fetchEntries: async () => [{ title: '글', url: 'https://example.org/1', raw: {} }] });
    await runContentPrefetchTurn({ now: () => new Date(), fetchOriginalPage: async (url) => makeArticle(url) });
    await runContentPrefetchTurn({ now: () => new Date(Date.now() + 60_000), fetchOriginalPage: async (url) => makeArticle(url, 503) });
    const success = { feedId: 'geeknews', durationMs: expect.any(Number), outcome: 'success' };
    expect(info).toHaveBeenCalledWith(expect.objectContaining({ ...success, event: 'feed.fetch', inserted: 0 }), 'Feed 수집 완료');
    expect(info).toHaveBeenCalledWith(expect.objectContaining({ ...success, event: 'entry.prefetch', entryId: 4 }), '원문 수집 완료');
    expect(error).toHaveBeenCalledWith(expect.objectContaining({
      event: 'entry.prefetch', outcome: 'failed', entryId: 3, reason: 'upstream-status',
    }), '원문 수집 실패');
  } finally {
    info.mockRestore();
    error.mockRestore();
  }
});

it('미리 수집한 글은 조회 순서와 관계없이 본문 상태만 보이고 읽음 기록을 남기지 않는다', async () => {
  const now = new Date('2026-12-24T02:00:00Z');
  await database.update(entry).set({ firstSeenAt: now });
  await database.update(entry).set({ bookmarkedAt: now }).where(eq(entry.id, 4));
  await runContentPrefetchTurn({ now: () => now, fetchOriginalPage: async (url) => makeArticle(url) });
  const ready = { id: 4, contentStatus: 'ready' };
  const missing = { id: 3, contentStatus: null };
  const read = async (path: string) => {
    const response = await server.inject('/api/' + path);
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toMatch(/"raw"|"markdown"|직접 읽은 본문/);
    return response.json();
  };
  const period = 'feedId=geeknews&from=2026-12-24&to=2026-12-25&limit=2';
  expect(await read('entries?' + period + '&afterId=2')).toMatchObject({ entries: [missing, ready], nextAfterId: null });
  expect(await read('published-entries?' + period)).toMatchObject({ entries: [ready, missing], nextAfterId: 3 });
  expect(await read('feeds/geeknews/entries?after=2')).toMatchObject([missing, ready]);
  expect(await read('feeds/geeknews/entries?before=5&limit=2')).toMatchObject([missing, ready]);
  expect(await read('bookmarks')).toMatchObject([ready]);
  expect(await read('entries/4')).toMatchObject(ready);
  expect(await database.select({ opened: entry.openedAt, read: entry.readerFetchedAt }).from(entry).where(eq(entry.id, 4)))
    .toEqual([{ opened: null, read: null }]);
});

it('한국어 Markdown이 없으면 같은 호스트에서 5초 뒤 영어판을 받아 저장한다', async () => {
  const url = 'https://developers.openai.com/ko-KR/blog/example';
  await database.update(entry).set({ feedId: 'openai-developer-blog', url }).where(eq(entry.id, 4));
  let time = Date.now();
  const sent: number[] = [];
  vi.mocked(sleep).mockImplementationOnce(async (delay) => { time += delay ?? 0; });
  const fetchOriginalPage = async (address: string) => {
    if (address === 'https://example.org/3') return makeArticle(address);
    sent.push(time);
    return { status: address === url + '.md' ? 404 : 200, finalUrl: address, contentType: 'text/markdown', html: '# Example\n\nBody' };
  };
  await runContentPrefetchTurn({ now: () => new Date(time), fetchOriginalPage });
  expect(sent[1] - sent[0]).toBe(5000);
  expect((await server.inject('/api/entries/4/reader')).json()).toMatchObject({ title: 'Example', markdown: 'Body' });
});

it('수집 도중 사용자가 먼저 저장하면 뒤늦은 사이트 실패가 저장본을 덮지 않는다', async () => {
  const signals = new EventEmitter();
  const reader = '/api/entries/4/reader';
  const fetchOriginalPage = vi.fn(async (url: string) => {
    signals.emit('SIGINT');
    await server.inject(reader);
    return makeArticle(url, 503);
  });
  await runCollector([], { signals, fetchOriginalPage });
  expect(fetchOriginalPage.mock.calls.map(([url]) => url)).toEqual(['https://example.org/4']);
  expect((await server.inject('/api/entries/4')).json<EntryView>().contentStatus).toBe('ready');
  expect((await server.inject(reader)).json()).toMatchObject({ markdown: '직접 읽은 본문' });
  expect((await readOverview()).contentDomainCircuits).toMatchObject([{ domain: 'example.org', consecutiveFailures: 1 }]);
});

it('관리자가 미리 수집을 끄면 차단 만료 후에도 요청하지 않고 재개하면 복구를 확인한다', async () => {
  const start = Date.now();
  const now = () => new Date(start);
  const rejectRequest = async (url: string) => makeArticle(url, 429);
  for (let index = 0; index < 3; index++) await runContentPrefetchTurn({ now, fetchOriginalPage: rejectRequest });
  expect((await readOverview()).contentDomainCircuits).toMatchObject([{ state: 'open' }]);
  const toggle = (id: string, prefetchContent: boolean) => server.inject({
    method: 'PATCH', url: '/api/admin/feeds/' + id, payload: { prefetchContent },
  });
  const unsupported = await toggle('openrouter-models', true);
  expect(unsupported.statusCode).toBe(409);
  expect(unsupported.json().message).toContain('본문 미리 수집');
  expect((await toggle('geeknews', false)).statusCode).toBe(204);
  const fetchOriginalPage = vi.fn(async (url: string) => makeArticle(url));
  const probe = () => runContentPrefetchTurn({ now: () => new Date(start + 3_600_000), fetchOriginalPage });
  await probe();
  expect(fetchOriginalPage).not.toHaveBeenCalled();
  expect((await toggle('geeknews', true)).statusCode).toBe(204);
  await probe();
  expect(fetchOriginalPage).toHaveBeenCalledTimes(1);
  expect((await readOverview()).contentDomainCircuits).toEqual([]);
});

it.each([
  [429, '90000', 90_000_000, 'open'],
  [429, '1', 900_000, 'open'],
  [503, 'Mon, 14 Dec 2026 02:00:00 GMT', 3_600_000, 'closed'],
] as const)('%i 응답의 Retry-After %s 동안 다른 글도 요청하지 않는다', async (status, header, delay, state) => {
  const start = Date.parse('2026-12-14T01:00:00Z');
  await database.update(entry).set({ firstSeenAt: new Date(start) });
  const runTurn = (offset: number) => runContentPrefetchTurn({ now: () => new Date(start + offset) });
  vi.mocked(request).mockResolvedValueOnce(respond(status, { 'retry-after': header }))
    .mockResolvedValueOnce(respond(200, {}, '<html><body><p>복구</p></body></html>'));
  await runTurn(0);
  expect((await readOverview()).contentDomainCircuits).toMatchObject([{
    state, openedUntil: new Date(start + delay).toISOString(),
  }]);
  await runTurn(delay - 1);
  expect(request).toHaveBeenCalledTimes(1);
  await runTurn(delay);
  expect(request).toHaveBeenCalledTimes(2);
  expect((await readOverview()).contentDomainCircuits).toEqual([]);
});

it('리다이렉트 도착지의 429는 원래 호스트의 실패로 세지 않는다', async () => {
  vi.mocked(request).mockResolvedValueOnce(respond(302, { location: 'https://BLOG.example:8443/post' }))
    .mockResolvedValueOnce(respond(429, { 'retry-after': '7200' }));
  const time = Date.now();
  await runContentPrefetchTurn({ now: () => new Date(time) });
  expect(vi.mocked(request).mock.calls.map(([url]) => url instanceof URL ? url.href : url)).toEqual(['https://example.org/4', 'https://blog.example:8443/post']);
  expect((await readOverview()).contentDomainCircuits).toMatchObject([
    { domain: 'blog.example', consecutiveFailures: 1, state: 'open', openedUntil: new Date(time + 7_200_000).toISOString() },
  ]);
  expect((await server.inject('/api/entries/4')).json<EntryView>().contentStatus).toBe('deferred');
});

const higgsfield = 'https://higgsfield.ai/@creator/blogs/demo';
const videoPage = '<html><body><script>post={title:"Demo",contentUrl:"https://cdn.example/demo.bin"}</script></body></html>';

it('Higgsfield 본문 바이너리가 리다이렉트되면 실제 응답한 CDN에만 오류를 기록한다', async () => {
  await database.update(entry).set({ url: higgsfield }).where(eq(entry.id, 4));
  vi.mocked(request).mockResolvedValueOnce(respond(200, {}, videoPage))
    .mockResolvedValueOnce(respond(302, { location: 'https://files.example/4.bin' }))
    .mockResolvedValueOnce(respond(429, { 'retry-after': '3600' }));
  const time = Date.now();
  await runContentPrefetchTurn({ now: () => new Date(time) });
  expect(vi.mocked(request).mock.calls.map(([url]) => url instanceof URL ? url.href : url)).toEqual([higgsfield, 'https://cdn.example/demo.bin', 'https://files.example/4.bin']);
  expect((await readOverview()).contentDomainCircuits).toMatchObject([
    { domain: 'files.example', state: 'open', openedUntil: new Date(time + 3_600_000).toISOString() },
  ]);
});

it('두 출발지가 하나의 복구 확인 호스트로 모이면 한 건만 보내고 성공 후 5초간 쉰다', async () => {
  const start = Date.now();
  await database.insert(circuit).values({ domain: 'target.org', state: 'open', openedUntil: new Date(start),
    consecutiveFailures: 3, openCount: 1 });
  await database.update(entry).set({ feedId: 'openai-news', url: 'https://link.example/3' }).where(eq(entry.id, 3));
  const seen: string[] = [];
  vi.mocked(request).mockImplementation(async (url) => {
    if (!(url instanceof URL) || url.hostname !== 'target.org') return respond(302, { location: 'https://TARGET.org/page' });
    const [current] = await database.select({ state: circuit.state }).from(circuit).where(eq(circuit.domain, 'target.org'));
    seen.push(current.state);
    return respond(200, {}, '<html><body><p>도착한 글</p></body></html>');
  });
  const runTurn = (offset: number) => runContentPrefetchTurn({ now: () => new Date(start + offset) });
  await runTurn(0);
  expect(seen).toEqual(['half_open']);
  const readContents = () => database.select({ status: entryContent.status, attempts: entryContent.attemptCount }).from(entryContent);
  expect(await readContents()).toContainEqual({ status: 'ready', attempts: 1 });
  expect(await readContents()).toContainEqual({ status: 'deferred', attempts: 0 });
  expect((await readOverview()).contentDomainCircuits).toEqual([]);
  await runTurn(4999);
  expect(seen).toEqual(['half_open']);
  await runTurn(5000);
  expect(seen).toEqual(['half_open', 'closed']);
});

// 4번의 재시도 경로를 검증할 때 나머지는 재시도보다 우선순위가 낮은 과거 미수집 글로 둔다.
async function prepareRetry() {
  await database.update(entry).set({ firstSeenAt: new Date(0) }).where(lt(entry.id, 4));
}

it.each(['redirect', 'binary'])('%s 목적지 차단 중에는 전송 없이 보류하고 재시도 예산을 보존한다', async (kind) => {
  await prepareRetry();
  const time = Date.now();
  const until = new Date(time + 60_000);
  const destination = 'https://cdn.example/demo.bin';
  await database.insert(circuit).values({ domain: 'cdn.example', state: 'open', openedUntil: until,
    consecutiveFailures: 3, openCount: 1 });
  await database.insert(entryContent).values({ entryId: 4, attemptCount: 2, status: 'deferred',
    nextRetryAt: new Date(time), errorReason: 'timeout' });
  if (kind === 'binary') await database.update(entry).set({ url: higgsfield }).where(eq(entry.id, 4));
  vi.mocked(request).mockResolvedValueOnce(kind === 'binary' ? respond(200, {}, videoPage) : respond(302, { location: destination }));
  await runContentPrefetchTurn({ now: () => new Date(time) });
  expect(request).toHaveBeenCalledTimes(1);
  expect(await database.select({ attempts: entryContent.attemptCount, status: entryContent.status,
    next: entryContent.nextRetryAt, reason: entryContent.errorReason }).from(entryContent)).toEqual([
      { attempts: 2, status: 'deferred', next: until, reason: 'timeout' },
    ]);
  expect((await readOverview()).contentDomainCircuits).toMatchObject([
    { domain: 'cdn.example', state: 'open', consecutiveFailures: 3, openedUntil: until.toISOString() },
  ]);
});

it.each(['defer', 'fail', 'success'])('보류 글의 자동 처리(%s) 도중 사용자가 먼저 읽은 본문을 보호한다', async (outcome) => {
  await prepareRetry();
  const now = new Date();
  await database.insert(entryContent).values({ entryId: 4, status: 'deferred', attemptCount: 2, nextRetryAt: now });
  await database.insert(circuit).values({ domain: 'cdn.example', state: 'open', openedUntil: new Date(now.getTime() + 90_000) });
  vi.mocked(request).mockImplementationOnce(async () => {
    const response = await server.inject('/api/entries/4/reader');
    expect(response.statusCode).toBe(200);
    if (outcome === 'defer') return respond(302, { location: 'https://cdn.example/post' });
    if (outcome === 'fail') return respond(503);
    return respond(200, {}, '<html><body><p>뒤늦은 원문</p></body></html>');
  });
  await runContentPrefetchTurn({ now: () => now });
  expect(request).toHaveBeenCalledTimes(1);
  expect(await database.select({ status: entryContent.status, next: entryContent.nextRetryAt, markdown: entryContent.markdown,
    attempts: entryContent.attemptCount }).from(entryContent)).toEqual([
      { status: 'ready', next: null, markdown: '직접 읽은 본문', attempts: 2 },
    ]);
});

it('자동 수집이 차단된 호스트에서도 직접 읽고 서킷은 바꾸지 않는다', async () => {
  await database.insert(circuit).values({ domain: 'example.org', state: 'open', consecutiveFailures: 1, openCount: 1,
    openedUntil: new Date(Date.now() + 900_000) });
  const before = (await readOverview()).contentDomainCircuits;
  expect((await server.inject('/api/entries/4/reader')).json()).toMatchObject({ markdown: '직접 읽은 본문' });
  expect((await readOverview()).contentDomainCircuits).toEqual(before);
});

it('차단이 만료된 출발지의 리다이렉트가 성공하면 목적지와 함께 복구된다', async () => {
  const now = new Date();
  await database.insert(circuit).values({ domain: 'example.org', state: 'open', openedUntil: now,
    consecutiveFailures: 3, openCount: 1 });
  vi.mocked(request).mockResolvedValueOnce(respond(302, { location: 'https://target.example/ok' }))
    .mockResolvedValueOnce(respond(200, {}, '<html><body><p>복구</p></body></html>'));
  await runContentPrefetchTurn({ now: () => now });
  expect((await readOverview()).contentDomainCircuits).toEqual([]);
  expect(await database.select({ domain: circuit.domain, next: circuit.nextAllowedAt }).from(circuit).orderBy(circuit.domain))
    .toEqual(['example.org', 'target.example'].map((domain) => ({ domain, next: new Date(now.getTime() + 5000) })));
});

it('429 응답에 큰 오류 페이지가 있어도 즉시 차단하고 Retry-After를 지킨다', async () => {
  const now = new Date();
  const blocked = respond(429, { 'content-length': '6000000', 'retry-after': '3600' });
  const destroy = vi.spyOn(blocked.body, 'destroy');
  vi.mocked(request).mockResolvedValueOnce(blocked);
  await runContentPrefetchTurn({ now: () => now });
  expect(destroy).toHaveBeenCalled();
  expect((await readOverview()).contentDomainCircuits).toMatchObject([{
    domain: 'example.org', state: 'open', openedUntil: new Date(now.getTime() + 3_600_000).toISOString(),
  }]);
});

it('복구 확인 중 같은 호스트의 HTML만 받고 바이너리에서 503이면 다음 단계로 재차단한다', async () => {
  let time = Date.now();
  await database.update(entry).set({ url: higgsfield }).where(eq(entry.id, 4));
  await database.insert(circuit).values({ domain: 'higgsfield.ai', state: 'open', openedUntil: new Date(time),
    consecutiveFailures: 1, openCount: 1 });
  const sent: number[] = [];
  vi.mocked(sleep).mockImplementationOnce(async (delay) => { time += delay ?? 0; });
  vi.mocked(request).mockImplementation(async () => {
    sent.push(time);
    return sent.length === 1 ? respond(200, {}, videoPage.replace('cdn.example', 'higgsfield.ai')) : respond(503);
  });
  await runContentPrefetchTurn({ now: () => new Date(time) });
  expect(sent[1] - sent[0]).toBe(5000);
  expect((await readOverview()).contentDomainCircuits).toMatchObject([{
    domain: 'higgsfield.ai', state: 'open', consecutiveFailures: 2, openedUntil: new Date(time + 3_600_000).toISOString(),
  }]);
});

it('수집 실패와 재시작 중단을 시도마다 한 번 기록하고 다음 성공 후에도 보존한다', async () => {
  const definition = findFeedDefinition('geeknews')!;
  await runFetchAttempt(definition, async () => { throw new Error('HTTP 503'); });
  await database.insert(fetchAttempt).values({ feedId: 'geeknews', status: 'running' });
  await markInterruptedAttemptsFailed();
  await markInterruptedAttemptsFailed();
  await runFetchAttempt(definition, async () => [{ title: '복구', url: 'https://example.org/ok', raw: {} }]);
  const rows = await database.select({ message: collectionError.message, attempt: collectionError.attemptId, read: collectionError.readAt })
    .from(collectionError).orderBy(collectionError.id);
  expect(rows).toEqual([
    { message: 'Error: HTTP 503', attempt: 2, read: null },
    { message: '수집기가 시도 도중에 종료됐습니다', attempt: 3, read: null },
  ]);
});

it('원문을 재시도해 성공해도 최초 오류와 실제 실패한 호스트를 보존한다', async () => {
  await prepareRetry();
  const now = Date.now();
  vi.mocked(request).mockResolvedValueOnce(respond(302, { location: 'https://other.example/post' }))
    .mockResolvedValueOnce(respond(503));
  await runContentPrefetchTurn({ now: () => new Date(now) });
  await runContentPrefetchTurn({ now: () => new Date(now + 360_000), fetchOriginalPage: async (url) => makeArticle(url) });
  expect((await server.inject('/api/entries/4')).json<EntryView>().contentStatus).toBe('ready');
  expect(await database.select({ feedId: collectionError.feedId, entryId: collectionError.entryId, domain: collectionError.domain })
    .from(collectionError)).toEqual([{ feedId: 'geeknews', entryId: 4, domain: 'other.example' }]);
});

it('본 오류만 읽음 처리하고 같은 Feed의 새 실패와 다른 Feed의 오류를 남긴다', async () => {
  const fail = async () => { throw new Error('수집 실패'); };
  const url = '/api/admin/feeds/geeknews';
  const read = (ids: number[]) => server.inject({ method: 'POST', url: url + '/errors/read', payload: { ids } });
  await runFetchAttempt(findFeedDefinition('geeknews')!, fail);
  const first = (await server.inject(url + '/attempts?limit=1')).json<AdminAttemptPage>();
  expect(first.attempts).toHaveLength(1);
  expect(first.attempts[0].unreadErrorId).toBe(1);
  expect(first.nextBefore).toBe(first.attempts[0].id);
  await runFetchAttempt(findFeedDefinition('geeknews')!, fail);
  await runFetchAttempt(findFeedDefinition('openai-news')!, fail);
  await runContentPrefetchTurn({ now: () => new Date(), fetchOriginalPage: async (address) => makeArticle(address, 503) });
  expect((await readOverview()).unreadErrors).toMatchObject([
    { feedId: 'geeknews', count: 1, entryId: 4 }, { feedId: 'openai-news', count: 1 }, { feedId: 'geeknews', count: 2, id: 2 },
  ]);
  expect((await read([])).statusCode).toBe(400);
  expect((await read([1, 3])).statusCode).toBe(204);
  const errors = async () => (await server.inject(url + '/errors')).json<AdminErrorPage>().errors;
  const rows = await errors();
  expect(rows.map((row) => row.id)).toEqual([4, 2, 1]);
  expect(rows[2].readAt).toBeTruthy();
  expect((await read([1])).statusCode).toBe(204);
  expect((await errors())[2].readAt).toBe(rows[2].readAt);
  expect((await readOverview()).unreadErrors.map((row) => row.id)).toEqual([4, 3, 2]);
  expect((await server.inject(url + '/attempts?status=failed')).json<AdminAttemptPage>().attempts.map((item) => item.unreadErrorId)).toEqual([2, null]);
  expect((await server.inject('/api/admin/feeds/missing/errors')).statusCode).toBe(404);
  expect((await server.inject({ method: 'POST', url: url + '/errors/read', headers: { 'sec-fetch-site': 'cross-site' }, payload: { ids: [2] } })).statusCode).toBe(403);
});

it('오류는 20건씩 조회하고 읽음 요청도 한 번에 최대 20건만 받는다', async () => {
  await database.insert(collectionError).values(Array.from({ length: 21 }, () => ({ feedId: 'geeknews', entryId: 4, message: '연결 실패' })));
  const url = '/api/admin/feeds/geeknews/errors';
  const first = (await server.inject(url)).json<AdminErrorPage>();
  expect(first.errors).toHaveLength(20);
  expect(first.nextBefore).toBe(2);
  const last = (await server.inject(url + '?before=' + first.nextBefore)).json<AdminErrorPage>();
  expect(last.errors.map((item) => item.id)).toEqual([1]);
  expect(last.nextBefore).toBeNull();
  const read = (ids: number[]) => server.inject({ method: 'POST', url: url + '/read', payload: { ids } });
  const ids = first.errors.map((issue) => issue.id);
  expect((await read([...ids, 1])).statusCode).toBe(400);
  expect((await read(ids)).statusCode).toBe(204);
  expect((await readOverview()).unreadErrors).toMatchObject([{ id: 1, count: 1 }]);
});

it('과거 미수집분을 처리하는 동안 Feed를 지우면 늦은 응답과 재시작 모두 삭제를 되돌리지 않는다', async () => {
  await database.update(entry).set({ firstSeenAt: new Date(0) });
  const url = '/api/admin/feeds/geeknews';
  const remove = (entryCount: number) => server.inject({ method: 'DELETE', url, payload: { id: 'geeknews', entryCount, bookmarkCount: 0 } });
  expect((await remove(3)).statusCode).toBe(409);
  const fetchOriginalPage = vi.fn(async (address: string) => {
    expect((await remove(4)).statusCode).toBe(204);
    return makeArticle(address);
  });
  await runContentPrefetchTurn({ now: () => new Date(), fetchOriginalPage });
  expect(fetchOriginalPage).toHaveBeenCalledTimes(1);
  const fetchEntries = vi.fn(async () => []);
  await runCollector(['--once', 'geeknews'], { fetchEntries });
  expect(fetchEntries).not.toHaveBeenCalled();
  expect((await readOverview()).feeds.map(({ id }) => id)).not.toContain('geeknews');
  expect(await database.$count(entryContent)).toBe(0);
  expect(await database.$count(entry)).toBe(0);
  expect((await remove(0)).statusCode).toBe(404);
  expect(await createDrizzleIngestStore().ingestFeedEntries('geeknews', [])).toBe('not-found');
});

it.each(['reader', 'translation'])('외부 요청(%s) 중 Feed를 지우면 늦은 저장을 건너뛰고 404를 반환한다', async (operation) => {
  async function removeFeed() {
    const response = await server.inject({ method: 'DELETE', url: '/api/admin/feeds/geeknews',
      payload: { id: 'geeknews', entryCount: 4, bookmarkCount: 0 } });
    expect(response.statusCode).toBe(204);
  }
  const app = await buildServer({
    logger: false,
    fetchOriginalPage: async (url) => { await removeFeed(); return makeArticle(url); },
    translateTexts: async () => { await removeFeed(); return ['번역']; },
  });
  try {
    const result = await app.inject({ method: operation === 'reader' ? 'GET' : 'POST', url: '/api/entries/4/' + operation });
    expect(result.statusCode).toBe(404);
    expect(await database.$count(entry)).toBe(0);
    expect(await database.$count(entryContent)).toBe(0);
  } finally {
    await app.close();
  }
});

it('차단된 호스트가 한 페이지를 채워도 남은 같은 호스트를 매번 다시 조회하지 않는다', async () => {
  const time = new Date();
  await database.update(entry).set({ firstSeenAt: new Date(0) });
  await database.insert(entry).values(Array.from({ length: 450 }, (_, index) => ({
    feedId: 'geeknews', title: '대기', dedupKey: 'blocked-' + index,
    firstSeenAt: new Date(1000), raw: {}, url: 'https://BUSY.org:8443/' + index,
  })));
  await database.insert(circuit).values({ domain: 'busy.org', state: 'open', openedUntil: new Date(time.getTime() + 60000) });
  const read = vi.fn(async (url: string) => makeArticle(url));
  const selects = vi.spyOn(database, 'select');
  try {
    await runContentPrefetchTurn({ now: () => time, fetchOriginalPage: read });
    expect(read.mock.calls.map(([url]) => url)).toEqual(['https://example.org/4']);
    // 최근 글과 재시도 각 1회, 과거 글 두 페이지와 각 페이지의 호스트 검사, 저장 직전 확인.
    expect(selects.mock.calls.length).toBeLessThanOrEqual(7);
  } finally {
    selects.mockRestore();
  }
});

it('추출 실패만 다시 예약하고 복구 후에도 오류 기록과 읽음 상태를 보존한다', async () => {
  const url = '/api/admin/feeds/geeknews/retry-extraction';
  const retry = () => server.inject({ method: 'POST', url });
  await database.insert(entryContent).values([
    { entryId: 4, status: 'failed', errorReason: 'empty', attemptCount: 3 },
    { entryId: 3, status: 'failed', errorReason: 'encoding', attemptCount: 1 },
    { entryId: 2, status: 'failed', errorReason: 'upstream-status', errorMessage: '원문이 404로 응답했습니다' },
    { entryId: 1, status: 'ready', markdown: '기존 원문' },
  ]);
  await database.insert(collectionError).values({ feedId: 'geeknews', entryId: 4, message: '본문 없음' });
  const count = async () => (await readOverview()).feeds.find((item) => item.id === 'geeknews')?.extractionFailureCount;
  expect(await count()).toBe(2);
  expect((await server.inject({ method: 'POST', url, headers: { 'sec-fetch-site': 'cross-site' } })).statusCode).toBe(403);
  await database.update(feed).set({ paused: true });
  expect((await retry()).statusCode).toBe(409);
  await database.update(feed).set({ paused: false, prefetchContent: false });
  expect((await retry()).statusCode).toBe(409);
  await database.update(feed).set({ prefetchContent: true });
  expect((await retry()).json()).toEqual({ queued: 2 });
  expect((await retry()).json()).toEqual({ queued: 0 });
  expect(await count()).toBe(0);
  const time = Date.now() + 1000;
  for (const offset of [0, 6000]) {
    await runContentPrefetchTurn({ now: () => new Date(time + offset), fetchOriginalPage: async (address) => makeArticle(address) });
  }
  expect(await database.select().from(entryContent).orderBy(entryContent.entryId)).toMatchObject([
    { status: 'ready', markdown: '기존 원문' }, { status: 'failed', errorReason: 'upstream-status' },
    { status: 'ready', attemptCount: 1, errorReason: null }, { status: 'ready', attemptCount: 1, errorReason: null },
  ]);
  expect(await database.select().from(collectionError)).toMatchObject([{ message: '본문 없음', readAt: null }]);
  expect((await database.select().from(entry)).every((row) => !row.readerFetchedAt && !row.openedAt)).toBe(true);
});

it('오류 발생 시점의 과거 글을 HTTP 상태별로 집계하고 이전 기록에도 글 제목과 URL을 제공한다', async () => {
  await database.update(entry).set({ firstSeenAt: new Date(0) }).where(lt(entry.id, 4));
  await database.insert(collectionError).values([404, 404, 451, 410, 404].map((code, index) => ({
    entryId: [1, 2, 3, 3, 4][index], feedId: 'geeknews', message: '원문이 ' + code + '로 응답했습니다',
  })));
  expect((await readOverview()).unreadErrors).toMatchObject([
    { count: 1, original: { past: false, unavailableStatus: 404 } },
    { count: 1, original: { past: true, unavailableStatus: 410 } },
    { count: 1, original: { past: true, unavailableStatus: 451 } },
    { count: 2, id: 2, original: { past: true, unavailableStatus: 404 } },
  ]);
  const page = (await server.inject('/api/admin/feeds/geeknews/errors')).json<AdminErrorPage>();
  expect(page.errors).toHaveLength(5);
  expect(page.errors.at(-1)?.original).toEqual({ title: '글', url: 'https://example.org/1', past: true, unavailableStatus: 404 });
});
