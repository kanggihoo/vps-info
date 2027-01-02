/** 로컬 본문 적재를 실제 마이그레이션과 HTTP 경로로 검증한다. */
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { connectionPool, database } from '../../db/database-client.ts';
import { entry, entryContent, feed } from '../../db/schema.ts';
import { buildServer } from '../build-server.ts';

vi.mock('../../db/database-client.ts', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  const { migrate } = await import('drizzle-orm/pglite/migrator');
  const { MIGRATIONS_DIRECTORY } = await import('../../db/migrations-directory.ts');
  const client = new PGlite();
  const database = drizzle(client);
  await migrate(database, { migrationsFolder: MIGRATIONS_DIRECTORY });
  return { database, connectionPool: { end: () => client.close() } };
});

const token = 'tbi_test_token_aaaaaaaaaaaaaaaa';
const server = await buildServer({ logger: false, ingestToken: token });
const content = { entryId: 1, feedId: 'geeknews', url: 'https://news.hada.io/topic?id=1', markdown: '정상 본문' };
const submit = (patch: Record<string, unknown>, authorization = 'Bearer ' + token) => server.inject({
  method: 'POST', url: '/api/ingest', headers: { authorization },
  payload: { schemaVersion: 1, idempotencyKey: 'entry:1', kind: 'entry.content',
    source: { workerId: 'mac', generatedAt: new Date().toISOString() }, payload: { ...content, ...patch } },
});

beforeAll(async () => {
  await database.insert(feed).values({ id: content.feedId, intervalMinutes: 60, prefetchContent: false });
  await database.insert(entry).values([1, 2, 3].map((id) => ({
    feedId: content.feedId, dedupKey: String(id), title: '글', url: 'https://news.hada.io/topic?id=' + id, raw: {},
  })));
});
afterAll(async () => {
  await server.close();
  await connectionPool.end();
});

it('미리 수집이 꺼진 Feed도 수동으로 채우며 재전송은 저장본과 읽음 상태를 바꾸지 않는다', async () => {
  expect((await submit({}, 'invalid')).statusCode).toBe(401);
  const result = await submit({ title: '제목', siteName: 'GeekNews', byline: '작성자' });
  expect(result.statusCode).toBe(201);
  expect(result.json()).toMatchObject({ status: 'accepted', kind: 'entry.content' });
  const duplicate = await submit({ markdown: '바뀐 글' });
  expect(duplicate.statusCode).toBe(200);
  expect(duplicate.json().status).toBe('duplicate');
  expect((await server.inject('/api/entries/1/stored-body')).json()).toMatchObject({ markdown: content.markdown });
  expect(await database.select({ opened: entry.openedAt, read: entry.readerFetchedAt, cursor: feed.readCursorEntryId })
    .from(entry).innerJoin(feed, eq(feed.id, entry.feedId)).where(eq(entry.id, 1)))
    .toEqual([{ opened: null, read: null, cursor: null }]);
});

it('잘못된 Entry, Feed, URL과 차단 페이지를 거절한다', async () => {
  for (const patch of [{ entryId: 0 }, { feedId: '' }, { url: 'file:///tmp' }, { markdown: '  ' },
    { markdown: 'oops\0' }, { title: 'Just a moment...' }, { markdown: 'Enable JavaScript and cookies to continue' },
    { siteName: 42 }]) {
    expect((await submit(patch)).statusCode).toBe(400);
  }
  for (const patch of [{ entryId: 9 }, { feedId: 'openrouter-models' }, { feedId: 'hn-best' }, { url: 'https://example.org/' }]) {
    expect((await submit(patch)).statusCode).toBe(409);
  }
});

it('overwrite가 true일 때만 이미 ready인 본문을 덮어쓰고 읽음 상태는 보존한다', async () => {
  await database.update(entry).set({ openedAt: new Date('2026-01-01T00:00:00Z') }).where(eq(entry.id, 1));
  expect((await submit({ markdown: '새 본문', overwrite: 'yes' })).statusCode).toBe(400);
  expect((await submit({ markdown: '새 본문', overwrite: false })).json()).toMatchObject({ status: 'duplicate' });
  expect((await server.inject('/api/entries/1/stored-body')).json()).toMatchObject({ markdown: content.markdown });
  const updated = await submit({ markdown: '교체된 본문', overwrite: true });
  expect(updated.statusCode).toBe(201);
  expect(updated.json()).toMatchObject({ status: 'accepted', kind: 'entry.content' });
  expect((await server.inject('/api/entries/1/stored-body')).json()).toMatchObject({ markdown: '교체된 본문' });
  expect(await database.select({ opened: entry.openedAt, read: entry.readerFetchedAt, cursor: feed.readCursorEntryId })
    .from(entry).innerJoin(feed, eq(feed.id, entry.feedId)).where(eq(entry.id, 1)))
    .toEqual([{ opened: new Date('2026-01-01T00:00:00Z'), read: null, cursor: null }]);
});

it('실패하거나 보류된 행을 채우면 재시도 예약과 오류가 지워진다', async () => {
  for (const [entryId, status] of [[2, 'failed'], [3, 'deferred']] as const) {
    await database.insert(entryContent).values({ entryId, status, errorMessage: 'timeout', attemptCount: 1,
      errorReason: 'timeout', nextRetryAt: status === 'deferred' ? new Date() : null });
    expect((await submit({ entryId, url: 'https://news.hada.io/topic?id=' + entryId })).statusCode).toBe(201);
    expect(await database.select({ status: entryContent.status, next: entryContent.nextRetryAt, reason: entryContent.errorReason,
      message: entryContent.errorMessage, markdown: entryContent.markdown }).from(entryContent).where(eq(entryContent.entryId, entryId)))
      .toEqual([{ status: 'ready', next: null, reason: null, message: null, markdown: content.markdown }]);
  }
});

it('로컬에서 보낸 인라인 이미지를 저장 전에 제거하고 빈 결과와 차단 안내문을 거절한다', async () => {
  const url = 'https://example.org/embedded';
  const [row] = await database.insert(entry).values({ feedId: content.feedId, dedupKey: 'embedded', title: '글', url, raw: {} }).returning();
  const image = '![](data:image/png;base64,AAAA)';
  const upload = (markdown: string) => submit({ entryId: row.id, url, markdown });
  expect((await upload(image)).statusCode).toBe(400);
  expect((await upload(image + '\nJust a moment...')).statusCode).toBe(400);
  const remote = '![그림](https://example.org/photo.jpg)';
  expect((await upload(image + '\n본문 ' + remote)).statusCode).toBe(201);
  const stored = await server.inject('/api/entries/' + row.id + '/stored-body');
  expect(stored.json().markdown).toBe('본문 ' + remote);
});

it('여러 줄 차단 안내와 범위를 넘긴 메타데이터를 저장하지 않는다', async () => {
  for (const markdown of ['# example.org\n\nVerify you are human', 'Attention Required! | Cloudflare']) {
    expect((await submit({ markdown })).statusCode).toBe(400);
  }
  for (const key of ['title', 'siteName', 'byline']) {
    expect((await submit({ [key]: '   ' })).statusCode).toBe(400);
    expect((await submit({ [key]: 'a'.repeat(2001) })).statusCode).toBe(400);
  }
});

it('기간 제한 없이 현재 미수집 글만 최신순으로 조회하고 저장 후에도 남은 id를 건너뛰지 않는다', async () => {
  const url = '/api/entries?contentStatus=missing&feedId=geeknews&limit=1';
  await database.execute(sql`truncate table entry restart identity cascade`);
  await database.insert(entry).values([1, 2, 3, 4].map((id) => ({
    feedId: 'geeknews', dedupKey: String(id), url: 'https://example.org/' + id, title: '글', raw: {}, firstSeenAt: new Date('2025-01-01'),
  })));
  await database.insert(entryContent).values([
    { entryId: 1, status: 'failed' }, { entryId: 2, status: 'ready', markdown: '본문' },
    { entryId: 3, status: 'deferred', nextRetryAt: new Date() },
  ]);
  const first = (await server.inject(url)).json();
  expect(first).toEqual({ contentStatus: 'missing', nextAfterId: 4,
    entries: [{ id: 4, feedId: 'geeknews', url: 'https://example.org/4', summary: null }] });
  expect((await submit({ entryId: 4, url: 'https://example.org/4' })).statusCode).toBe(201);
  const second = await server.inject(url + '&afterId=4&from=2024-01-01&to=2025-12-31');
  expect(second.json()).toMatchObject({ entries: [{ id: 3 }], nextAfterId: 3 });
  expect((await server.inject(url + '&afterId=3')).json()).toMatchObject({ entries: [{ id: 1 }], nextAfterId: null });
  expect((await server.inject(url + '&afterId=9007199254740992')).statusCode).toBe(400);
  expect((await server.inject('/api/entries?contentStatus=other')).statusCode).toBe(400);
  expect((await server.inject('/api/entries?contentStatus=missing&feedId=openrouter-models')).statusCode).toBe(400);
  for (const jobFeed of ['wanted-backend', 'jumpit-backend', 'saramin-backend']) {
    expect((await server.inject(`/api/entries?contentStatus=missing&feedId=${jobFeed}`)).statusCode).toBe(200);
  }
});
