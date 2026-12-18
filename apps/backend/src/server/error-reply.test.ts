import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import {
  ENTRY_NOT_FOUND_MESSAGE,
  sendApiError,
  sendEntryNotFound,
  sendUndeclaredFeed,
  sendUnregisteredFeed,
  UNDECLARED_FEED_MESSAGE,
  UNREGISTERED_FEED_MESSAGE,
} from './error-reply.ts';

const server = Fastify();
server.get('/with-reason', async (_request, reply) => sendApiError(reply, 503, '키가 없습니다', 'translation-disabled'));
server.get('/without-reason', async (_request, reply) => sendApiError(reply, 409, '충돌입니다'));
server.get('/entry', async (_request, reply) => sendEntryNotFound(reply));
server.get('/undeclared-feed', async (_request, reply) => sendUndeclaredFeed(reply));
server.get('/unregistered-feed', async (_request, reply) => sendUnregisteredFeed(reply));


describe('sendApiError', () => {
  it('reason이 있으면 상태 코드와 message·reason을 보낸다', async () => {
    const response = await server.inject({ method: 'GET', url: '/with-reason' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ message: '키가 없습니다', reason: 'translation-disabled' });
  });

  it('reason이 없으면 본문에 reason 키를 넣지 않는다', async () => {
    const response = await server.inject({ method: 'GET', url: '/without-reason' });
    expect(response.statusCode).toBe(409);
    expect(Object.keys(response.json())).toEqual(['message']);
  });
});

describe('공통 404 응답', () => {
  it.each([
    ['/entry', ENTRY_NOT_FOUND_MESSAGE],
    ['/undeclared-feed', UNDECLARED_FEED_MESSAGE],
    ['/unregistered-feed', UNREGISTERED_FEED_MESSAGE],
  ])('%s는 404와 기존 문구를 보낸다', async (url, message) => {
    const response = await server.inject({ method: 'GET', url });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({ message });
  });

  it('기존 API가 보내던 문구를 그대로 쓴다', () => {
    expect([ENTRY_NOT_FOUND_MESSAGE, UNDECLARED_FEED_MESSAGE, UNREGISTERED_FEED_MESSAGE])
      .toEqual(['Entry가 없습니다', '없는 Feed입니다.', '등록되지 않은 Feed입니다.']);
  });
});
