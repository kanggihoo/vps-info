/** 여러 연결에서 발송을 선점하거나 재발송을 신청해도 같은 알림을 중복 처리하지 않는다. */
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, expect, it } from 'vitest';
import { connectionPool, database } from '../../src/db/database-client.ts';
import { entry, feed, notificationOutbox as outbox, notificationAttempt } from '../../src/db/schema.ts';
import { resetDatabase } from '../../src/test-support/reset-database.ts';
import { deliverNext } from '../../src/notifications/delivery.ts';
import { buildServer } from '../../src/server/build-server.ts';

beforeEach(resetDatabase);
afterAll(() => connectionPool.end());

async function createEntry() {
  const feedId = 'codex-reset';
  await database.insert(feed).values({ id: feedId, intervalMinutes: 5 });
  const [original] = await database.insert(entry).values({ feedId, title: '예고', raw: {},
    url: 'https://example.org/', dedupKey: 'ext:1' }).returning({ id: entry.id });
  return original.id;
}

it('같은 예약의 재발송을 동시에 요청해도 한 번만 대기열에 넣는다', async () => {
  const scheduledAt = new Date(Date.now() + 60_000);
  const [job] = await database.insert(outbox).values({
    entryId: await createEntry(), idempotencyKey: 'reminder', sequenceId: 'reminder', topic: 'vps-codex-reset',
    title: '예약', message: '예고', priority: 4, url: 'https://example.org/', action: 'schedule',
    scheduledAt, expiresAt: scheduledAt, status: 'failed', attemptCount: 2,
  }).returning({ id: outbox.id });
  const server = await buildServer({ logger: false });
  try {
    const retry = () => server.inject({ method: 'POST', url: '/api/admin/notifications/' + job.id + '/retry' });
    const responses = await Promise.all([retry(), retry()]);
    expect(responses.map((response) => response.statusCode).sort((left, right) => left - right)).toEqual([204, 409]);
    expect(await database.select({ status: outbox.status, revision: outbox.revision, attempts: outbox.attemptCount })
      .from(outbox).where(eq(outbox.id, job.id))).toEqual([{ status: 'pending', revision: 1, attempts: 0 }]);
  } finally { await server.close(); }
});

it('다른 연결이 선점한 Outbox 행은 기다리거나 중복 처리하지 않는다', async () => {
  const entryId = await createEntry();
  const messages = ['first', 'second'].map((key) => ({
    entryId, idempotencyKey: key, sequenceId: key, topic: 'vps-codex-reset', action: 'publish' as const,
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
