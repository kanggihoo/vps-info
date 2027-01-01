import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AdminAttemptPage, AdminErrorPage, AdminOverview } from '@trendboda/api-types';
import { runCollector } from '../../../src/collector/collector-runner.ts';
import { insertMissingFeeds, runDueFeeds } from '../../../src/collector/feed-scheduler.ts';
import { connectionPool, database } from '../../../src/db/database-client.ts';
import { collectorHeartbeat, collectionError, contentDomainCircuit, entry, entryContent, entryTranslation, feed, fetchAttempt, rankSnapshot, rankView } from '../../../src/db/schema.ts';
import { feedDefinitions } from '../../../src/feed-definitions.ts';
import { resetDatabase } from '../../../src/test-support/reset-database.ts';
import { buildServer } from '../../../src/server/build-server.ts';

let server: FastifyInstance;
const ONE_MINUTE_AGO = sql`now() - interval '1 minute'`;
const geeknews = feedDefinitions.find((definition) => definition.id === 'geeknews')!;
const openaiNews = feedDefinitions.find((definition) => definition.id === 'openai-news')!;
const patch = (feedId: string, payload: Record<string, unknown>) => server.inject({ method: 'PATCH', url: `/api/admin/feeds/${feedId}`, payload });
const requestFetch = (feedId = 'geeknews') => server.inject({ method: 'POST', url: `/api/admin/feeds/${feedId}/fetch` });
const collect = () => runDueFeeds([geeknews], async () => [{ title: '글', url: 'https://example.com/1', raw: {} }]);

beforeAll(async () => { server = await buildServer({ logger: false, readDeepLUsage: null, requestLlm: null, translateTexts: null }); });
beforeEach(async () => {
  await resetDatabase();
  await database.insert(feed).values([
    // 컬럼 기본값(DB의 now())을 쓰면 DB와 Node의 시계가 조금만 달라도 기한이 안 된 것으로 읽힌다.
    { id: 'geeknews', intervalMinutes: 60, nextRunAt: ONE_MINUTE_AGO }, { id: 'openai-news', intervalMinutes: 180 },
    { id: 'wanted-backend', intervalMinutes: 525600 }, { id: 'removed', intervalMinutes: 60 },
  ]);
});
afterAll(async () => { await server.close(); await connectionPool.end(); });

describe('관리 API와 collector', () => {
  it('일시정지한 Feed는 자동 수집하지 않지만 수동 요청은 한 번 실행한다', async () => {
    expect((await patch('geeknews', { paused: true })).statusCode).toBe(204);
    expect(await collect()).toEqual([]);
    const requests = await Promise.all([requestFetch(), requestFetch()]);
    expect(requests.map((response) => response.statusCode).sort((left, right) => left - right)).toEqual([202, 409]);
    expect(await collect()).toEqual(['geeknews']);
    expect(await collect()).toEqual([]);
    const [current] = await database.select({ paused: feed.paused, requested: feed.manualRequestedAt }).from(feed).where(eq(feed.id, 'geeknews'));
    expect(current).toEqual({ paused: true, requested: null });
    const pausedUntil = new Date(Date.now() + 3_600_000);
    await database.update(feed).set({ nextRunAt: pausedUntil }).where(eq(feed.id, 'geeknews'));
    expect((await patch('geeknews', { paused: false })).statusCode).toBe(204);
    const [resumed] = await database.select({ paused: feed.paused, nextRunAt: feed.nextRunAt }).from(feed).where(eq(feed.id, 'geeknews'));
    expect(resumed.paused).toBe(false);
    expect(resumed.nextRunAt.getTime()).toBeLessThanOrEqual(Date.now()); // 다시 켜면 다음 바퀴에 바로 수집한다
    await database.update(feed).set({ nextRunAt: ONE_MINUTE_AGO }).where(eq(feed.id, 'geeknews')); // DB와 Node의 시계 차이를 피한다
    expect(await collect()).toEqual(['geeknews']);
  });

  it('주기 변경은 기존 실패 백오프를 쓰고 실패 수를 초기화하지 않는다', async () => {
    await database.update(feed).set({ consecutiveFailures: 2 }).where(eq(feed.id, 'geeknews'));
    expect((await patch('geeknews', { intervalMinutes: 10 })).statusCode).toBe(204);
    const [current] = await database.select({ intervalMinutes: feed.intervalMinutes, failures: feed.consecutiveFailures, nextRunAt: feed.nextRunAt }).from(feed).where(eq(feed.id, 'geeknews'));
    expect(current).toMatchObject({ intervalMinutes: 10, failures: 2 });
    expect((current.nextRunAt.getTime() - Date.now()) / 60000).toBeCloseTo(10, 1);
  });

  it('실행 중 중복 요청을 거부하고 운영자가 바꾼 주기·일시정지를 완료가 덮어쓰지 않는다', async () => {
    await runDueFeeds([geeknews], async () => {
      expect((await requestFetch()).statusCode).toBe(409);
      expect((await patch('geeknews', { intervalMinutes: 120, paused: true })).statusCode).toBe(204);
      return [{ title: '글', url: 'https://example.com/1', raw: {} }];
    });
    const [current] = await database.select({ intervalMinutes: feed.intervalMinutes, paused: feed.paused, nextRunAt: feed.nextRunAt }).from(feed).where(eq(feed.id, 'geeknews'));
    expect(current).toMatchObject({ intervalMinutes: 120, paused: true });
    expect((current.nextRunAt.getTime() - Date.now()) / 60000).toBeCloseTo(120, 1);
  });

  it('한 바퀴의 대기 목록에 있더라도 실행 직전에 바뀐 일시정지 상태를 확인한다', async () => {
    const attempted = await runDueFeeds([geeknews, openaiNews], async () => {
      await patch('openai-news', { paused: true });
      return [{ title: '글', url: 'https://example.com/1', raw: {} }];
    });
    expect(attempted).toEqual(['geeknews']);
  });

  it('원티드는 조회와 수동 요청만 허용하고 잘못된 값·미등록 Feed를 거부한다', async () => {
    expect((await patch('wanted-backend', { intervalMinutes: 60 })).statusCode).toBe(409);
    expect((await patch('wanted-backend', { paused: true })).statusCode).toBe(409);
    expect((await requestFetch('wanted-backend')).statusCode).toBe(202);
    expect((await patch('geeknews', { intervalMinutes: 0 })).statusCode).toBe(400);
    expect((await patch('geeknews', {})).statusCode).toBe(400);
    expect((await requestFetch('removed')).statusCode).toBe(404);
  });

  it('응답 기록과 최근 성공·오류를 표시하며 raw는 보내지 않는다', async () => {
    await collect();
    await database.insert(collectorHeartbeat).values({ id: 'main', lastSeenAt: new Date() });
    await database.insert(fetchAttempt).values({ feedId: 'geeknews', status: 'failed', finishedAt: new Date(), errorMessage: 'HTTP 403' });
    const overview = (await server.inject('/api/admin/overview')).json<AdminOverview>();
    expect(overview.collector.status).toBe('alive');
    expect(overview.feeds.map((item) => item.id)).toEqual(['geeknews', 'openai-news', 'wanted-backend']);
    expect(overview.feeds[0].lastSuccessAt).not.toBeNull();
    expect(overview.feeds[0].latestAttempt?.errorMessage).toBe('HTTP 403');
    expect(JSON.stringify(overview)).not.toContain('raw');
  });

  it('이력은 50건 페이지로 나누고 필터·Feed 범위를 유지한다', async () => {
    await database.insert(fetchAttempt).values(Array.from({ length: 52 }, (_, index): typeof fetchAttempt.$inferInsert => ({ feedId: 'geeknews', status: index % 2 ? 'success' : 'failed' })));
    await database.insert(fetchAttempt).values({ feedId: 'openai-news', status: 'failed' });
    const first = (await server.inject('/api/admin/feeds/geeknews/attempts')).json<AdminAttemptPage>();
    expect(first.attempts).toHaveLength(50);
    const second = (await server.inject(`/api/admin/feeds/geeknews/attempts?before=${first.nextBefore}`)).json<AdminAttemptPage>();
    expect(second.attempts).toHaveLength(2);
    expect(second.nextBefore).toBeNull();
    const failures = (await server.inject('/api/admin/feeds/geeknews/attempts?status=failed')).json<AdminAttemptPage>();
    expect(failures.attempts).toHaveLength(26);
    expect(failures.attempts.every((attempt) => attempt.status === 'failed')).toBe(true);
    expect((await server.inject('/api/admin/feeds/geeknews/attempts?status=invalid')).statusCode).toBe(400);
  });

  it('외부 사이트에서 Basic Auth가 자동 전송되더라도 관리 쓰기를 거부한다', async () => {
    const response = await server.inject({ method: 'POST', url: '/api/admin/feeds/geeknews/fetch', headers: { origin: 'https://other.example', 'sec-fetch-site': 'cross-site' } });
    expect(response.statusCode).toBe(403);
    expect((await server.inject('/api/admin/deepl/usage')).statusCode).toBe(503);
  });

  it('Origin이나 sec-fetch-site 하나만 외부를 가리켜도 거부하고, 같은 서비스 화면의 쓰기는 받는다', async () => {
    const request = (headers: Record<string, string>) => server.inject({ method: 'POST', url: '/api/admin/feeds/geeknews/fetch', headers: { host: 'trendboda.example', ...headers } });
    expect((await request({ origin: 'https://other.example' })).statusCode).toBe(403);
    expect((await request({ 'sec-fetch-site': 'cross-site' })).statusCode).toBe(403);
    expect((await request({ origin: 'https://trendboda.example', 'sec-fetch-site': 'same-origin' })).statusCode).toBe(202);
  });

  it('DeepL 사용량은 조회 결과만 전달하고 외부 오류 상세는 노출하지 않는다', async () => {
    const usage = { characterCount: 120, characterLimit: 500000, apiKeyCharacterCount: null, apiKeyCharacterLimit: null,
      periodStart: null, periodEnd: null, checkedAt: new Date().toISOString() };
    const usageServer = await buildServer({ logger: false, readDeepLUsage: async () => usage });
    const failedServer = await buildServer({ logger: false, readDeepLUsage: async () => { throw new Error('secret-test-key'); } });
    try {
      expect((await usageServer.inject('/api/admin/deepl/usage')).json()).toEqual(usage);
      const failed = await failedServer.inject('/api/admin/deepl/usage');
      expect(failed.statusCode).toBe(502);
      expect(failed.body).not.toContain('secret-test-key');
    } finally { await usageServer.close(); await failedServer.close(); }
  });
});

it('본문 미리 수집만 바꾸면 목록 수집 일정과 실행 중인 스케줄 버전은 그대로다', async () => {
  const readSettings = () => database.select({ enabled: feed.prefetchContent, revision: feed.scheduleRevision, next: feed.nextRunAt })
    .from(feed).where(eq(feed.id, 'geeknews'));
  const [before] = await readSettings();
  for (const enabled of [true, false]) {
    expect((await patch('geeknews', { prefetchContent: enabled })).statusCode).toBe(204);
    expect(await readSettings()).toEqual([{ ...before, enabled }]);
  }
});

it.each(['wanted-backend', 'openrouter-models', 'dacon-competitions'])(
  '%s는 본문 미리 수집을 지원하지 않는다', async (id) => {
    await database.insert(feed).values({ id, intervalMinutes: 60 }).onConflictDoNothing();
    const response = await patch(id, { prefetchContent: true });
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ message: '본문 미리 수집을 지원하지 않는 Feed입니다.' });
    expect(await database.select({ enabled: feed.prefetchContent }).from(feed).where(eq(feed.id, id))).toEqual([{ enabled: false }]);
  },
);

it('관리 개요는 Feed별 본문 설정과 차단·복구 확인·실패 누적 도메인만 보여 준다', async () => {
  await insertMissingFeeds(feedDefinitions);
  await patch('geeknews', { prefetchContent: true });
  const updatedAt = new Date('2026-12-14T01:00:00Z');
  const openedUntil = new Date('2026-12-14T02:00:00Z');
  await database.insert(contentDomainCircuit).values([
    { domain: 'fine.org', nextAllowedAt: openedUntil, updatedAt },
    { domain: 'blocked.org', state: 'open', openedUntil, lastError: 'HTTP 429', consecutiveFailures: 3, updatedAt },
    { domain: 'check.org', state: 'half_open', updatedAt },
    { domain: 'slow.org', consecutiveFailures: 1, updatedAt },
  ]);
  const overview = (await server.inject('/api/admin/overview')).json<AdminOverview>();
  const byId = new Map(overview.feeds.map((item) => [item.id, item]));
  expect(byId.get('geeknews')).toMatchObject({ prefetchContent: true, prefetchContentSupported: true });
  expect(byId.get('openai-developer-blog')).toMatchObject({
    paused: false, scheduledExternally: false, intervalMinutes: 360, prefetchContent: true, prefetchContentSupported: true,
  });
  expect(byId.get('claude-dev-blog')).toMatchObject({ prefetchContent: true, prefetchContentSupported: true });
  expect(byId.get('claude-articles')).toMatchObject({ prefetchContent: true, prefetchContentSupported: true });
  expect(byId.get('producthunt-weekly')).toMatchObject({ prefetchContent: false, prefetchContentSupported: true });
  for (const id of ['wanted-backend', 'openrouter-models', 'dacon-competitions']) {
    expect(byId.get(id)).toMatchObject({ prefetchContent: false, prefetchContentSupported: false });
  }
  for (const id of ['jumpit-backend', 'saramin-backend']) {
    expect(byId.get(id)).toMatchObject({ prefetchContent: false, prefetchContentSupported: true });
  }
  expect(overview.contentDomainCircuits.map(({ domain }) => domain).sort()).toEqual(['blocked.org', 'check.org', 'slow.org']);
  expect(overview.contentDomainCircuits).toContainEqual({ domain: 'blocked.org', state: 'open', consecutiveFailures: 3,
    openedUntil: openedUntil.toISOString(), lastError: 'HTTP 429', updatedAt: updatedAt.toISOString() });
});

it.each([{ origin: 'https://other.example' }, { 'sec-fetch-site': 'cross-site' }])(
  '외부 요청 %o으로는 지원 Feed의 본문 미리 수집을 켤 수 없다', async (headers) => {
    const response = await server.inject({ method: 'PATCH', url: '/api/admin/feeds/geeknews',
      headers: { host: 'trendboda.example', ...headers }, payload: { prefetchContent: true } });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ message: '관리 요청은 같은 서비스 화면에서 보내야 합니다.' });
    expect(await database.select({ enabled: feed.prefetchContent }).from(feed).where(eq(feed.id, 'geeknews')))
      .toEqual([{ enabled: false }]);
  },
);

it('오류 읽음은 다른 서버 인스턴스와 공유하고 새로 발생한 실패를 읽음으로 바꾸지 않는다', async () => {
  const fail = async () => { throw new Error('RSS 실패'); };
  await runDueFeeds([geeknews], fail);
  const overview = async () => (await server.inject('/api/admin/overview')).json<AdminOverview>();
  const first = (await overview()).unreadErrors[0];
  expect(first).toMatchObject({ feedId: 'geeknews', count: 1, readAt: null });
  await requestFetch();
  await runDueFeeds([geeknews], fail);
  const other = await buildServer({ logger: false, readDeepLUsage: null, requestLlm: null, translateTexts: null });
  try {
    const response = await other.inject({ method: 'POST', url: '/api/admin/feeds/geeknews/errors/read', payload: { ids: [first.id] } });
    expect(response.statusCode).toBe(204);
  } finally {
    await other.close();
  }
  const rows = (await server.inject('/api/admin/feeds/geeknews/errors')).json<AdminErrorPage>().errors;
  expect(rows).toHaveLength(2);
  expect(rows[1].readAt).toBeTruthy();
  expect(rows[0].readAt).toBeNull();
  const current = await overview();
  expect(current.unreadErrors).toMatchObject([{ id: rows[0].id, count: 1 }]);
  expect(current.feeds[0].consecutiveFailures).toBe(2);
});

describe('Feed 완전 삭제', () => {
  const remove = (id: string, entryCount = 0, bookmarkCount = 0) => server.inject({
    method: 'DELETE', url: '/api/admin/feeds/' + id, payload: { id, entryCount, bookmarkCount },
  });

  it('건수를 확인하고 순위·Bookmark·원문·번역·오류를 함께 지우며 다른 Feed와 재시작을 보호한다', async () => {
    const ranked = feedDefinitions.find((item) => item.kind === 'ranked')!;
    const id = ranked.id;
    await insertMissingFeeds([ranked]);
    await database.insert(entry).values([id, 'geeknews'].map((feedId) => ({
      feedId, dedupKey: '1', url: 'https://example.com/1', title: '제목', raw: {}, bookmarkedAt: new Date(),
    })));
    await database.insert(entryContent).values({ entryId: 1, markdown: '본문' });
    await database.insert(entryTranslation).values({ entryId: 1, title: '번역' });
    await database.insert(fetchAttempt).values({ feedId: id, status: 'success' });
    await database.insert(rankSnapshot).values({ fetchAttemptId: 1, entryId: 1, rank: 1 });
    await database.insert(rankView).values({ feedId: id, viewedAttemptId: 1, viewedAt: new Date() });
    await database.insert(collectionError).values({ feedId: id, entryId: 1, message: '이전 오류' });
    const overview = async () => (await server.inject('/api/admin/overview')).json<AdminOverview>().feeds;
    expect((await overview()).find((row) => row.id === id)).toMatchObject({ entryCount: 1, storedCount: 1, bookmarkCount: 1 });
    expect((await remove(id, 1)).statusCode).toBe(409);
    expect((await remove(id, 1, 1)).statusCode).toBe(204);
    await insertMissingFeeds([ranked, geeknews]);
    expect(await runCollector(['--once', id], { fetchEntries: async () => [] })).toEqual({ status: 'skipped' });
    expect((await overview()).some((row) => row.id === id)).toBe(false);
    expect(await database.select({ id: entry.feedId }).from(entry)).toEqual([{ id: 'geeknews' }]);
    for (const table of [rankSnapshot, rankView, entryContent, entryTranslation, collectionError, fetchAttempt]) {
      expect(await database.$count(table)).toBe(0);
    }
    expect((await requestFetch(id)).statusCode).toBe(404);
    expect((await remove(id)).statusCode).toBe(404);
  });

  it('다른 출처·잘못된 확인·실행 중 삭제를 거부하며 끝난 뒤에는 삭제한다', async () => {
    const url = '/api/admin/feeds/geeknews';
    const payload = { id: 'geeknews', entryCount: 0, bookmarkCount: 0 };
    expect((await server.inject({ method: 'DELETE', url, headers: { origin: 'https://other.test' }, payload })).statusCode).toBe(403);
    expect((await server.inject({ method: 'DELETE', url, payload: { ...payload, id: 'openai-news' } })).statusCode).toBe(400);
    expect((await remove('undeclared')).statusCode).toBe(404);
    await database.insert(fetchAttempt).values({ feedId: 'geeknews', status: 'running' });
    expect((await remove('geeknews')).statusCode).toBe(409);
    await database.update(fetchAttempt).set({ status: 'success' });
    expect((await remove('geeknews')).statusCode).toBe(204);
    expect((await remove('wanted-backend')).statusCode).toBe(204);
  });
});

it('동시에 재수집을 요청해도 해당 Feed의 추출 실패만 한 번 예약한다', async () => {
  await patch('geeknews', { prefetchContent: true });
  const entries = await database.insert(entry).values(['geeknews', 'openai-news'].map((feedId) => ({
    feedId, dedupKey: 'one', title: '글', url: 'https://example.org/post', raw: {},
  }))).returning();
  await database.insert(entryContent).values(entries.map(({ id }) => ({ entryId: id, status: 'failed' as const, errorReason: 'empty' })));
  const request = () => server.inject({ method: 'POST', url: '/api/admin/feeds/geeknews/retry-extraction' });
  const responses = await Promise.all([request(), request()]);
  expect(responses.map((result) => result.statusCode)).toEqual([202, 202]);
  expect(responses.map((result) => result.json<{ queued: number }>().queued).sort((left, right) => left - right)).toEqual([0, 1]);
  const rows = await database.select().from(entryContent).orderBy(entryContent.entryId);
  expect(rows).toMatchObject([{ status: 'deferred', nextRetryAt: expect.any(Date) }, { status: 'failed' }]);
});
