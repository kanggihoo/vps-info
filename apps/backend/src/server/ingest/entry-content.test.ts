/** 로컬 본문 적재를 실제 마이그레이션과 HTTP 경로로 검증한다. */
import { eq } from 'drizzle-orm';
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
  for (const patch of [{ entryId: 9 }, { feedId: 'wanted-backend' }, { feedId: 'hn-best' }, { url: 'https://example.org/' }]) {
    expect((await submit(patch)).statusCode).toBe(409);
  }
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
