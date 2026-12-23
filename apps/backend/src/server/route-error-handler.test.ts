import { Writable } from 'node:stream';
import Fastify, { type FastifyInstance } from 'fastify';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TranslationFailure } from './entry/deepl-translator.ts';
import { ReaderFailure } from '@trendboda/reader/original-page';
import { handleRouteError } from './route-error-handler.ts';

type LogLine = { level: number; msg: string; params?: unknown; reason?: string };

let server: FastifyInstance;
/** 서버가 남긴 JSON 로그 줄. 처리기가 남기는 로그 수준과 필드를 확인한다. */
let logLines: LogLine[] = [];
const logStream = new Writable({
  write(chunk: Buffer, _encoding, callback) {
    logLines.push(JSON.parse(chunk.toString()) as LogLine);
    callback();
  },
});
const WARN = 40;
const ERROR = 50;

beforeEach(() => {
  logLines = [];
});

beforeAll(async () => {
  server = Fastify({ logger: { level: 'warn', stream: logStream } });
  server.setErrorHandler(handleRouteError);
  // 전역 처리기는 plugin(라우트 묶음)에도 물려받아야 한다.
  await server.register(async (routes) => {
    routes.get<{ Params: { entryId: string } }>('/reader/:entryId', async () => {
      throw new ReaderFailure('upstream-status', '원문 서버가 403을 돌려줬습니다', 403);
    });
    routes.get('/translation', async () => {
      throw new TranslationFailure('translation-quota', 'DeepL 월 한도를 넘었습니다');
    });
    routes.get('/database', async () => {
      throw new Error('connection refused');
    });
    routes.post('/schema', { schema: { body: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } } } }, async () => ({ ok: true }));
    routes.post('/limited', { bodyLimit: 10 }, async () => ({ ok: true }));
  });
});

describe('handleRouteError 바깥 서비스 실패', () => {
  it('ReaderFailure는 warn 로그를 남기고 502와 실패 이유를 준다', async () => {
    const response = await server.inject({ method: 'GET', url: '/reader/7' });
    expect(response.statusCode).toBe(502);
    expect(response.json()).toEqual({ message: '원문 서버가 403을 돌려줬습니다', reason: 'upstream-status' });
    expect(logLines).toMatchObject([{ level: WARN, msg: '원문 서버가 403을 돌려줬습니다', params: { entryId: '7' }, reason: 'upstream-status' }]);
  });

  it('TranslationFailure는 warn 로그를 남기고 502와 실패 이유를 준다', async () => {
    const response = await server.inject({ method: 'GET', url: '/translation' });
    expect(response.statusCode).toBe(502);
    expect(response.json()).toEqual({ message: 'DeepL 월 한도를 넘었습니다', reason: 'translation-quota' });
    expect(logLines).toMatchObject([{ level: WARN, msg: 'DeepL 월 한도를 넘었습니다', reason: 'translation-quota' }]);
  });
});

describe('handleRouteError 처리 대상이 아닌 오류', () => {
  it('일반 오류는 Fastify 기본 처리기가 500으로 응답하고 error 로그를 남긴다', async () => {
    const response = await server.inject({ method: 'GET', url: '/database' });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({ statusCode: 500, error: 'Internal Server Error', message: 'connection refused' });
    expect(logLines.filter((line) => line.level === ERROR)).toHaveLength(1);
  });

  it('스키마 검증 실패는 기본 처리기의 400 응답 그대로다', async () => {
    const response = await server.inject({ method: 'POST', url: '/schema', payload: {} });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ statusCode: 400, code: 'FST_ERR_VALIDATION', error: 'Bad Request' });
  });

  it('본문 크기 초과는 기본 처리기의 413 응답 그대로다', async () => {
    const response = await server.inject({ method: 'POST', url: '/limited', payload: { name: 'x'.repeat(100) } });
    expect(response.statusCode).toBe(413);
    expect(response.json()).toMatchObject({ statusCode: 413, code: 'FST_ERR_CTP_BODY_TOO_LARGE' });
  });
});
