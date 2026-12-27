/** 짧은 트랜잭션으로 한 건을 선점하고, HTTP 요청이 끝나면 시도 이력과 다음 상태를 함께 저장한다. */
import { and, asc, eq, isNull, lte, sql } from 'drizzle-orm';
import { database } from '../db/database-client.ts';
import { notificationOutbox as outbox, notificationAttempt as attempt } from '../db/schema.ts';
import { logger } from '../shared/logger.ts';
import { traceWork } from '../shared/tracing.ts';
import type { Delivery, DeliveryResult } from './ntfy.ts';

const retrySeconds = [30, 60, 120, 240, 480];
const active = sql`${outbox.status} in ('pending','processing')`;
const jobColumns = {
  id: outbox.id, revision: outbox.revision, status: outbox.status, attemptCount: outbox.attemptCount,
  url: outbox.url, topic: outbox.topic, title: outbox.title, message: outbox.message, priority: outbox.priority,
  sequenceId: outbox.sequenceId, action: outbox.action, expiresAt: outbox.expiresAt, scheduledAt: outbox.scheduledAt,
};

function tooLate(action: string, expiresAt: Date, at: number) {
  return expiresAt.getTime() <= at + (action === 'schedule' ? 10_000 : 0);
}

/** 만료된 선점은 같은 worker가 중단 이력을 남긴 뒤 회수한다. */
async function claim(now: Date) {
  return database.transaction(async (transaction) => {
    const [job] = await transaction.select(jobColumns).from(outbox)
      .where(and(active, lte(outbox.nextAttemptAt, now))).orderBy(asc(outbox.nextAttemptAt), asc(outbox.id))
      .limit(1).for('update', { skipLocked: true });
    if (!job) return;
    if (job.status === 'processing') {
      await transaction.update(attempt).set({ error: '발송 중단 · 접수 여부 미확인', finishedAt: now })
        .where(and(eq(attempt.outboxId, job.id), isNull(attempt.finishedAt)));
    }
    if (tooLate(job.action, job.expiresAt, now.getTime()) || job.attemptCount > retrySeconds.length) {
      const expired = tooLate(job.action, job.expiresAt, now.getTime());
      const status = expired ? 'expired' as const : 'failed' as const;
      await transaction.update(outbox).set({ status, lastError: expired ? '전송 유효 기한 경과' : '발송 중단 · 재시도 소진' })
        .where(eq(outbox.id, job.id));
      return { job, status };
    }
    const [row] = await transaction.insert(attempt).values({
      outboxId: job.id, action: job.action, scheduledAt: job.scheduledAt, startedAt: now,
    }).returning({ id: attempt.id });
    const attemptCount = job.attemptCount + 1;
    await transaction.update(outbox).set({
      status: 'processing', nextAttemptAt: new Date(now.getTime() + 60_000), attemptCount,
    }).where(eq(outbox.id, job.id));
    return { job, attemptId: row.id, attemptCount, status: 'processing' as const };
  });
}

function decide(result: DeliveryResult, count: number, item: Delivery & { expiresAt: Date }, now: Date) {
  if (!result.error) return { status: item.action === 'cancel' ? 'cancelled' as const : 'accepted' as const, acceptedAt: now };
  const seconds = retrySeconds[count - 1];
  if (!result.retryable || !seconds) return { status: 'failed' as const };
  const next = Math.max(now.getTime() + seconds * 1000, result.retryAfter ?? 0);
  if (tooLate(item.action, item.expiresAt, next)) return { status: 'expired' as const };
  return { status: 'pending' as const, nextAttemptAt: new Date(next) };
}

/** 작업이 없으면 false. 변경·취소로 선점 버전이 바뀌었다면 오래된 결과로 새 상태를 덮어쓰지 않는다. */
export async function deliverNext(send: (item: Delivery) => Promise<DeliveryResult>, clock = () => new Date()) {
  const claimed = await claim(clock());
  if (!claimed) return false;
  const { job } = claimed;
  const fields = { event: 'notification.delivery', notificationId: job.id, action: job.action, topic: job.topic };
  if (claimed.status !== 'processing') {
    logger[claimed.status === 'failed' ? 'error' : 'warn']({ ...fields, outcome: claimed.status }, '알림 전송 중단');
    return true;
  }
  await traceWork('notification.delivery', {}, async () => {
    const start = performance.now();
    const result = await send(job);
    const durationMs = Math.round(performance.now() - start);
    const finishedAt = clock();
    const decision = decide(result, claimed.attemptCount, job, finishedAt);
    const changed = await database.transaction(async (transaction) => {
      const updated = await transaction.update(outbox).set({ ...decision, lastError: result.error })
        .where(and(eq(outbox.id, job.id), eq(outbox.revision, job.revision),
          eq(outbox.status, 'processing'), eq(outbox.attemptCount, claimed.attemptCount)))
        .returning({ id: outbox.id });
      await transaction.update(attempt).set({ finishedAt, statusCode: result.statusCode, error: result.error })
        .where(and(eq(attempt.id, claimed.attemptId), isNull(attempt.finishedAt)));
      return updated.length > 0;
    });
    const outcome = changed ? decision.status : 'superseded';
    const level = outcome === 'failed' ? 'error' : result.error ? 'warn' : 'info';
    logger[level]({ ...fields, outcome, statusCode: result.statusCode, durationMs, attempt: claimed.attemptCount,
      reason: result.error }, '알림 발송 결과');
  });
  return true;
}

/** 유휴 중에는 반복 조회하지 않는다. 재시도, 장기 예약 등록, 중단된 선점 중 가장 이른 기한을 선택한다. */
export async function nextDeliveryTime() {
  const [first] = await database.select({ at: outbox.nextAttemptAt }).from(outbox)
    .where(active).orderBy(asc(outbox.nextAttemptAt)).limit(1);
  return first?.at;
}

/** worker가 멈춰도 독립적으로 heartbeat에서 적체를 관측한다. 아직 발송할 때가 안 된 작업의 지연은 0이다. */
export async function observeQueue() {
  const [summary] = await database.select({
    pending: sql<number>`count(*)::int`,
    overdueSeconds: sql<number>`greatest(0, extract(epoch from now() - min(${outbox.nextAttemptAt})))::int`,
  }).from(outbox).where(active);
  logger.info({ event: 'notification.queue', ...summary }, '알림 대기 현황');
  return summary.pending > 0;
}
