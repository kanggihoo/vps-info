/**
 * 서버 전체의 Fastify 오류 처리기. 바깥 서비스 실패(원문 가져오기, DeepL 번역)를 502 `ApiErrorBody`로 바꾼다.
 * 그 밖의 오류(스키마 검증 400, 본문 크기 413, DB 오류 500 등)는 다시 던져 Fastify 기본 처리기에 맡긴다.
 */
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { TranslationFailure } from './entry/deepl-translator.ts';
import { ReaderFailure } from '@trendboda/reader/original-page';
import { sendApiError } from './error-reply.ts';

/**
 * `server.setErrorHandler`에 넘긴다. 라우트가 `ReaderFailure`·`TranslationFailure`를 던지면 warn 로그를 남기고
 * 502와 실패 이유를 돌려준다. 실패는 바깥 서비스 탓이라 요청 오류(error)가 아닌 warn으로 남긴다.
 *
 * @throws 처리 대상이 아닌 오류는 그대로 다시 던진다. Fastify가 상위(기본) 처리기로 넘겨 로그와 상태 코드를 그대로 정한다.
 */
export async function handleRouteError(error: FastifyError | Error, request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> {
  if (error instanceof ReaderFailure || error instanceof TranslationFailure) {
    request.log.warn({ params: request.params, reason: error.reason }, error.message);
    return sendApiError(reply, 502, error.message, error.reason);
  }
  throw error;
}
