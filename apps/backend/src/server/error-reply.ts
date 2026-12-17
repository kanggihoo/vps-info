/**
 * API 오류 응답(`ApiErrorBody`)을 보내는 공통 함수와 여러 라우트가 함께 쓰는 오류 문구.
 * 상태 코드와 문구를 한곳에 모아, 같은 상황에 라우트마다 다른 문구를 보내지 않게 한다.
 */
import type { FastifyReply } from 'fastify';
import type { ApiErrorBody } from '@trendboda/api-types';

/** Entry id로 찾은 Entry가 없을 때의 문구. */
export const ENTRY_NOT_FOUND_MESSAGE = 'Entry가 없습니다';

/** 코드에 선언되지 않은 Feed id를 받았을 때의 문구. */
export const UNDECLARED_FEED_MESSAGE = '없는 Feed입니다.';

/** 선언은 있지만 DB에 Feed 행이 없을 때의 문구. */
export const UNREGISTERED_FEED_MESSAGE = '등록되지 않은 Feed입니다.';

/**
 * `{ message, reason? }` 오류 본문을 주어진 상태 코드로 보낸다. `reason`이 없으면 본문에 키를 넣지 않는다.
 *
 * @param reason - 화면이 실패 이유별로 다르게 안내할 때 쓰는 값(`ApiErrorBody['reason']`)
 */
export function sendApiError(reply: FastifyReply, statusCode: number, message: string, reason?: ApiErrorBody['reason']): FastifyReply {
  const body: ApiErrorBody = reason === undefined ? { message } : { message, reason };
  return reply.code(statusCode).send(body);
}

/** Entry가 없을 때의 404 응답. */
export function sendEntryNotFound(reply: FastifyReply): FastifyReply {
  return sendApiError(reply, 404, ENTRY_NOT_FOUND_MESSAGE);
}

/** 선언되지 않은 Feed에 대한 404 응답. */
export function sendUndeclaredFeed(reply: FastifyReply): FastifyReply {
  return sendApiError(reply, 404, UNDECLARED_FEED_MESSAGE);
}

/** DB에 행이 없는 Feed에 대한 404 응답. */
export function sendUnregisteredFeed(reply: FastifyReply): FastifyReply {
  return sendApiError(reply, 404, UNREGISTERED_FEED_MESSAGE);
}
