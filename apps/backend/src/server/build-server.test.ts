import { Writable } from 'node:stream';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { RequestTracing } from './request-tracing.ts';
import { PINO_LOGGER_OPTIONS } from '../shared/logger.ts';

describe('PINO_LOGGER_OPTIONS', () => {
  it('요청 로그의 level을 숫자가 아니라 이름으로 쓴다', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(...String(chunk).trim().split('\n'));
        callback();
      },
    });
    const logController = new RequestTracing();
    const server = Fastify({
      logger: { ...PINO_LOGGER_OPTIONS, stream },
      logController,
    });
    logController.register(server);
    server.get('/api/health', async () => ({ status: 'ok' }));
    server.get('/ping', async (request) => {
      request.log.info({ headers: request.headers }, 'ping');
      return { ok: true };
    });

    await server.inject({ method: 'GET', url: '/api/health' });
    await server.inject({ method: 'GET', url: '/ping', headers: { authorization: 'Bearer secret', cookie: 'sid=123' } });
    await server.close();

    const records = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(records.length).toBeGreaterThan(0);
    expect(records.every((record) => record.level === 'info')).toBe(true);
    const joined = lines.join('\n');
    expect(joined).not.toContain('/api/health');
    expect(joined).not.toContain('Bearer secret');
    expect(joined).not.toContain('sid=123');
  });
});
