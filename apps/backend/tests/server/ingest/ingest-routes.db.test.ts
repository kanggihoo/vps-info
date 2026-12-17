import type { BriefingKind, BriefingListView, BriefingView, IngestResponse } from '@trendboda/api-types';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { connectionPool, database } from '../../../src/db/database-client.ts';
import { briefing, entry, feed, fetchAttempt } from '../../../src/db/schema.ts';
import { resetDatabase } from '../../../src/test-support/reset-database.ts';
import { buildServer } from '../../../src/server/build-server.ts';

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
        title: 'AI 에이전트 30일 트렌드',
        summary: '요약입니다.',
        windowStart: '2026-11-09T00:00:00.000Z',
        windowEnd: '2026-12-09T00:00:00.000Z',
        items: [{ title: '주제 1', summary: '설명 1', tags: ['agents'], links: [{ title: '글', url: 'https://example.com/a' }] }],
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

    const list = await server.inject('/api/briefings?kind=briefing.last30days');
    expect(list.statusCode).toBe(200);
    expect(list.json<BriefingListView>().briefings).toHaveLength(1);

    const latest = await server.inject('/api/briefings/latest');
    expect(latest.statusCode).toBe(200);
    expect(latest.json<BriefingView>().idempotencyKey).toBe('last30days:ai-agents:2026-12-09');
  });

  it('브리핑 목록과 최신 브리핑은 kind로 거르고 만든 시각이 늦은 것부터 준다', async () => {
    const row = (kind: BriefingKind, day: string) => ({ idempotencyKey: `${kind}:${day}`, kind, workerId: 'minipc', generatedAt: new Date(`2026-12-${day}T00:00:00Z`), title: day, summary: '요약', items: [] });
    // 저장한 순서(id)와 만든 시각의 순서를 다르게 둔다.
    await database.insert(briefing).values([row('briefing.daily', '09'), row('briefing.daily', '07'), row('briefing.last30days', '10')]);
    const listKeys = async (query: string) => (await server.inject(`/api/briefings${query}`)).json<BriefingListView>().briefings.map((item) => item.idempotencyKey);
    const latestKey = async (query: string) => (await server.inject(`/api/briefings/latest${query}`)).json<BriefingView>().idempotencyKey;

    expect(await listKeys('')).toEqual(['briefing.last30days:10', 'briefing.daily:09', 'briefing.daily:07']);
    expect(await listKeys('?kind=briefing.daily')).toEqual(['briefing.daily:09', 'briefing.daily:07']);
    expect(await latestKey('')).toBe('briefing.last30days:10');
    expect(await latestKey('?kind=briefing.daily')).toBe('briefing.daily:09');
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
            author: '작성자',
            summary: '요약',
            extra: { commentsUrl: 'https://example.com/news/1#comments' },
            metrics: { score: 12 },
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

    const [stored] = await database.select().from(entry);
    expect(stored).toMatchObject({
      feedId: 'geeknews',
      dedupKey: 'ext:gn-1',
      url: 'https://example.com/news/1',
      title: '새 소식',
      publishedAt: new Date('2026-12-09T05:00:00.000Z'),
      author: '작성자',
      summary: '요약',
      extra: { commentsUrl: 'https://example.com/news/1#comments', score: 12 },
      raw: { id: 'gn-1' },
    });

    const [{ entryCount }] = await database.select({ entryCount: sql<number>`count(*)::int` }).from(entry);
    const [{ attemptCount }] = await database.select({ attemptCount: sql<number>`count(*)::int` }).from(fetchAttempt);
    expect(entryCount).toBe(1);
    expect(attemptCount).toBe(2);
  });
});
