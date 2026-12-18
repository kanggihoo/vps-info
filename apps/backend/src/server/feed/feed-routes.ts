/**
 * Feed 단위 API: Feed 목록, Feed의 Entry 조회, Read Cursor 이동, Ranked Feed의 순위표와 본 기록.
 * DB 조회·변경은 `feed-queries.ts`와 `rank-snapshot-view.ts`가 맡고, 여기서는 입력 검증과 HTTP 응답만 다룬다.
 */
import type { FastifyInstance } from 'fastify';
import type { EntryView, FeedSummary, MoveReadCursorRequest, RankSnapshotView, RecordRankViewRequest } from '@trendboda/api-types';
import { feedKind, findFeedDefinition } from '../../feed-definitions.ts';
import { sendApiError } from '../error-reply.ts';
import { type FeedEntryPageQuery, listFeedEntries, listFeedSummaries, moveReadCursor } from './feed-queries.ts';
import { loadRankSnapshotView, recordRankView } from './rank-snapshot-view.ts';

/** 한 번에 돌려주는 Entry 수의 기본값과 상한. */
const DEFAULT_ENTRY_PAGE_SIZE = 50;
const MAX_ENTRY_PAGE_SIZE = 200;

const feedIdParamsSchema = {
  type: 'object',
  required: ['feedId'],
  properties: { feedId: { type: 'string' } },
} as const;

const feedEntriesQuerySchema = {
  type: 'object',
  properties: {
    after: { type: 'integer', minimum: 0 },
    before: { type: 'integer', minimum: 1 },
    limit: { type: 'integer', minimum: 1, maximum: MAX_ENTRY_PAGE_SIZE, default: DEFAULT_ENTRY_PAGE_SIZE },
  },
} as const;

const recordRankViewBodySchema = { type: 'object', required: ['snapshotId'], properties: { snapshotId: { type: 'integer', minimum: 1 } } } as const;

const moveReadCursorBodySchema = {
  type: 'object',
  required: ['entryId'],
  properties: { entryId: { type: 'integer', minimum: 1 } },
} as const;

/** 선언된 Feed이고 Ranked Feed면 true다. */
function isDeclaredRankedFeed(feedId: string): boolean {
  const definition = findFeedDefinition(feedId);
  return definition !== undefined && feedKind(definition) === 'ranked';
}

/** Feed 관련 라우트를 등록한다(`/api/feeds` prefix). */
export async function registerFeedRoutes(server: FastifyInstance): Promise<void> {
  /**
   * 선언된 Feed 목록을 선언 순서대로 돌려준다.
   * 선언에서 빠진 Feed는 DB에 남아 있어도 보이지 않는다(ADR-0004).
   */
  server.get('/', async (): Promise<FeedSummary[]> => listFeedSummaries());

  /**
   * Feed의 Entry를 id 오름차순(오래된 것 → 새것)으로 돌려준다.
   * - `after`: 이 id보다 새로운 Entry를 앞에서부터 (아래로 스크롤, 안 읽음 불러오기)
   * - `before`: 이 id보다 오래된 Entry 중 가장 가까운 것들 (위로 스크롤)
   */
  server.get<{ Params: { feedId: string }; Querystring: FeedEntryPageQuery }>(
    '/:feedId/entries',
    { schema: { params: feedIdParamsSchema, querystring: feedEntriesQuerySchema } },
    async (request): Promise<EntryView[]> => listFeedEntries(request.params.feedId, request.query),
  );

  /** Ranked Feed의 최신 Rank Snapshot을 지난번에 본 것과 비교해 돌려준다(ADR-0022). 선언되지 않았거나 Standard Feed면 404다. */
  server.get<{ Params: { feedId: string } }>(
    '/:feedId/rank-snapshot',
    { schema: { params: feedIdParamsSchema } },
    async (request, reply): Promise<RankSnapshotView> => {
      const { feedId } = request.params;
      if (!isDeclaredRankedFeed(feedId)) return sendApiError(reply, 404, 'Ranked Feed가 아닙니다');
      return loadRankSnapshotView(feedId);
    },
  );

  /** 사용자가 순위표를 본 것을 기록한다(ADR-0022). Ranked Feed가 아니거나 그 Feed의 Snapshot이 아니면 404다. */
  server.put<{ Params: { feedId: string }; Body: RecordRankViewRequest }>(
    '/:feedId/rank-view',
    { schema: { params: feedIdParamsSchema, body: recordRankViewBodySchema } },
    async (request, reply) => {
      const { feedId } = request.params;
      const recorded = isDeclaredRankedFeed(feedId) && await recordRankView(feedId, request.body.snapshotId);
      if (!recorded) return sendApiError(reply, 404, '해당 Ranked Feed의 순위표가 아닙니다');
      return reply.code(204).send();
    },
  );

  /**
   * Read Cursor를 옮긴다. 최신 쪽으로만 움직이므로 지금 커서보다 작은 값은 무시한다.
   * 다른 Feed의 Entry id를 보내면 404, Ranked Feed면 409다(Read Cursor가 없다, ADR-0009).
   */
  server.put<{ Params: { feedId: string }; Body: MoveReadCursorRequest }>(
    '/:feedId/read-cursor',
    { schema: { params: feedIdParamsSchema, body: moveReadCursorBodySchema } },
    async (request, reply) => {
      const { feedId } = request.params;
      if (isDeclaredRankedFeed(feedId)) return sendApiError(reply, 409, 'Ranked Feed에는 Read Cursor가 없습니다');
      const moved = await moveReadCursor(feedId, request.body.entryId);
      if (!moved) return sendApiError(reply, 404, '해당 Feed의 Entry가 아닙니다');
      return moved;
    },
  );
}
