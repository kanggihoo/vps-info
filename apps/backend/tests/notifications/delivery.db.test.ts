/** 별도 DB 연결의 행 잠금이 있어도 다른 알림을 전송하고, 잠금 해제 후 누락 건만 처리한다. */
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { connectionPool, database } from '../../src/db/database-client.ts';
import { entry, feed, notificationOutbox as outbox, notificationAttempt } from '../../src/db/schema.ts';
import { resetDatabase } from '../../src/test-support/reset-database.ts';
import { deliverNext } from '../../src/notifications/delivery.ts';

beforeEach(resetDatabase);
afterAll(() => connectionPool.end());

it('다른 연결이 선점한 Outbox 행은 기다리거나 중복 처리하지 않는다', async () => {
  const feedId = 'codex-reset';
  await database.insert(feed).values({ id: feedId, intervalMinutes: 5 });
  const [original] = await database.insert(entry).values({ feedId, title: '예고', raw: {},
    url: 'https://example.org/', dedupKey: 'ext:1' }).returning({ id: entry.id });
  const messages = ['first', 'second'].map((key) => ({
    entryId: original.id, idempotencyKey: key, sequenceId: key, topic: 'vps-codex-reset', action: 'publish' as const,
    title: key, message: '예고', priority: 4, url: 'https://example.org/', expiresAt: new Date(Date.now() + 60_000),
  }));
  await database.insert(outbox).values(messages);
  const sent: string[] = [];
  const send = async (item: { title: string }) => {
    sent.push(item.title);
    return { statusCode: 200, error: null, retryable: false };
  };
  await database.transaction(async (transaction) => {
    await transaction.select({ id: outbox.id }).from(outbox).where(eq(outbox.id, 1)).for('update');
    expect(await deliverNext(send)).toBe(true);
    expect(sent).toEqual(['second']);
    expect(await deliverNext(send)).toBe(false);
  });
  await Promise.all([deliverNext(send), deliverNext(send)]);
  expect(sent).toEqual(['second', 'first']);
  expect(await database.$count(notificationAttempt)).toBe(2);
});
