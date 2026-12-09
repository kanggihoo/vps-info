import type { BriefingListView, BriefingView, IngestResponse } from '@trendboda/api-types';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { connectionPool, database } from '../db/database-client.ts';
import { briefing, entry, feed, fetchAttempt } from '../db/schema.ts';
import { resetDatabase } from '../test-support/reset-database.ts';
import { buildServer } from './build-server.ts';

const TEST_TOKEN = 'tbi_test_token_aaaaaaaaaaaaaaaa';
let server: FastifyInstance;

beforeAll(async () => {
  server = await buildServer({ logger: false, ingestToken: TEST_TOKEN });
});

beforeEach(async () => {
  await resetDatabase();
  await database.insert(feed).values({ id: 'geeknews', intervalMinutes: 60 });
});

afterAll(async () => {
  await server.close();
  await connectionPool.end();
});

describe('POST /api/ingest & GET /api/briefings (DB)', () => {
  it('브리핑을 저장하고 동일 idempotencyKey 재전송 시 중복 행을 만들지 않는다', async () => {
    const headers = { authorization: `Bearer ${TEST_TOKEN}` };
    const payload = {
      schemaVersion: 1,
      idempotencyKey: 'last30days:ai-agents:2026-12-09',
      source: { workerId: 'minipc', generatedAt: '2026-12-09T06:00:00.000Z' },
      kind: 'briefing.last30days',
      payload: {
        topic: 'ai-agents',
        status: 'partial',
        title: 'AI 에이전트 30일 트렌드',
        summary: '요약입니다.',
        windowStart: '2026-11-09T00:00:00.000Z',
        windowEnd: '2026-12-09T00:00:00.000Z',
        items: [
          {
            title: '주제 1',
            summary: '설명 1',
            tags: ['agents'],
            signals: { xEngagement: 150, worthiness: 'high' },
            highlights: [{ label: 'x_article', text: '핵심 각도' }],
            links: [{ title: '글', url: 'https://example.com/a', source: 'x' }],
          },
        ],
      },
    };

    const first = await server.inject({ method: 'POST', url: '/api/ingest', headers, payload });
    expect(first.statusCode).toBe(201);
    const firstBody = first.json<IngestResponse>();
    expect(firstBody.status).toBe('accepted');

    const second = await server.inject({ method: 'POST', url: '/api/ingest', headers, payload });
    expect(second.statusCode).toBe(200);
    const secondBody = second.json<IngestResponse>();
    expect(secondBody.status).toBe('duplicate');
    expect(secondBody.briefingId).toBe(firstBody.briefingId);

    const [{ count }] = await database.select({ count: sql<number>`count(*)::int` }).from(briefing);
    expect(count).toBe(1);

    await server.inject({
      method: 'POST',
      url: '/api/ingest',
      headers,
      payload: {
        ...payload,
        idempotencyKey: 'last30days:backend:2026-12-09',
        payload: { ...payload.payload, topic: 'backend', status: 'ok', title: '백엔드 30일 트렌드' },
      },
    });

    const list = await server.inject('/api/briefings?kind=briefing.last30days&topic=ai-agents');
    expect(list.statusCode).toBe(200);
    expect(list.json<BriefingListView>().briefings).toHaveLength(1);

    const latest = await server.inject('/api/briefings/latest?kind=briefing.last30days&topic=ai-agents');
    expect(latest.statusCode).toBe(200);
    const latestBody = latest.json<BriefingView>();
    expect(latestBody.idempotencyKey).toBe('last30days:ai-agents:2026-12-09');
    expect(latestBody.topic).toBe('ai-agents');
    expect(latestBody.status).toBe('partial');
    expect(latestBody.items[0]?.signals).toEqual({ xEngagement: 150, worthiness: 'high' });
    expect(latestBody.items[0]?.highlights).toEqual([{ label: 'x_article', text: '핵심 각도' }]);
  });

  it('feed.entries 적재 시 planFetchResult와 Dedup Key로 중복 없이 저장하고 fetch_attempt를 남긴다', async () => {
    const headers = { authorization: `Bearer ${TEST_TOKEN}` };
    const payload = {
      schemaVersion: 1,
      idempotencyKey: 'feed:geeknews:2026-12-09',
      source: { workerId: 'minipc', generatedAt: '2026-12-09T06:00:00.000Z' },
      kind: 'feed.entries',
      payload: {
        feedId: 'geeknews',
        entries: [
          {
            url: 'https://example.com/news/1',
            title: '새 소식',
            externalId: 'gn-1',
            publishedAt: '2026-12-09T05:00:00.000Z',
            raw: { id: 'gn-1' },
          },
        ],
      },
    };

    const first = await server.inject({ method: 'POST', url: '/api/ingest', headers, payload });
    expect(first.statusCode).toBe(201);
    expect(first.json<IngestResponse>().insertedCount).toBe(1);

    const second = await server.inject({ method: 'POST', url: '/api/ingest', headers, payload });
    expect(second.statusCode).toBe(201);
    expect(second.json<IngestResponse>().insertedCount).toBe(0);

    const [{ entryCount }] = await database.select({ entryCount: sql<number>`count(*)::int` }).from(entry);
    const [{ attemptCount }] = await database.select({ attemptCount: sql<number>`count(*)::int` }).from(fetchAttempt);
    expect(entryCount).toBe(1);
    expect(attemptCount).toBe(2);
  });
});
