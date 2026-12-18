/** Feed별 수집 오류 이력과 개인 서재 공통 읽음 상태(ADR-0017). */
import { and, desc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { AdminErrorPage, AdminErrorSummary } from '@trendboda/api-types';
import { database } from '../../db/database-client.ts';
import { collectionError as issue } from '../../db/schema.ts';
import { feedDefinitions, findFeedDefinition } from '../../feed-definitions.ts';
import { sendUndeclaredFeed } from '../error-reply.ts';

const columns = {
  id: issue.id, feedId: issue.feedId, attemptId: issue.attemptId, entryId: issue.entryId, domain: issue.domain,
  message: issue.message, occurredAt: issue.occurredAt, readAt: issue.readAt,
};

function serialize<Row extends typeof issue.$inferSelect>(row: Row) {
  return { ...row, occurredAt: row.occurredAt.toISOString(), readAt: row.readAt?.toISOString() ?? null };
}

/** 상세 기록이 길어도 요약 응답은 Feed별로 수집·원문 각 한 줄만 보낸다. */
export async function loadUnreadErrors(): Promise<AdminErrorSummary[]> {
  const content = sql`(${issue.entryId} is not null)`;
  const rows = await database.selectDistinctOn([issue.feedId, content], {
    ...columns, count: sql<number>`count(*) over (partition by ${issue.feedId}, ${content})`.mapWith(Number),
  }).from(issue).where(and(isNull(issue.readAt), inArray(issue.feedId, feedDefinitions.map(({ id }) => id))))
    .orderBy(issue.feedId, content, desc(issue.id));
  return rows.sort((a, b) => b.id - a.id).map(serialize);
}

const params = { type: 'object', required: ['feedId'], properties: { feedId: { type: 'string' } } };
const id = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
const pageSize = 20;

/** 읽은 오류도 페이지에 남긴다. 읽음 요청은 화면에 보였던 id만 대상으로 삼는다. */
export function registerAdminErrorRoutes(server: FastifyInstance) {
  server.get<{ Params: { feedId: string }; Querystring: { before?: number } }>('/api/admin/feeds/:feedId/errors', {
    schema: { params, querystring: { type: 'object', properties: { before: id } } },
  }, async (request, reply): Promise<AdminErrorPage> => {
    const { feedId } = request.params;
    if (!findFeedDefinition(feedId)) return sendUndeclaredFeed(reply);
    const { before } = request.query;
    const rows = await database.select(columns).from(issue)
      .where(and(eq(issue.feedId, feedId), before === undefined ? undefined : lt(issue.id, before)))
      .orderBy(desc(issue.id)).limit(pageSize + 1);
    const errors = rows.slice(0, pageSize).map(serialize);
    return { errors, nextBefore: rows.length > pageSize ? errors.at(-1)!.id : null };
  });

  server.post<{ Params: { feedId: string }; Body: { ids: number[] } }>('/api/admin/feeds/:feedId/errors/read', {
    schema: { params, body: { type: 'object', required: ['ids'], additionalProperties: false,
      properties: { ids: { type: 'array', items: id, minItems: 1, maxItems: pageSize, uniqueItems: true } } } },
  }, async (request, reply) => {
    const { feedId } = request.params;
    if (!findFeedDefinition(feedId)) return sendUndeclaredFeed(reply);
    await database.update(issue).set({ readAt: sql`now()` })
      .where(and(eq(issue.feedId, feedId), inArray(issue.id, request.body.ids), isNull(issue.readAt)));
    return reply.code(204).send();
  });
}
