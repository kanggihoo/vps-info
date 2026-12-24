/** 운영 DB처럼 기존 수집 이력이 있는 0017에서 0018의 미확인 오류 이관을 검증한다(ADR-0017). */
import { PGlite } from '@electric-sql/pglite';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { drizzle } from 'drizzle-orm/pglite';
import { expect, it } from 'vitest';
import { MIGRATIONS_DIRECTORY } from './migrations-directory.ts';
import { collectionError, entry, entryContent, feed, fetchAttempt } from './schema.ts';

// 병렬 실행 시 PGlite의 WASM 초기화가 이관 검증 시간을 잠식하지 않게 DB 기동을 분리한다.
const client = new PGlite();
await client.waitReady;

it('마지막 수집이 실패한 Feed와 메시지가 남은 원문 오류만 미확인으로 옮긴다', async () => {
  try {
    const migrations = readMigrationFiles({ migrationsFolder: MIGRATIONS_DIRECTORY });
    const database = drizzle(client);
    // Drizzle journal은 0000부터 시작한다. 기존 데이터를 넣을 때는 collection_error가 아직 없다.
    for (const migration of migrations.slice(0, 18)) await client.exec(migration.sql.join('\n'));
    await database.insert(feed).values([
      { id: 'recovered', intervalMinutes: 30 },
      { id: 'broken', intervalMinutes: 60 },
    ]);
    await database.insert(fetchAttempt).values([
      { feedId: 'recovered', status: 'failed', errorMessage: '복구 전 실패' },
      { feedId: 'recovered', status: 'success' },
      { feedId: 'broken', status: 'failed', errorMessage: '이전 실패' },
    ]);
    const finishedAt = new Date('2026-12-14T00:01:00Z');
    const [latest] = await database.insert(fetchAttempt).values({
      feedId: 'broken', status: 'failed', errorMessage: 'HTTP 503', finishedAt,
    }).returning({ id: fetchAttempt.id });
    const [failed, retry, waiting, ready] = await database.insert(entry).values(
      ['failed', 'retry', 'waiting', 'ready'].map((key) => ({
        feedId: 'recovered', dedupKey: key, title: key, url: 'https://example.org/' + key, raw: {},
      })),
    ).returning({ id: entry.id });
    const failedAt = new Date('2026-12-14T00:00:00Z');
    const deferredAt = new Date('2026-12-14T00:02:00Z');
    const nextRetryAt = new Date('2026-12-14T00:07:00Z');
    await database.insert(entryContent).values([
      { entryId: failed.id, status: 'failed', errorMessage: '본문 없음', fetchedAt: failedAt },
      { entryId: retry.id, status: 'deferred', errorMessage: '시간 초과', fetchedAt: deferredAt, nextRetryAt },
      { entryId: waiting.id, status: 'deferred', nextRetryAt },
      { entryId: ready.id, status: 'ready', markdown: '저장한 본문' },
    ]);

    await client.exec(migrations[18].sql.join('\n'));
    const rows = await database.select({
      feedId: collectionError.feedId, attemptId: collectionError.attemptId, entryId: collectionError.entryId,
      message: collectionError.message, occurredAt: collectionError.occurredAt, readAt: collectionError.readAt,
    }).from(collectionError).orderBy(collectionError.id);
    expect(rows).toEqual([
      { feedId: 'recovered', attemptId: null, entryId: failed.id, message: '본문 없음', occurredAt: failedAt, readAt: null },
      { feedId: 'broken', attemptId: latest.id, entryId: null, message: 'HTTP 503', occurredAt: finishedAt, readAt: null },
      { feedId: 'recovered', attemptId: null, entryId: retry.id, message: '시간 초과', occurredAt: deferredAt, readAt: null },
    ]);
    expect(await database.$count(fetchAttempt)).toBe(4);
    expect(await database.$count(entryContent)).toBe(4);
  } finally {
    await client.close();
  }
});
