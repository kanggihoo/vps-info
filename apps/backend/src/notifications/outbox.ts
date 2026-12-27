/** 목록 저장과 같은 트랜잭션에서만 알림을 만든다. 외부 호출은 commit 이후 worker가 맡는다(ADR-0026). */
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { isDeepStrictEqual } from 'node:util';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { database } from '../db/database-client.ts';
import { collectorHeartbeat, entry, fetchAttempt, notificationOutbox as outbox } from '../db/schema.ts';
import type { PlannedEntry } from '../shared/fetch-result-plan.ts';
import type { NotificationCommand, NotificationEntry, NotificationPolicy } from './policy.ts';

type Transaction = Parameters<Parameters<typeof database.transaction>[0]>[0];

/** 현재 프로세스에서는 commit 직후 대기 중인 worker를 깨운다. 실제 발송 대상은 DB에서만 읽는다. */
export const notificationEvents = new EventEmitter();

/** 관리자 재발송 또는 단발 수집처럼 다른 프로세스에서 생긴 작업도 heartbeat에서 감지한다. */
export async function signalCollector(transaction: Transaction) {
  await transaction.update(collectorHeartbeat)
    .set({ notificationRevision: sql`${collectorHeartbeat.notificationRevision} + 1` })
    .where(eq(collectorHeartbeat.id, 'main'));
}

const restart = {
  status: 'pending' as const, attemptCount: 0, revision: sql`${outbox.revision} + 1`,
  acknowledgedAt: null, lastError: null, acceptedAt: null,
};

async function applyCommand(transaction: Transaction, feedId: string, topic: string, command: NotificationCommand, now: Date) {
  const idempotencyKey = feedId + ':' + command.key;
  if (command.action === 'cancel') {
    // 완료 공지를 받은 뒤 아직 접수되지 않은 예고를 다시 보내지 않는다. 접수된 즉시 알림은 지우지 않는다.
    const withdrawn = await transaction.update(outbox).set({ status: 'cancelled', revision: sql`${outbox.revision} + 1` })
      .where(and(eq(outbox.idempotencyKey, idempotencyKey), eq(outbox.action, 'publish'),
        inArray(outbox.status, ['pending', 'processing', 'failed']))).returning({ id: outbox.id });
    if (withdrawn.length) return 0;
    const changed = await transaction.update(outbox).set({
      ...restart, action: 'cancel', nextAttemptAt: now, expiresAt: sql`${outbox.scheduledAt}`,
    }).where(and(eq(outbox.idempotencyKey, idempotencyKey), eq(outbox.action, 'schedule'),
      sql`${outbox.scheduledAt} > ${now}`)).returning({ id: outbox.id });
    return changed.length;
  }
  const { key: _key, ...message } = command;
  const sequenceId = 'info-' + createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 24);
  // ntfy의 기본 예약 한도(3일)보다 긴 일정은 서버가 받을 수 있는 시점까지 보류한다.
  const nextAttemptAt = command.scheduledAt
    ? new Date(Math.max(now.getTime(), command.scheduledAt.getTime() - 71 * 3_600_000)) : now;
  const insert = transaction.insert(outbox).values({ ...message, topic, sequenceId, idempotencyKey, nextAttemptAt });
  const updated = command.action === 'schedule'
    ? insert.onConflictDoUpdate({
      target: outbox.idempotencyKey,
      set: { ...restart, ...message, nextAttemptAt },
      setWhere: sql`${outbox.scheduledAt} is distinct from excluded.scheduled_at or ${outbox.action} = 'cancel'`,
    }) : insert.onConflictDoUpdate({
      target: outbox.idempotencyKey,
      set: { title: message.title, message: message.message, expiresAt: message.expiresAt },
      setWhere: sql`${outbox.status} in ('pending','failed') and ${outbox.message} is distinct from excluded.message`,
    });
  return (await updated.returning({ id: outbox.id })).length;
}

/** 최초 목록은 기준선으로 보관한다. 기존 Entry의 상태 변경은 식별자와 읽음 상태를 유지하면서 반영한다. */
export async function enqueueNotifications(
  transaction: Transaction, feedId: string, policy: NotificationPolicy, entries: PlannedEntry[],
  inserted: { id: number }[], now: Date,
): Promise<boolean> {
  if (!entries.length) return false;
  const [baseline] = await transaction.select({ id: fetchAttempt.id }).from(fetchAttempt)
    .where(and(eq(fetchAttempt.feedId, feedId), eq(fetchAttempt.status, 'success'))).limit(1);
  const stored = await transaction.select({ id: entry.id, key: entry.dedupKey, extra: entry.extra })
    .from(entry).where(and(eq(entry.feedId, feedId), inArray(entry.dedupKey, entries.map((row) => row.dedupKey))));
  const byKey = new Map(stored.map((row) => [row.key, row]));
  const newIds = new Set(inserted.map(({ id }) => id));
  const changes: NotificationEntry[] = [];
  for (const item of entries) {
    const row = byKey.get(item.dedupKey);
    if (!row) continue;
    byKey.delete(item.dedupKey);
    const previous = newIds.has(row.id) ? null : row.extra ?? {};
    if (previous) {
      if (isDeepStrictEqual(row.extra, item.extra ?? null)) continue;
      await transaction.update(entry).set({
        title: item.title, summary: item.summary, raw: item.raw, extra: item.extra ?? null,
      }).where(eq(entry.id, row.id));
    }
    changes.push({ ...item, id: row.id, previous });
  }
  let queued = 0;
  for (const command of policy.plan(changes, now, !baseline)) {
    if (!baseline && command.action !== 'schedule') continue;
    queued += await applyCommand(transaction, feedId, policy.topic, command, now);
  }
  if (queued) await signalCollector(transaction);
  return queued > 0;
}
