/** 실제 Drizzle 마이그레이션으로 수집, 선점, 전송, 복구, 관리자 API의 경계를 함께 확인한다. */
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import type { NotificationPage } from '@trendboda/api-types';
import { connectionPool, database } from '../db/database-client.ts';
import { entry, notificationOutbox as outbox, feed, collectorHeartbeat } from '../db/schema.ts';
import { resetDatabase } from '../test-support/reset-database.ts';
import { findFeedDefinition, supportsContentPrefetch } from '../feed-definitions.ts';
import { runFetchAttempt } from '../shared/fetch-attempt.ts';
import { codexResetHandler } from '../collector/handlers/codex-reset-handler.ts';
import { startCollectorHeartbeat } from '../collector/collector-heartbeat.ts';
import type { HttpClient } from '../collector/http-client.ts';
import { buildServer } from '../server/build-server.ts';
import { createDrizzleIngestStore } from '../server/ingest/ingest-store.ts';
import { parseResetTime } from './codex-reset.ts';
import { deliverNext, nextDeliveryTime, observeQueue } from './delivery.ts';
import { notificationEvents } from './outbox.ts';
import { sendToNtfy, type DeliveryResult } from './ntfy.ts';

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

const server = await buildServer({ logger: false });
const definition = findFeedDefinition('codex-reset')!;
const base = '/api/admin/notifications';
const list = async (filter = '') => (await server.inject(base + filter)).json<NotificationPage>();
const attempts = async (id: number) => (await server.inject(base + '/' + id + '/attempts')).json();
const post = (path: string) => server.inject({ method: 'POST', url: base + path });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
const accepted = async (): Promise<DeliveryResult> => ({ statusCode: 200, error: null, retryable: false });
const unavailable = async (): Promise<DeliveryResult> => ({ statusCode: 503, error: 'HTTP 503', retryable: true });
const now = () => new Date();
const future = (hours: number) => new Date(Date.now() + hours * 3600_000);
const timing = (hours: number) => future(hours).toUTCString().slice(5, 22).replace(/ (\d\d:\d\d)$/, ', $1 UTC');
const event = (id: string, state: string, extra: Record<string, unknown> = {}) => ({
  id, state, kind: 'regular', sourceUrl: 'https://x.com/thsottiaux/status/' + id,
  sourceText: 'Next reset', announcedAt: new Date().toISOString(), ...extra,
});
const drafts = (events: unknown[], status?: unknown) => codexResetHandler.fetchEntries({}, { httpClient: (async (url: string) => {
  if (url === 'https://codexresets.net/api/v1/status') return { status };
  expect(url).toBe('https://codexresets.net/api/v1/events');
  return { events };
}) as unknown as HttpClient });
const collect = (...events: unknown[]) => runFetchAttempt(definition, () => drafts(events));

beforeEach(async () => {
  await resetDatabase();
  await database.insert(feed).values({ id: definition.id, intervalMinutes: 5 });
  await database.insert(collectorHeartbeat).values({ id: 'main', lastSeenAt: now() });
  expect(await collect(event('1', 'completed'))).toEqual({ status: 'success', inserted: 1 });
});
afterAll(async () => {
  await server.close();
  await connectionPool.end();
});

it('최초 목록, 불확실한 신호, 진행 중, 오래된 이벤트는 발송하지 않고 신규 공지는 commit 후 한 번 깨운다', async () => {
  expect(supportsContentPrefetch(definition)).toBe(false);
  expect((await list()).items).toEqual([]);
  const wake = vi.fn();
  notificationEvents.on('ready', wake);
  try {
    const rows = [event('2', 'rollout'), event('3', 'signal'), event('4', 'completed', { announcedAt: future(-48).toISOString() })];
    expect(await collect(...rows)).toEqual({ status: 'success', inserted: 3 });
    expect(wake).not.toHaveBeenCalled();
    const newRows = [event('5', 'available', { kind: 'banked' }), event('6', 'announced', { timingText: 'tomorrow' })];
    expect(await collect(...rows, ...newRows)).toEqual({ status: 'success', inserted: 2 });
    expect(await collect(...rows, ...newRows)).toEqual({ status: 'success', inserted: 0 });
    expect(wake).toHaveBeenCalledTimes(1);
    const page = await list();
    expect(page.counts.pending).toBe(2);
    expect(page.items.map((row) => row.title).sort()).toEqual(['Codex 한도 초기화 예고', 'Codex 초기화권 지급 공지'].sort());
    expect(JSON.stringify(page)).not.toContain('sourceText');
    expect(await createDrizzleIngestStore().ingestFeedEntries(definition.id, [])).toBe('not-found');
  } finally { notificationEvents.off('ready', wake); }
});

it('잘못된 링크나 정책 실패 시 Entry와 알림이 함께 롤백된다', async () => {
  expect(await collect(event('2', 'completed', { sourceUrl: 'https://example.org/' }))).toEqual({ status: 'failed' });
  const broken = { ...definition, notification: { topic: 'vps-codex-reset', plan: () => { throw new Error('정책 오류'); } } };
  expect(await runFetchAttempt(broken, () => drafts([event('3', 'completed')]))).toEqual({ status: 'failed' });
  expect(await database.select({ id: entry.id }).from(entry)).toHaveLength(1);
  expect(await nextDeliveryTime()).toBeUndefined();
  expect(parseResetTime('31 Feb 2026, 12:00 UTC')).toBeUndefined();
  expect(parseResetTime('3 Dec 2026, 08:00 UTC')?.toISOString()).toBe('2026-12-03T08:00:00.000Z');
});

it('즉시 접수, 한 시간 전 예약, 같은 ID의 시각 변경과 연결된 완료의 취소를 순서대로 처리한다', async () => {
  const firstTime = timing(6);
  const first = event('2', 'announced', { timingText: firstTime });
  const send = vi.fn<typeof fetch>(async () => new Response('{}'));
  const deliver = () => deliverNext((job) => sendToNtfy(job, 'test', send));
  await collect(first);
  expect((await list()).counts.pending).toBe(2);
  expect(await deliver()).toBe(true);
  expect(await deliver()).toBe(true);
  expect(await deliver()).toBe(false);
  const payload = (index: number) => JSON.parse(send.mock.calls[index][1]?.body as string);
  expect(payload(0)).toMatchObject({ topic: 'vps-codex-reset', click: first.sourceUrl });
  expect(payload(0).delay).toBeUndefined();
  expect(payload(1).delay).toBe(String(parseResetTime(firstTime)!.getTime() / 1000 - 3600));
  expect(payload(1).sequence_id).not.toBe(payload(0).sequence_id);
  const revised = { ...first, timingText: timing(7) };
  expect(await collect(revised)).toEqual({ status: 'success', inserted: 0 });
  expect(await deliver()).toBe(true);
  expect(payload(2).sequence_id).toBe(payload(1).sequence_id);
  expect(payload(2).delay).not.toBe(payload(1).delay);
  expect(await deliver()).toBe(false);
  await collect(revised, event('3', 'completed', { relatedPostIds: ['2'] }));
  await deliver();
  await deliver();
  expect(send.mock.calls[3][1]?.method).toBe('DELETE');
  expect((send.mock.calls[3][0] as URL).href).toBe('http://ntfy/vps-codex-reset/' + payload(1).sequence_id);
  expect((await list()).counts).toMatchObject({ accepted: 2, cancelled: 1 });
  expect(await attempts(2)).toHaveLength(3);
  expect(await observeQueue()).toBe(false);
});

it('예약 마감 직전이나 이미 지난 예고를 건너뛰고 무관한 완료로 다른 예약을 취소하지 않는다', async () => {
  await collect(event('2', 'announced', { timingText: timing(0.5) }), event('3', 'announced', { timingText: timing(-1) }),
    event('4', 'announced', { timingText: timing(8) }));
  expect((await list()).counts.pending).toBe(3);
  await collect(event('5', 'completed'));
  expect((await list()).items.filter((item) => item.action === 'schedule')).toHaveLength(1);
  await collect(event('4', 'completed'));
  expect((await list()).items.some((item) => item.action === 'cancel')).toBe(true);
});

it('선점한 건은 동시에 발송하지 않는다. 선점 만료 후 새 시도가 완료되면 늦은 응답이 덮어쓰지 않는다', async () => {
  await collect(event('2', 'completed'));
  const started = deferred<void>();
  const release = deferred<DeliveryResult>();
  const processing = deliverNext(() => { started.resolve(); return release.promise; });
  await started.promise;
  expect(await deliverNext(accepted)).toBe(false);
  expect(await observeQueue()).toBe(true);
  expect(await deliverNext(accepted, () => future(1))).toBe(true);
  release.resolve(await unavailable());
  await processing;
  expect((await list()).items[0]).toMatchObject({ status: 'accepted', attemptCount: 2 });
  expect(await attempts(1)).toMatchObject([{ statusCode: 200 }, { error: '발송 중단 · 접수 여부 미확인' }]);
});

it('재시도 5회 후 중단하고, 수동 재발송 후에도 실패 확인 전까지 쌓인 이력을 보존한다', async () => {
  await collect(event('2', 'completed'));
  let at = now();
  for (const seconds of [30, 60, 120, 240, 480]) {
    expect(await deliverNext(unavailable, () => at)).toBe(true);
    expect(await deliverNext(accepted, () => at)).toBe(false);
    at = new Date(at.getTime() + seconds * 1000);
    expect(await nextDeliveryTime()).toEqual(at);
  }
  await deliverNext(unavailable, () => at);
  expect((await list('?status=failed')).items[0]).toMatchObject({ status: 'failed', attemptCount: 6, lastError: 'HTTP 503' });
  expect(await nextDeliveryTime()).toBeUndefined();
  expect((await server.inject({ method: 'POST', url: base + '/1/retry', headers: { origin: 'https://foreign.invalid' } })).statusCode).toBe(403);
  expect((await post('/1/acknowledge')).statusCode).toBe(204);
  expect((await list()).items[0].acknowledgedAt).toBeTruthy();
  expect((await post('/1/retry')).statusCode).toBe(204);
  expect((await post('/1/retry')).statusCode).toBe(409);
  await deliverNext(accepted);
  expect((await list()).items[0]).toMatchObject({ status: 'accepted', attemptCount: 1 });
  expect(await attempts(1)).toHaveLength(7);
  expect((await post('/1/acknowledge')).statusCode).toBe(409);
});

it('권한 오류, 기한 만료와 Retry-After를 구분하고 시간 경과 뒤 수동 재발송을 차단한다', async () => {
  await collect(event('2', 'completed'), event('3', 'completed'), event('4', 'completed'));
  await deliverNext(async () => ({ statusCode: 403, error: 'HTTP 403', retryable: false }));
  await deliverNext(async () => ({ ...await unavailable(), retryAfter: future(26).getTime() }));
  await deliverNext(accepted, () => future(25));
  expect((await list()).counts).toMatchObject({ failed: 1, expired: 2 });
  await database.update(outbox).set({ expiresAt: future(-1) }).where(eq(outbox.id, 1));
  expect((await post('/1/retry')).statusCode).toBe(409);
  expect((await server.inject(base + '?status=invalid')).statusCode).toBe(400);
});

it.each([
  ['schedule', 10_001, 204],
  ['schedule', 10_000, 409],
  ['schedule', 5_000, 409],
  ['publish', 5_000, 204],
  ['cancel', 5_000, 204],
] as const)('%s 알림 만료까지 %i ms 남으면 재발송 요청에 HTTP %i를 반환한다', async (action, remaining, expected) => {
  await collect(event('2', 'completed'));
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    const expiresAt = new Date(Date.now() + remaining);
    await database.update(outbox).set({ action, status: 'failed', attemptCount: 1, expiresAt,
      scheduledAt: action === 'publish' ? null : expiresAt }).where(eq(outbox.id, 1));
    expect((await post('/1/retry')).statusCode).toBe(expected);
    const [item] = (await list()).items;
    expect(item.status).toBe(expected === 204 ? 'pending' : 'failed');
    expect(item.attemptCount).toBe(expected === 204 ? 0 : 1);
    expect(item.expiresAt).toBe(expiresAt.toISOString());
    expect(Date.parse(item.requestDeadline)).toBe(expiresAt.getTime() - (action === 'schedule' ? 10_000 : 0));
  } finally { vi.useRealTimers(); }
});

it('페이지 경계를 유지하고 다른 프로세스의 요청은 기존 heartbeat에 함께 전달한다', async () => {
  const wake = vi.fn();
  notificationEvents.on('ready', wake);
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const stop = await startCollectorHeartbeat();
  try {
    await collect(...Array.from({ length: 21 }, (_, index) => event(String(index + 10), 'completed')));
    const first = await list();
    expect(first.items).toHaveLength(20);
    expect((await list('?before=' + first.nextBefore)).items).toHaveLength(1);
    wake.mockClear();
    await vi.advanceTimersByTimeAsync(30_000);
    await vi.waitFor(() => expect(wake).toHaveBeenCalledTimes(1));
  } finally {
    await stop();
    notificationEvents.off('ready', wake);
    vi.useRealTimers();
  }
});

it('최초 적재에서 현재 상태와 일치하는 미래 예약만 생성하고 후속 완료와 대조해 취소한다', async () => {
  await resetDatabase();
  await database.insert(feed).values({ id: definition.id, intervalMinutes: 5 });
  const first = event('11', 'announced', { timingText: timing(7), announcedAt: future(-1).toISOString() });
  const draft = () => drafts([first, event('12', 'available', { kind: 'banked' })], { pendingAnnouncement: first });
  await runFetchAttempt(definition, draft);
  await runFetchAttempt(definition, draft);
  expect((await list()).items).toMatchObject([{ action: 'schedule', status: 'pending' }]);
  await deliverNext(accepted);
  const done = event('13', 'completed');
  await runFetchAttempt(definition, () => drafts([done, first], { pendingAnnouncement: null, lastConfirmedReset: done }));
  expect((await list()).items).toMatchObject([{ action: 'publish' }, { action: 'cancel' }]);
});

it('지연된 예고는 변경된 안내로 교체하고 완료된 뒤에는 재시도하지 않는다', async () => {
  const first = event('21', 'announced', { timingText: timing(6) });
  await collect(first);
  await deliverNext(unavailable);
  const original = (await list()).items.find((item) => item.action === 'publish')!;
  await collect({ ...first, timingText: timing(9) });
  const updated = (await list()).items.find((item) => item.action === 'publish')!;
  expect(updated.message).not.toBe(original.message);
  expect(updated.attemptCount).toBe(1);
  await collect(event('22', 'completed', { relatedPostIds: ['21'] }));
  expect((await list()).items.find((item) => item.id === original.id)?.status).toBe('cancelled');
});

it('먼 미래 예약은 등록 가능 시점까지 미루고, 완료 공지와 모호하게 겹치면 취소하지 않는다', async () => {
  await collect(event('31', 'announced', { timingText: timing(96) }));
  await deliverNext(accepted);
  expect((await nextDeliveryTime())!.getTime()).toBeGreaterThan(future(23).getTime());
  expect(await deliverNext(accepted)).toBe(false);
});
