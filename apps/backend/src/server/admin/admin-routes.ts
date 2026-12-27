/**
 * Feed 운영·수집기 응답·외부 사용량 조회 API. 실제 수집은 기존 collector에 요청한다(ADR-0017).
 * DB 조회·변경은 `admin-queries.ts`가 맡고, 여기서는 입력 검증과 HTTP 응답만 다룬다.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AdminAttemptPage, AdminOverview, DeleteFeedRequest, DeepLUsageView, UpdateAdminFeedRequest } from '@trendboda/api-types';
import { findFeedDefinition, supportsContentPrefetch } from '../../feed-definitions.ts';
import { sendApiError, sendUndeclaredFeed, sendUnregisteredFeed } from '../error-reply.ts';
import { registerNotificationRoutes } from './admin-notifications.ts';
import { registerAdminErrorRoutes } from './admin-errors.ts';
import { deleteFeed, listFetchAttempts, loadAdminOverview, requestManualFetch, retryContentExtraction, updateFeedSettings } from './admin-queries.ts';
import { fetchDeepLUsage } from './deepl-usage.ts';

const feedParamsSchema = { type: 'object', required: ['feedId'], properties: { feedId: { type: 'string' } } } as const;

const updateFeedBodySchema = { type: 'object', additionalProperties: false, minProperties: 1,
  properties: { intervalMinutes: { type: 'integer', minimum: 1, maximum: 525600 }, paused: { type: 'boolean' }, prefetchContent: { type: 'boolean' } } } as const;

const attemptsQuerySchema = { type: 'object', properties: {
  limit: { type: 'integer', minimum: 1, maximum: 50 }, before: { type: 'integer', minimum: 1 }, status: { enum: ['success', 'failed'] },
} } as const;

const WRITE_METHODS = ['POST', 'PATCH', 'PUT', 'DELETE'];

/** DeepL 조회를 테스트에서 대체할 수 있는 옵션. null이면 설정 없음으로 표시한다. */
export type AdminRouteOptions = { readDeepLUsage?: (() => Promise<DeepLUsageView>) | null };

/** `Origin` 헤더가 이 서비스와 다른 host이거나 해석할 수 없으면 true다. 헤더가 없으면 false다. */
function isForeignOrigin(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return false;
  try { return new URL(origin).host !== host; }
  catch { return true; }
}

/** 브라우저가 다른 사이트에서 보낸 관리 쓰기 요청을 403으로 거부한다. 로그인은 nginx Basic Auth가 맡는다. */
async function rejectCrossSiteWrite(request: FastifyRequest, reply: FastifyReply) {
  if (!WRITE_METHODS.includes(request.method)) return;
  if (request.headers['sec-fetch-site'] === 'cross-site' || isForeignOrigin(request.headers.origin, request.headers.host)) {
    return sendApiError(reply, 403, '관리 요청은 같은 서비스 화면에서 보내야 합니다.');
  }
}

/** 옵션이 없으면 `DEEPL_API_KEY`로 DeepL 사용량 조회 함수를 만든다. 키도 없으면 null이다. */
function resolveDeepLUsageReader(options: AdminRouteOptions): (() => Promise<DeepLUsageView>) | null {
  if (options.readDeepLUsage !== undefined) return options.readDeepLUsage;
  const apiKey = process.env.DEEPL_API_KEY?.trim();
  return apiKey ? () => fetchDeepLUsage(apiKey) : null;
}

/** 관리자 API를 등록한다. 로그인은 기존 nginx Basic Auth를 따르고 브라우저의 외부 사이트 쓰기 요청은 거부한다. */
export async function registerAdminRoutes(server: FastifyInstance, options: AdminRouteOptions): Promise<void> {
  server.addHook('onRequest', rejectCrossSiteWrite);

  registerAdminErrorRoutes(server);
  registerNotificationRoutes(server);

  server.get('/api/admin/overview', async (): Promise<AdminOverview> => loadAdminOverview());

  server.delete<{ Params: { feedId: string }; Body: DeleteFeedRequest }>('/api/admin/feeds/:feedId', {
    schema: { params: feedParamsSchema, body: {
      type: 'object', additionalProperties: false, required: ['id', 'entryCount', 'bookmarkCount'],
      properties: { id: { type: 'string' }, entryCount: { type: 'integer', minimum: 0 }, bookmarkCount: { type: 'integer', minimum: 0 } },
    } },
  }, async (request, reply) => {
    const { feedId } = request.params;
    if (!findFeedDefinition(feedId)) return sendUndeclaredFeed(reply);
    if (feedId !== request.body.id) return sendApiError(reply, 400, '삭제할 Feed가 일치하지 않습니다.');
    const result = await deleteFeed(request.body);
    if (result === 'missing') return sendUnregisteredFeed(reply);
    if (result === 'running') return sendApiError(reply, 409, '목록 수집이 끝난 뒤 다시 시도하세요.');
    if (result === 'changed') return sendApiError(reply, 409, 'Entry 또는 Bookmark 수가 바뀌었습니다. 새로고침 후 다시 확인하세요.');
    return reply.code(204).send();
  });

  server.patch<{ Params: { feedId: string }; Body: UpdateAdminFeedRequest }>('/api/admin/feeds/:feedId', {
    schema: { params: feedParamsSchema, body: updateFeedBodySchema },
  }, async (request, reply) => {
    const definition = findFeedDefinition(request.params.feedId);
    if (!definition) return sendUndeclaredFeed(reply);
    if (request.body.prefetchContent !== undefined && !supportsContentPrefetch(definition)) {
      return sendApiError(reply, 409, '본문 미리 수집을 지원하지 않는 Feed입니다.');
    }
    if (definition.scheduledExternally) return sendApiError(reply, 409, '원티드는 맥에서 수집을 요청하므로 주기·일시정지를 변경하지 않습니다.');
    const updated = await updateFeedSettings(definition.id, request.body);
    return updated ? reply.code(204).send() : sendUnregisteredFeed(reply);
  });

  server.post<{ Params: { feedId: string } }>('/api/admin/feeds/:feedId/retry-extraction', {
    schema: { params: feedParamsSchema },
  }, async (request, reply) => {
    const definition = findFeedDefinition(request.params.feedId);
    if (!definition) return sendUndeclaredFeed(reply);
    if (!supportsContentPrefetch(definition)) return sendApiError(reply, 409, '원문 자동 저장을 지원하지 않는 Feed입니다.');
    const result = await retryContentExtraction(definition.id);
    if (result === 'missing') return sendUnregisteredFeed(reply);
    if (result === 'disabled') return sendApiError(reply, 409, '자동 수집과 원문 자동 저장을 먼저 켜세요.');
    return reply.code(202).send({ queued: result });
  });

  server.post<{ Params: { feedId: string } }>('/api/admin/feeds/:feedId/fetch', { schema: { params: feedParamsSchema } }, async (request, reply) => {
    const definition = findFeedDefinition(request.params.feedId);
    if (!definition) return sendUndeclaredFeed(reply);
    const result = await requestManualFetch(definition.id);
    if (result === 'missing') return sendUnregisteredFeed(reply);
    if (result === 'duplicate') return sendApiError(reply, 409, '이미 수집 요청이 대기 중이거나 실행 중입니다.');
    return reply.code(202).send({ message: '수집을 요청했습니다.' });
  });

  server.get<{ Params: { feedId: string }; Querystring: { limit?: number; before?: number; status?: 'success' | 'failed' } }>('/api/admin/feeds/:feedId/attempts', {
    schema: { params: feedParamsSchema, querystring: attemptsQuerySchema },
  }, async (request, reply): Promise<AdminAttemptPage> => {
    if (!findFeedDefinition(request.params.feedId)) return sendUndeclaredFeed(reply);
    const { before, status, limit = 50 } = request.query;
    return listFetchAttempts(request.params.feedId, { before, status, limit });
  });

  server.get('/api/admin/deepl/usage', async (_request, reply): Promise<DeepLUsageView> => {
    const readUsage = resolveDeepLUsageReader(options);
    if (!readUsage) return sendApiError(reply, 503, 'DeepL API 키가 설정되지 않았습니다.', 'translation-disabled');
    try { return await readUsage(); }
    catch { return sendApiError(reply, 502, 'DeepL 사용량을 조회하지 못했습니다. API 키와 연결을 확인하세요.'); }
  });
}
