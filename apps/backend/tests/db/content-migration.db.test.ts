/** ADR-0023 이전 구조에 실제 마이그레이션 SQL을 적용해 기존 데이터 보존을 확인한다. */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { afterAll, expect, it } from 'vitest';
import { connectionPool, database } from '../../src/db/database-client.ts';
import { MIGRATIONS_DIRECTORY } from '../../src/db/migrations-directory.ts';
import { resetDatabase } from '../../src/test-support/reset-database.ts';
import { feedDefinitions, initialContentPrefetchFeeds } from '../../src/feed-definitions.ts';
import { insertMissingFeeds } from '../../src/collector/feed-scheduler.ts';
import { entryContent, feed } from '../../src/db/schema.ts';

afterAll(() => connectionPool.end());

it('기존 Markdown과 수집 시각을 ready로 유지하고 실패 행만 본문 없이 허용한다', async () => {
  const migration = await readFile(join(MIGRATIONS_DIRECTORY, '0014_entry_content_status.sql'), 'utf8');
  await database.transaction(async (transaction) => {
    await transaction.execute(sql`create temporary table entry_content (
      entry_id bigint primary key, markdown text not null, fetched_at timestamptz not null default now()
    ) on commit drop`);
    await transaction.execute(sql`insert into entry_content values (1, '기존 본문', '2026-12-01T00:00:00Z')`);
    await transaction.execute(sql.raw(migration));
    await transaction.execute(sql`insert into entry_content (entry_id, status, error_reason, error_message)
      values (2, 'failed', 'empty', '본문 없음')`);
    const retryMigration = await readFile(join(MIGRATIONS_DIRECTORY, '0017_content_retry.sql'), 'utf8');
    await transaction.execute(sql.raw(retryMigration));
    const nextRetryAt = new Date('2026-12-14T01:05:00Z');
    await transaction.insert(entryContent).values({ entryId: 4, status: 'deferred', attemptCount: 1, nextRetryAt });
    expect(await transaction.select({ status: entryContent.status, attempts: entryContent.attemptCount, next: entryContent.nextRetryAt })
      .from(entryContent).orderBy(entryContent.entryId)).toEqual([
      { status: 'ready', attempts: 0, next: null },
      { status: 'failed', attempts: 0, next: null },
      { status: 'deferred', attempts: 1, next: nextRetryAt },
    ]);
    const rows = await transaction.select({ status: entryContent.status, markdown: entryContent.markdown,
      fetchedAt: entryContent.fetchedAt, reason: entryContent.errorReason, message: entryContent.errorMessage })
      .from(entryContent).orderBy(entryContent.entryId);
    expect(rows[0]).toMatchObject({ status: 'ready', markdown: '기존 본문', fetchedAt: new Date('2026-12-01T00:00:00Z') });
    expect(rows[1]).toMatchObject({ status: 'failed', markdown: null, reason: 'empty', message: '본문 없음' });
    await expect(transaction.transaction(async (nested) => {
      await nested.insert(entryContent).values({ entryId: 3, status: 'ready' });
    })).rejects.toMatchObject({ cause: { constraint: 'entry_content_ready_markdown_check' } });
  });
});

it('0015 마이그레이션은 기존 다섯 Feed를, 신규 등록은 초기 대상 Feed를 켜고 재등록은 변경값을 보존한다', async () => {
  const migration = await readFile(join(MIGRATIONS_DIRECTORY, '0015_feed_prefetch.sql'), 'utf8');
  const migratedExpected = ['claude-changelog', 'claude-dev-blog', 'geeknews', 'higgsfield-blogs', 'openai-news'];
  const initialExpected = [...initialContentPrefetchFeeds].sort();
  await database.transaction(async (transaction) => {
    await transaction.execute(sql`create temporary table feed (id text primary key) on commit drop`);
    await transaction.execute(sql`insert into feed (id) select unnest(array[${sql.join(feedDefinitions.map(({ id }) => sql`${id}`), sql`,`)}])`);
    await transaction.execute(sql.raw(migration));
    const enabled = await transaction.select({ id: feed.id }).from(feed).where(eq(feed.prefetchContent, true)).orderBy(feed.id);
    expect(enabled.map(({ id }) => id)).toEqual(migratedExpected);
  });
  await resetDatabase();
  await insertMissingFeeds(feedDefinitions);
  const listEnabledIds = async () => (await database.select({ id: feed.id }).from(feed).where(eq(feed.prefetchContent, true)).orderBy(feed.id)).map(({ id }) => id);
  expect(await listEnabledIds()).toEqual(initialExpected);
  await database.update(feed).set({ prefetchContent: sql`not ${feed.prefetchContent}` });
  await insertMissingFeeds(feedDefinitions);
  expect(await listEnabledIds()).toEqual(feedDefinitions.map(({ id }) => id).filter((id) => !initialExpected.includes(id)).sort());
});
