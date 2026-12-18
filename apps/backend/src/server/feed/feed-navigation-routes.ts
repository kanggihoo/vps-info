/**
 * Feed 목록 탐색용 API: Feed Group 선언(ADR-0010)과 개인용 Feed Navigation Order(ADR-0016).
 * 순서 규칙과 DB 접근은 `feed-navigation-order.ts`가 맡고, 여기서는 입력 검증과 HTTP 응답만 다룬다.
 */
import type { FastifyInstance } from 'fastify';
import type { FeedGroupView, FeedNavigationOrder } from '@trendboda/api-types';
import { feedGroupDefinitions } from '../../feed-definitions.ts';
import { sendApiError } from '../error-reply.ts';
import { loadFeedNavigationOrder, replaceFeedNavigationOrder } from './feed-navigation-order.ts';

const itemsSchema = {
  type: 'array', maxItems: 10000,
  items: { type: 'object', additionalProperties: false, required: ['kind', 'id'], properties: {
    kind: { type: 'string', enum: ['feed', 'group'] }, id: { type: 'string', minLength: 1, maxLength: 256 },
  } },
} as const;

const orderBodySchema = { type: 'object', additionalProperties: false, required: ['standard', 'ranked'], properties: { standard: itemsSchema, ranked: itemsSchema } } as const;

/** 사이드바 탐색(Group·순서) API를 등록한다(`/api` prefix). */
export async function registerFeedNavigationRoutes(server: FastifyInstance): Promise<void> {
  /** Feed Group 선언을 그대로 돌려준다(ADR-0010). 코드에만 있는 값이라 DB를 읽지 않는다. */
  server.get('/feed-groups', async (): Promise<FeedGroupView[]> => feedGroupDefinitions);

  server.get('/feed-navigation-order', async (): Promise<FeedNavigationOrder> => loadFeedNavigationOrder());

  server.put<{ Body: FeedNavigationOrder }>('/feed-navigation-order', { schema: { body: orderBodySchema } }, async (request, reply): Promise<FeedNavigationOrder> => {
    const replaced = await replaceFeedNavigationOrder(request.body);
    if (!replaced) return sendApiError(reply, 409, 'Feed 목록이 바뀌었거나 순서가 유효하지 않습니다. 목록을 다시 불러오세요.');
    return request.body;
  });
}
