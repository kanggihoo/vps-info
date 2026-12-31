/** 발송 내역은 DB에서만 읽는다. 운영자가 실패 건을 다시 요청해도 HTTP 발송은 collector가 한다(ADR-0026). */
import { and, count, desc, eq, lt, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { NotificationAttemptView, NotificationPage, NotificationStatus } from '@trendboda/api-types';
import { database } from '../../db/database-client.ts';
import { entry, notificationAttempt as attempt, notificationOutbox as outbox } from '../../db/schema.ts';
import { signalCollector } from '../../notifications/outbox.ts';
import { getRequestDeadline } from '../../notifications/policy.ts';
import { sendApiError } from '../error-reply.ts';

const idSchema = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
const params = { type: 'object', required: ['id'], properties: { id: idSchema } };
const emptyCounts = { pending: 0, processing: 0, accepted: 0, failed: 0, expired: 0, cancelled: 0 };
const pageSize = 20;
type Filter = { before?: number; status?: NotificationStatus };
type WithId = { Params: { id: number } };

async function listNotifications({ before, status }: Filter): Promise<NotificationPage> {
  const counts = { ...emptyCounts };
  const groups = await database.select({ status: outbox.status, total: count() }).from(outbox).groupBy(outbox.status);
  for (const group of groups) counts[group.status] = group.total;
  const rows = await database.select({
    id: outbox.id, feedId: entry.feedId, entryId: outbox.entryId, topic: outbox.topic, action: outbox.action,
    status: outbox.status, title: outbox.title, message: outbox.message, url: outbox.url, createdAt: outbox.createdAt,
    scheduledAt: outbox.scheduledAt, expiresAt: outbox.expiresAt, nextAttemptAt: outbox.nextAttemptAt,
    acceptedAt: outbox.acceptedAt, acknowledgedAt: outbox.acknowledgedAt, lastError: outbox.lastError,
    attemptCount: outbox.attemptCount,
  }).from(outbox).innerJoin(entry, eq(entry.id, outbox.entryId))
    .where(and(before ? lt(outbox.id, before) : undefined, status ? eq(outbox.status, status) : undefined))
    .orderBy(desc(outbox.id)).limit(pageSize + 1);
  return {
    counts, nextBefore: rows.length > pageSize ? rows[pageSize - 1].id : null,
    items: rows.slice(0, pageSize).map((row) => ({
      ...row, createdAt: row.createdAt.toISOString(), expiresAt: row.expiresAt.toISOString(),
      requestDeadline: getRequestDeadline(row.action, row.expiresAt).toISOString(),
      scheduledAt: row.scheduledAt?.toISOString() ?? null, acceptedAt: row.acceptedAt?.toISOString() ?? null,
      acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
      nextAttemptAt: row.status === 'pending' ? row.nextAttemptAt.toISOString() : null,
    })),
  };
}

async function listAttempts(id: number): Promise<NotificationAttemptView[]> {
  const rows = await database.select({
    id: attempt.id, action: attempt.action, startedAt: attempt.startedAt, finishedAt: attempt.finishedAt,
    scheduledAt: attempt.scheduledAt, statusCode: attempt.statusCode, error: attempt.error,
  }).from(attempt).where(eq(attempt.outboxId, id)).orderBy(desc(attempt.id));
  return rows.map((row) => ({
    ...row, startedAt: row.startedAt.toISOString(), finishedAt: row.finishedAt?.toISOString() ?? null,
    scheduledAt: row.scheduledAt?.toISOString() ?? null,
  }));
}

/** 기존 관리 API의 동일 출처 검사 범위에 등록한다. 재시도는 아직 유효한 최종 실패에만 허용한다. */
export function registerNotificationRoutes(server: FastifyInstance) {
  const root = '/api/admin/notifications';
  server.get<{ Querystring: Filter }>(root, { schema: { querystring: {
    type: 'object', properties: { status: { enum: Object.keys(emptyCounts) }, before: idSchema },
  } } }, (request) => listNotifications(request.query));
  server.get<WithId>(root + '/:id/attempts', { schema: { params } }, (request) => listAttempts(request.params.id));
  server.post<WithId>(root + '/:id/acknowledge', { schema: { params } }, async (request, reply) => {
    const [row] = await database.update(outbox).set({ acknowledgedAt: sql`coalesce(${outbox.acknowledgedAt}, now())` })
      .where(and(eq(outbox.id, request.params.id), eq(outbox.status, 'failed'))).returning({ id: outbox.id });
    return row ? reply.code(204).send() : sendApiError(reply, 409, '확인할 실패 기록이 없습니다.');
  });
  server.post<WithId>(root + '/:id/retry', { schema: { params } }, async (request, reply) => {
    const queued = await database.transaction(async (transaction) => {
      // 잠금을 기다리는 동안에도 기한이 지날 수 있으므로 행을 확보한 뒤 시간을 확인한다.
      const [failed] = await transaction.select({ action: outbox.action, expiresAt: outbox.expiresAt })
        .from(outbox).where(and(eq(outbox.id, request.params.id), eq(outbox.status, 'failed'))).for('update');
      const now = new Date();
      if (!failed || now >= getRequestDeadline(failed.action, failed.expiresAt)) return false;
      await transaction.update(outbox).set({
        status: 'pending', nextAttemptAt: now, attemptCount: 0, lastError: null, acknowledgedAt: null,
        revision: sql`${outbox.revision} + 1`,
      }).where(eq(outbox.id, request.params.id));
      await signalCollector(transaction);
      return true;
    });
    return queued ? reply.code(204).send() : sendApiError(reply, 409, '기한이 남아 있는 최종 실패만 재발송할 수 있습니다.');
  });
}
