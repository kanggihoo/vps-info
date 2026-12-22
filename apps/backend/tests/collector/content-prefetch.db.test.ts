/** 본문 미리 수집 턴과 DB에 남는 결과를 검증한다(ADR-0023). */
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { connectionPool, database } from '../../src/db/database-client.ts';
import { contentDomainCircuit as circuit, entry, entryContent, feed } from '../../src/db/schema.ts';
import { resetDatabase } from '../../src/test-support/reset-database.ts';
import type { OriginalPageFetcher } from '../../src/server/entry/original-page.ts';
import { runContentPrefetchTurn } from '../../src/collector/content-prefetch.ts';

const start = new Date('2026-12-14T01:00:00Z');
const now = () => start;
const makeArticle = (finalUrl: string, status = 200) => ({
  finalUrl, status, contentType: 'text/html',
  html: '<html><head><title>제목</title></head><body><article><p>저장할 본문입니다.</p></article></body></html>',
});
const makeDraft = (url: string, feedId = 'geeknews', firstSeenAt = start) => ({
  feedId, url, dedupKey: url, firstSeenAt, raw: {}, title: '목록 제목',
});

beforeEach(async () => {
  await resetDatabase();
  await database.insert(feed).values({ id: 'geeknews', intervalMinutes: 60, prefetchContent: true });
});
afterAll(() => connectionPool.end());

it('켜 둔 Feed에서 3일 경계의 글을 먼저 가져오고 과거 미수집분만 이어서 저장한다', async () => {
  await database.insert(feed).values([
    { id: 'openai-news', intervalMinutes: 60, paused: true, prefetchContent: true },
    { id: 'claude-changelog', intervalMinutes: 60, prefetchContent: false },
  ]);
  const boundary = new Date('2026-12-11T01:00:00Z');
  await database.insert(entry).values([
    makeDraft('https://a.org/ready'), makeDraft('https://b.org/failed'),
    makeDraft('https://c.org/old', 'geeknews', new Date(boundary.getTime() - 1)),
    makeDraft('https://d.org/paused', 'openai-news'), makeDraft('https://e.org/off', 'claude-changelog'),
    makeDraft('https://f.org/boundary', 'geeknews', boundary),
  ]);
  await database.insert(entryContent).values([{ entryId: 1, markdown: '기존' }, { entryId: 2, status: 'failed' }]);
  const fetchOriginalPage = vi.fn<OriginalPageFetcher>(async (url) => makeArticle(url));
  await runContentPrefetchTurn({ fetchOriginalPage, now });
  await runContentPrefetchTurn({ fetchOriginalPage, now });
  expect(fetchOriginalPage.mock.calls.map(([url]) => url)).toEqual(['https://f.org/boundary', 'https://c.org/old']);
  expect(await database.select({ status: entryContent.status, markdown: entryContent.markdown })
    .from(entryContent).where(eq(entryContent.entryId, 6))).toEqual([{ status: 'ready', markdown: '저장할 본문입니다.' }]);
});

it('404인 글은 이유와 설명을 남기고 다음 턴에 다시 가져오지 않는다', async () => {
  await database.insert(circuit).values({ domain: 'a.org', consecutiveFailures: 2 });
  await database.insert(entry).values(makeDraft('https://a.org/missing'));
  const fetchOriginalPage = vi.fn<OriginalPageFetcher>(async (url) => makeArticle(url, 404));
  await runContentPrefetchTurn({ fetchOriginalPage, now });
  await runContentPrefetchTurn({ fetchOriginalPage, now });
  expect(fetchOriginalPage).toHaveBeenCalledTimes(1);
  expect(await database.select({ failures: circuit.consecutiveFailures, state: circuit.state }).from(circuit))
    .toEqual([{ failures: 2, state: 'closed' }]);
  expect(await database.select({ status: entryContent.status, reason: entryContent.errorReason, message: entryContent.errorMessage })
    .from(entryContent)).toEqual([{ status: 'failed', reason: 'upstream-status', message: '원문이 404로 응답했습니다' }]);
});

it('기본 원문 요청은 내부망 주소를 전송 전에 거부한다', async () => {
  await database.insert(entry).values(makeDraft('http://127.0.0.1/private'));
  await runContentPrefetchTurn({ now });
  expect(await database.select({ reason: entryContent.errorReason, message: entryContent.errorMessage }).from(entryContent))
    .toEqual([{ reason: 'unreachable', message: '내부망 주소입니다: 127.0.0.1' }]);
});

it('Feed별 최신 글에서 서로 다른 세 도메인만 병렬로 시작하고 응답 완료 뒤 5초간 같은 호스트를 쉰다', async () => {
  const others = ['openai-news', 'claude-dev-blog', 'claude-changelog', 'higgsfield-blogs'];
  await database.insert(feed).values(others.map((id) => ({ id, intervalMinutes: 60, prefetchContent: true })));
  await database.insert(entry).values([
    makeDraft('https://old.org/old'), makeDraft('https://d.org/4', others[3]),
    makeDraft('https://c.org/3', others[2]), makeDraft('https://b.org/2', others[1]),
    makeDraft('https://A.org:8443/1', others[0]), makeDraft('https://a.org/latest'),
  ]);
  let time = start.getTime();
  const clock = () => new Date(time);
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const fetchOriginalPage = vi.fn<OriginalPageFetcher>(async (url) => {
    await pending;
    return makeArticle(url);
  });
  const turn = runContentPrefetchTurn({ fetchOriginalPage, now: clock });
  await vi.waitFor(() => expect(fetchOriginalPage).toHaveBeenCalledTimes(3));
  expect(fetchOriginalPage.mock.calls.map(([url]) => url).sort()).toEqual(['https://a.org/latest', 'https://b.org/2', 'https://c.org/3']);
  time += 8000;
  release();
  await turn;
  time += 4999;
  await runContentPrefetchTurn({ fetchOriginalPage, now: clock });
  expect(fetchOriginalPage.mock.calls.slice(3).map(([url]) => url).sort()).toEqual(['https://d.org/4', 'https://old.org/old']);
  time++;
  await runContentPrefetchTurn({ fetchOriginalPage, now: clock });
  expect(fetchOriginalPage.mock.calls.slice(5).map(([url]) => url)).toEqual(['https://A.org:8443/1']);
});

it('403·502·503이 연속되면 다음 15분 동안 요청하지 않는다', async () => {
  await database.insert(entry).values([1, 2, 3, 4].map((id) => makeDraft(`https://Example.org/${id}`)));
  const statuses = [403, 502, 503];
  const fetchOriginalPage = vi.fn<OriginalPageFetcher>(async (url) => makeArticle(url, statuses.shift()));
  for (let index = 0; index < 3; index++) await runContentPrefetchTurn({ fetchOriginalPage, now });
  await runContentPrefetchTurn({ fetchOriginalPage, now: () => new Date(start.getTime() + 899_999) });
  expect(fetchOriginalPage).toHaveBeenCalledTimes(3);
  expect(await database.select({ id: entryContent.entryId, status: entryContent.status }).from(entryContent).orderBy(entryContent.entryId))
    .toEqual([2, 3, 4].map((id) => ({ id, status: 'deferred' })));
  expect(await database.select({ domain: circuit.domain, state: circuit.state, failures: circuit.consecutiveFailures,
    until: circuit.openedUntil, last: circuit.lastError }).from(circuit))
    .toEqual([{ domain: 'example.org', state: 'open', failures: 3, until: new Date('2026-12-14T01:15:00Z'), last: '원문이 503로 응답했습니다' }]);
});

it('half_open에서 사이트 장애면 보류, 글 문제면 그 글만 실패, 성공하면 백오프를 초기화한다', async () => {
  await database.insert(circuit).values({ domain: 'example.org', state: 'open', consecutiveFailures: 3, openCount: 1, openedUntil: start });
  await database.insert(entry).values([makeDraft('https://example.org/1', 'geeknews', new Date(0)), makeDraft('https://example.org/2')]);
  const readCircuit = async () => (await database.select({ state: circuit.state, failures: circuit.consecutiveFailures,
    count: circuit.openCount, until: circuit.openedUntil, last: circuit.lastError }).from(circuit))[0];
  const probes: string[] = [];
  const statuses = [503, 404, 200];
  const fetchOriginalPage = vi.fn<OriginalPageFetcher>(async (url) => {
    probes.push((await readCircuit()).state);
    return makeArticle(url, statuses.shift());
  });
  const readContents = () => database.select({ id: entryContent.entryId, status: entryContent.status }).from(entryContent).orderBy(entryContent.entryId);
  await runContentPrefetchTurn({ fetchOriginalPage, now });
  expect(await readContents()).toEqual([{ id: 2, status: 'deferred' }]);
  const later = new Date('2026-12-14T02:00:00Z');
  expect(await readCircuit()).toMatchObject({ state: 'open', count: 2, until: later });
  await runContentPrefetchTurn({ fetchOriginalPage, now: () => later });
  expect(await readContents()).toEqual([{ id: 2, status: 'failed' }]);
  expect(await readCircuit()).toMatchObject({ state: 'half_open', count: 2, until: null });
  await runContentPrefetchTurn({ fetchOriginalPage, now: () => later });
  expect(await readContents()).toEqual([{ id: 1, status: 'ready' }, { id: 2, status: 'failed' }]);
  expect(await readCircuit()).toEqual({ state: 'closed', failures: 0, count: 0, until: null, last: null });
  expect(probes).toEqual(['half_open', 'half_open', 'half_open']);
  expect(fetchOriginalPage.mock.calls.map(([url]) => url)).toEqual(['https://example.org/2', 'https://example.org/2', 'https://example.org/1']);
});

it('주소가 잘못된 글 때문에 같은 Feed의 다음 글이 영구 대기하지 않는다', async () => {
  await database.insert(entry).values([makeDraft('https://example.org/valid'), makeDraft('broken link')]);
  await runContentPrefetchTurn({ now });
  const fetchOriginalPage = vi.fn<OriginalPageFetcher>(async (url) => makeArticle(url));
  await runContentPrefetchTurn({ now, fetchOriginalPage });
  expect(fetchOriginalPage.mock.calls.map(([url]) => url)).toEqual(['https://example.org/valid']);
  expect(await database.select({ status: entryContent.status, reason: entryContent.errorReason }).from(entryContent)
    .where(eq(entryContent.entryId, 2))).toEqual([{ status: 'failed', reason: 'unreachable' }]);
  expect(await database.select({ domain: circuit.domain }).from(circuit)).toEqual([{ domain: 'example.org' }]);
});

it('429 한 번이면 같은 호스트의 다른 글도 15분 동안 중단한다', async () => {
  await database.insert(entry).values([makeDraft('https://example.org/a'), makeDraft('https://example.org/b')]);
  const fetchOriginalPage = vi.fn<OriginalPageFetcher>(async (url) => makeArticle(url, 429));
  await runContentPrefetchTurn({ now, fetchOriginalPage });
  await runContentPrefetchTurn({ now: () => new Date(start.getTime() + 899_999), fetchOriginalPage });
  expect(fetchOriginalPage).toHaveBeenCalledTimes(1);
  expect(await database.select({ state: circuit.state, until: circuit.openedUntil, failures: circuit.consecutiveFailures })
    .from(circuit)).toEqual([{ state: 'open', until: new Date('2026-12-14T01:15:00Z'), failures: 1 }]);
});

it('보류 시각 전에는 건너뛰고 도래하면 예약을 지우고 본문을 저장한다', async () => {
  await database.insert(entry).values(makeDraft('https://example.org/pending'));
  await database.insert(entryContent).values({ entryId: 1, status: 'deferred', errorReason: 'timeout',
    errorMessage: '시간 초과', attemptCount: 1, nextRetryAt: new Date(start.getTime() + 1) });
  const fetchOriginalPage = vi.fn<OriginalPageFetcher>(async (url) => makeArticle(url));
  await runContentPrefetchTurn({ now, fetchOriginalPage });
  expect(fetchOriginalPage).not.toHaveBeenCalled();
  await runContentPrefetchTurn({ now: () => new Date(start.getTime() + 1), fetchOriginalPage });
  expect(fetchOriginalPage).toHaveBeenCalledTimes(1);
  expect(await database.select({ status: entryContent.status, attempts: entryContent.attemptCount,
    next: entryContent.nextRetryAt, reason: entryContent.errorReason, message: entryContent.errorMessage,
    markdown: entryContent.markdown }).from(entryContent)).toEqual([{
      status: 'ready', attempts: 2, next: null, reason: null, message: null, markdown: '저장할 본문입니다.',
    }]);
});

it('글 하나에 첫 실패 5분, 두 번째 실패 15분을 기다리고 세 번 시도한 뒤 자동 수집을 끝낸다', async () => {
  await database.insert(entry).values(makeDraft('https://example.org/transient'));
  const fetchOriginalPage = vi.fn<OriginalPageFetcher>(async (url) => makeArticle(url, 503));
  const runTurn = (offset: number) => runContentPrefetchTurn({ now: () => new Date(start.getTime() + offset), fetchOriginalPage });
  const readContent = async () => (await database.select({ status: entryContent.status, attempts: entryContent.attemptCount,
    next: entryContent.nextRetryAt, reason: entryContent.errorReason }).from(entryContent))[0];
  await runTurn(0);
  await runTurn(299_999);
  expect(fetchOriginalPage).toHaveBeenCalledTimes(1);
  expect(await readContent()).toEqual({ status: 'deferred', attempts: 1, next: new Date('2026-12-14T01:05:00Z'), reason: 'upstream-status' });
  await runTurn(300_000);
  await runTurn(1_199_999);
  expect(fetchOriginalPage).toHaveBeenCalledTimes(2);
  expect(await readContent()).toEqual({ status: 'deferred', attempts: 2, next: new Date('2026-12-14T01:20:00Z'), reason: 'upstream-status' });
  await runTurn(1_200_000);
  await runTurn(86_400_000);
  expect(fetchOriginalPage).toHaveBeenCalledTimes(3);
  expect(await readContent()).toEqual({ status: 'failed', attempts: 3, next: null, reason: 'upstream-status' });
});

it('과거 글의 보류 시각까지 기다렸다가 재시도하고 보존 중인 원문은 그대로 둔다', async () => {
  const expired = new Date('2026-12-11T00:59:59Z');
  await database.insert(entry).values([makeDraft('https://a.org/a', 'geeknews', expired), makeDraft('https://a.org/b', 'geeknews', expired)]);
  await database.insert(entryContent).values([
    { entryId: 1, status: 'deferred', attemptCount: 1, nextRetryAt: new Date('2026-12-14T02:00:00Z'), errorReason: 'timeout' },
    { entryId: 2, status: 'ready', markdown: '수동 저장본' },
  ]);
  const fetchOriginalPage = vi.fn<OriginalPageFetcher>(async (url) => makeArticle(url));
  await runContentPrefetchTurn({ now, fetchOriginalPage });
  expect(fetchOriginalPage).not.toHaveBeenCalled();
  await runContentPrefetchTurn({ now: () => new Date('2026-12-14T02:00:00Z'), fetchOriginalPage });
  expect(fetchOriginalPage.mock.calls.map(([url]) => url)).toEqual(['https://a.org/a']);
  expect(await database.select({ status: entryContent.status, markdown: entryContent.markdown, next: entryContent.nextRetryAt,
    reason: entryContent.errorReason }).from(entryContent).orderBy(entryContent.entryId)).toEqual([
      { status: 'ready', markdown: '저장할 본문입니다.', next: null, reason: null },
      { status: 'ready', markdown: '수동 저장본', next: null, reason: null },
    ]);
});

it('최신 글의 호스트가 차단되면 같은 Feed에서 요청 가능한 최신 글 한 건을 처리한다', async () => {
  await database.insert(entry).values([
    makeDraft('https://older.example/1'), makeDraft('https://another.example/2'), makeDraft('https://busy.example/3'),
  ]);
  await database.insert(circuit).values({ domain: 'busy.example', state: 'open', openCount: 1,
    consecutiveFailures: 1, openedUntil: new Date(start.getTime() + 900_000) });
  const fetchOriginalPage = vi.fn<OriginalPageFetcher>(async (url) => makeArticle(url));
  await runContentPrefetchTurn({ now, fetchOriginalPage });
  expect(fetchOriginalPage.mock.calls.map(([url]) => url)).toEqual(['https://another.example/2']);
});

it('신규, 재시도, 과거 글 순으로 진행하고 중단 후에도 이미 저장한 글은 건너뛴다', async () => {
  const past = new Date(0);
  await database.insert(entry).values([
    makeDraft('https://old.org/1', 'geeknews', past), makeDraft('https://retry.org/2', 'geeknews', past),
    makeDraft('https://new.org/3'), makeDraft('https://other.org/4', 'geeknews', past),
  ]);
  await database.insert(entryContent).values({ entryId: 2, status: 'deferred', attemptCount: 1, nextRetryAt: start });
  const fetchOriginalPage = vi.fn<OriginalPageFetcher>(async (url) => makeArticle(url));
  const turn = () => runContentPrefetchTurn({ now, fetchOriginalPage });
  await turn();
  await turn();
  await database.update(feed).set({ prefetchContent: false });
  await turn();
  await database.update(feed).set({ prefetchContent: true, paused: true });
  await turn();
  expect(fetchOriginalPage.mock.calls.map(([url]) => url)).toEqual(['https://new.org/3', 'https://retry.org/2']);
  await database.update(feed).set({ paused: false });
  await turn();
  await turn();
  await turn();
  expect(fetchOriginalPage.mock.calls.slice(2).map(([url]) => url)).toEqual(['https://other.org/4', 'https://old.org/1']);
});

it('차단된 과거 후보가 100건을 넘어도 다음 페이지를 찾고 과거 글은 한 턴에 한 건만 보낸다', async () => {
  await database.insert(feed).values({ id: 'openai-news', intervalMinutes: 60, prefetchContent: true });
  await database.insert(entry).values([
    makeDraft('https://second.org/1', 'openai-news', new Date(0)),
    makeDraft('https://first.org/2', 'geeknews', new Date(0)),
    ...Array.from({ length: 101 }, (_, index) => makeDraft(`https://busy.org/${index}`, 'geeknews', new Date(0))),
  ]);
  await database.insert(circuit).values({ domain: 'busy.org', state: 'open', openedUntil: new Date(start.getTime() + 60000) });
  const fetchOriginalPage = vi.fn<OriginalPageFetcher>(async (url) => makeArticle(url));
  await runContentPrefetchTurn({ now, fetchOriginalPage });
  expect(fetchOriginalPage.mock.calls.map(([url]) => url)).toEqual(['https://first.org/2']);
});
