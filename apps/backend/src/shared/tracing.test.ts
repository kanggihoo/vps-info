/** 실제 OTLP HTTP 페이로드로 Trace 전파, 요청 간 격리, 민감 정보 제외와 종료 시 전송을 검증한다. */
import { createServer } from 'node:http';
import { once } from 'node:events';
import { Writable } from 'node:stream';
import { context, propagation, trace } from '@opentelemetry/api';
import Fastify, { type FastifyBaseLogger } from 'fastify';
import { expect, it, vi } from 'vitest';
import { fetchCollectorResource } from '../collector/collector-fetch.ts';
import { RequestTracing } from '../server/request-tracing.ts';
import { createLogger } from './logger.ts';
import { startTracing } from './start-tracing.ts';
import { traceFields, traceHttp, traceWork } from './tracing.ts';

type ExportedSpan = { traceId: string; spanId: string; parentSpanId?: string; name: string; status: { code?: number } };
type Payload = { resourceSpans: { scopeSpans: { spans: ExportedSpan[] }[] }[] };

it('전송 주소가 비어 있으면 로컬에서는 계측을 시작하지 않는다', () => {
  expect(startTracing('app', '')).toBeUndefined();
  expect(traceFields()).toEqual({});
});

it('nginx와 요청·로그를 연결하고 내부 호출만 전파한다. 수집 작업과 DB 오류는 별도 trace에 남긴다', async () => {
  const batches: string[] = [];
  const received: Record<string, string | string[] | undefined> = {};
  const receiver = createServer((request, response) => {
    if (request.url !== '/v1/traces') {
      received[request.url!] = request.headers.traceparent;
      response.writeHead(request.url === '/models' ? 200 : 503).end('{}');
      return;
    }
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk: string) => { body += chunk; });
    request.on('end', () => {
      batches.push(body);
      response.setHeader('content-type', 'application/json').end('{}');
    });
  });
  receiver.listen(0, '127.0.0.1');
  await once(receiver, 'listening');
  const address = receiver.address();
  if (!address || typeof address === 'string') throw new Error('OTLP 테스트 서버를 열지 못했습니다.');
  const base = `http://127.0.0.1:${address.port}`;
  const stop = startTracing('app', `${base}/v1/traces`);
  const lines: string[] = [];
  const loggerInstance: FastifyBaseLogger = createLogger(new Writable({
    write(chunk, _encoding, done) { lines.push(String(chunk)); done(); },
  }));
  const logController = new RequestTracing();
  const server = Fastify({ logController, loggerInstance });
  logController.register(server);
  const parent = 'a'.repeat(16);
  const first = '1'.repeat(32);
  const second = '2'.repeat(32);
  const unsampled = '3'.repeat(32);
  try {
    for (const field of ['HOST', 'DB', 'USER', 'PASSWORD']) vi.stubEnv(`POSTGRES_${field}`, 'private-test');
    const { makeLlmRequester } = await import('../server/conversation-routes.ts');
    const requestLlm = makeLlmRequester(base)!;
    server.post('/api/items/:id', async (request, reply) => {
      const { id } = request.params as { id: string };
      if (id === '1') await (await requestLlm('/models')).text();
      request.log.info({ id }, 'handler');
      return reply.code(id === '2' ? 502 : 200).send(traceFields());
    });
    server.get('/api/health', async () => traceFields());
    const results = await Promise.all([first, second, unsampled].map((id, index) => server.inject({
      method: 'POST', url: `/api/items/${index + 1}?query=private-test`,
      headers: { traceparent: `00-${id}-${parent}-${index === 2 ? '00' : '01'}` }, payload: { text: 'private-test' },
    })));
    expect(results.map((result) => result.statusCode)).toEqual([200, 502, 200]);
    expect(results.map((result) => result.json().trace_id)).toEqual([first, second, unsampled]);
    expect((await server.inject('/api/health')).json()).toEqual({});
    expect((await server.inject({
      method: 'POST', url: '/api/items/probe', headers: { 'user-agent': 'Blackbox Exporter' },
    })).json()).toEqual({});
    expect(traceFields()).toEqual({});
    const { default: pg } = await import('pg');
    const client = new pg.Client({ database: 'private-test' });
    await client.end();
    await traceWork('feed.fetch', {}, async () => {
      const response = await fetchCollectorResource(`${base}/private-test`);
      expect(response.status).toBe(503);
      await response.text();
      await expect(client.query("SELECT 'private-test'")).rejects.toThrow();
      await expect(traceHttp(new URL(base), 'POST', async () => { throw new Error('private-test'); })).rejects.toThrow('private-test');
    });
  } finally {
    await server.close();
    await stop?.();
    receiver.close();
    vi.unstubAllEnvs();
    trace.disable();
    propagation.disable();
    context.disable();
  }

  const spans = batches.flatMap((batch) => (JSON.parse(batch) as Payload).resourceSpans.flatMap(
    (resource) => resource.scopeSpans.flatMap((scope) => scope.spans)));
  const requests = spans.filter((span) => span.name === 'POST /api/items/:id');
  expect(requests).toHaveLength(2);
  expect(requests.find((span) => span.traceId === second)?.status.code).toBe(2);
  const logs = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
  for (const request of requests) {
    expect(request.parentSpanId).toBe(parent);
    const matching = logs.filter((record) => record.trace_id === request.traceId && record.span_id === request.spanId);
    expect(matching.map((record) => record.msg)).toEqual(['incoming request', 'handler', 'request completed']);
  }
  const completed = logs.filter((record) => record.event === 'api.request');
  expect(completed).toHaveLength(3);
  expect(completed.find((record) => record.trace_id === second)).toMatchObject({
    method: 'POST', route: '/api/items/:id', statusCode: 502, durationMs: expect.any(Number),
  });
  expect(JSON.stringify(completed)).not.toContain('private-test');
  const app = requests.find((span) => span.traceId === first)!;
  expect(app.status.code ?? 0).toBe(0);
  const internal = spans.find((span) => span.parentSpanId === app.spanId)!;
  expect(received['/models']).toBe(`00-${first}-${internal.spanId}-01`);
  expect(received['/private-test']).toBeUndefined();
  const job = spans.find((span) => span.name === 'feed.fetch')!;
  expect(job.parentSpanId).toBeFalsy();
  const children = spans.filter((span) => span.parentSpanId === job.spanId);
  expect(children.map((span) => span.name).sort()).toEqual(['GET 127.0.0.1', 'POST 127.0.0.1', 'PostgreSQL SELECT']);
  expect(children.every((span) => span.status.code === 2 && span.traceId === job.traceId)).toBe(true);
  expect(spans).toHaveLength(7);
  expect(batches.join('')).not.toContain('private-test');
});
