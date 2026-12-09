import type { BriefingListView, BriefingView, IngestResponse } from '@trendboda/api-types';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../db/database-client.ts', () => ({ database: {}, connectionPool: {} }));

import { buildServer } from './build-server.ts';
import type { IngestStore } from './ingest-routes.ts';

const TEST_TOKEN = 'tbi_test_token_aaaaaaaaaaaaaaaa';

function makeBriefingPayload(idempotencyKey = 'daily:2026-12-09') {
  return {
    schemaVersion: 1,
    idempotencyKey,
    source: { workerId: 'minipc', generatedAt: '2026-12-09T06:00:00.000Z' },
    kind: 'briefing.daily',
    payload: {
      title: '일일 브리핑',
      summary: '요약 내용',
      windowStart: null,
      windowEnd: null,
      items: [{ title: '항목', summary: '설명', links: [{ title: '링크', url: 'https://example.com/1' }] }],
    },
  };
}

function makeFakeStore(overrides: Partial<IngestStore> = {}): IngestStore {
  const saved = new Map<string, BriefingView>();
  let nextId = 1;
  return {
    async saveBriefing(input) {
      const existing = saved.get(input.idempotencyKey);
      if (existing) return { status: 'duplicate', briefingId: existing.id };
      const id = nextId++;
      saved.set(input.idempotencyKey, {
        id,
        kind: input.kind,
        topic: input.payload.topic ?? null,
        status: input.payload.status ?? 'ok',
        idempotencyKey: input.idempotencyKey,
        workerId: input.source.workerId,
        generatedAt: input.source.generatedAt,
        receivedAt: '2026-12-09T06:01:00.000Z',
        title: input.payload.title,
        summary: input.payload.summary,
        windowStart: input.payload.windowStart,
        windowEnd: input.payload.windowEnd,
        items: input.payload.items,
        extra: input.payload.extra ?? null,
      });
      return { status: 'accepted', briefingId: id };
    },
    async listBriefings({ kind, topic, limit }) {
      return [...saved.values()]
        .filter((item) => (!kind || item.kind === kind) && (!topic || item.topic === topic))
        .reverse()
        .slice(0, limit);
    },
    async getLatestBriefing({ kind, topic }) {
      return [...saved.values()].filter((item) => (!kind || item.kind === kind) && (!topic || item.topic === topic)).at(-1) ?? null;
    },
    async ingestFeedEntries() {
      return { status: 'success', inserted: 2 };
    },
    ...overrides,
  };
}

describe('POST /api/ingest (unit)', () => {
  it('토큰이 설정되지 않으면 503으로 닫힌다', async () => {
    const server = await buildServer({ logger: false, ingestToken: null, ingestStore: makeFakeStore() });
    const response = await server.inject({ method: 'POST', url: '/api/ingest', payload: makeBriefingPayload() });
    expect(response.statusCode).toBe(503);
    await server.close();
  });

  it('인증 실패 시 401을 반환한다', async () => {
    const server = await buildServer({ logger: false, ingestToken: TEST_TOKEN, ingestStore: makeFakeStore() });
    const response = await server.inject({
      method: 'POST',
      url: '/api/ingest',
      headers: { authorization: 'Bearer tbi_wrong_token_aaaaaaaaaaaaaaaa' },
      payload: makeBriefingPayload(),
    });
    expect(response.statusCode).toBe(401);
    await server.close();
  });

  it('잘못된 본문이면 400을 반환한다', async () => {
    const server = await buildServer({ logger: false, ingestToken: TEST_TOKEN, ingestStore: makeFakeStore() });
    const response = await server.inject({
      method: 'POST',
      url: '/api/ingest',
      headers: { authorization: `Bearer ${TEST_TOKEN}` },
      payload: { schemaVersion: 99 },
    });
    expect(response.statusCode).toBe(400);
    await server.close();
  });

  it('브리핑 첫 적재는 201, 동일 idempotencyKey 재전송은 200 duplicate를 반환한다', async () => {
    const server = await buildServer({ logger: false, ingestToken: TEST_TOKEN, ingestStore: makeFakeStore() });
    const headers = { authorization: `Bearer ${TEST_TOKEN}` };

    const first = await server.inject({ method: 'POST', url: '/api/ingest', headers, payload: makeBriefingPayload() });
    expect(first.statusCode).toBe(201);
    expect(first.json<IngestResponse>()).toEqual({
      status: 'accepted',
      idempotencyKey: 'daily:2026-12-09',
      kind: 'briefing.daily',
      briefingId: 1,
    });

    const second = await server.inject({ method: 'POST', url: '/api/ingest', headers, payload: makeBriefingPayload() });
    expect(second.statusCode).toBe(200);
    expect(second.json<IngestResponse>()).toEqual({
      status: 'duplicate',
      idempotencyKey: 'daily:2026-12-09',
      kind: 'briefing.daily',
      briefingId: 1,
    });

    await server.close();
  });

  it('feed.entries 결과를 상태 코드에 맞게 매핑한다 (201, 404, 409, 422)', async () => {
    const feedPayload = {
      schemaVersion: 1,
      idempotencyKey: 'feed:geeknews:1',
      source: { workerId: 'minipc', generatedAt: '2026-12-09T06:00:00Z' },
      kind: 'feed.entries',
      payload: {
        feedId: 'geeknews',
        entries: [{ url: 'https://example.com/1', title: '글', publishedAt: '2026-12-09T05:00:00Z', raw: { id: 1 } }],
      },
    };
    const headers = { authorization: `Bearer ${TEST_TOKEN}` };

    const okServer = await buildServer({ logger: false, ingestToken: TEST_TOKEN, ingestStore: makeFakeStore() });
    const ok = await okServer.inject({ method: 'POST', url: '/api/ingest', headers, payload: feedPayload });
    expect(ok.statusCode).toBe(201);
    expect(ok.json<IngestResponse>().insertedCount).toBe(2);
    await okServer.close();

    const notFoundServer = await buildServer({
      logger: false,
      ingestToken: TEST_TOKEN,
      ingestStore: makeFakeStore({ ingestFeedEntries: async () => 'not-found' }),
    });
    expect((await notFoundServer.inject({ method: 'POST', url: '/api/ingest', headers, payload: feedPayload })).statusCode).toBe(404);
    await notFoundServer.close();

    const skippedServer = await buildServer({
      logger: false,
      ingestToken: TEST_TOKEN,
      ingestStore: makeFakeStore({ ingestFeedEntries: async () => ({ status: 'skipped' }) }),
    });
    expect((await skippedServer.inject({ method: 'POST', url: '/api/ingest', headers, payload: feedPayload })).statusCode).toBe(409);
    await skippedServer.close();

    const failedServer = await buildServer({
      logger: false,
      ingestToken: TEST_TOKEN,
      ingestStore: makeFakeStore({ ingestFeedEntries: async () => ({ status: 'failed' }) }),
    });
    expect((await failedServer.inject({ method: 'POST', url: '/api/ingest', headers, payload: feedPayload })).statusCode).toBe(422);
    await failedServer.close();
  });
});

describe('GET /api/briefings & /api/briefings/latest (unit)', () => {
  it('저장된 브리핑 목록과 최신 브리핑을 조회하고 잘못된 쿼리를 거부한다', async () => {
    const server = await buildServer({ logger: false, ingestToken: TEST_TOKEN, ingestStore: makeFakeStore() });

    expect((await server.inject('/api/briefings/latest')).statusCode).toBe(404);
    expect((await server.inject('/api/briefings?kind=invalid')).statusCode).toBe(400);
    expect((await server.inject('/api/briefings?topic=')).statusCode).toBe(400);
    expect((await server.inject('/api/briefings?limit=0')).statusCode).toBe(400);
    expect((await server.inject('/api/briefings?limit=abc')).statusCode).toBe(400);
    expect((await server.inject('/api/briefings/latest?kind=invalid')).statusCode).toBe(400);
    expect((await server.inject('/api/briefings/latest?topic=')).statusCode).toBe(400);

    await server.inject({
      method: 'POST',
      url: '/api/ingest',
      headers: { authorization: `Bearer ${TEST_TOKEN}` },
      payload: {
        ...makeBriefingPayload('last30:ai:2026-12-09'),
        kind: 'briefing.last30days',
        payload: { ...makeBriefingPayload().payload, topic: 'ai-agents', status: 'partial' },
      },
    });

    const byTopic = await server.inject('/api/briefings?kind=briefing.last30days&topic=ai-agents&limit=5');
    expect(byTopic.statusCode).toBe(200);
    expect(byTopic.json<BriefingListView>().briefings[0]?.status).toBe('partial');

    const latestByTopic = await server.inject('/api/briefings/latest?kind=briefing.last30days&topic=ai-agents');
    expect(latestByTopic.statusCode).toBe(200);
    expect(latestByTopic.json<BriefingView>().topic).toBe('ai-agents');

    await server.inject({
      method: 'POST',
      url: '/api/ingest',
      headers: { authorization: `Bearer ${TEST_TOKEN}` },
      payload: makeBriefingPayload('daily:2026-12-09'),
    });

    const list = await server.inject('/api/briefings?kind=briefing.daily&limit=5');
    expect(list.statusCode).toBe(200);
    expect(list.json<BriefingListView>().briefings).toHaveLength(1);

    const latest = await server.inject('/api/briefings/latest?kind=briefing.daily');
    expect(latest.statusCode).toBe(200);
    expect(latest.json<BriefingView>().idempotencyKey).toBe('daily:2026-12-09');

    await server.close();
  });
});
