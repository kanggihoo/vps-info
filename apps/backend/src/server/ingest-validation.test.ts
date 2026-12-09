import { describe, expect, it } from 'vitest';
import { isBriefingKind, parseIngestRequest } from './ingest-validation.ts';

function validBriefingEnvelope(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    idempotencyKey: 'daily:2026-12-09',
    source: { workerId: 'minipc', generatedAt: '2026-12-09T06:00:00+09:00' },
    kind: 'briefing.daily',
    payload: {
      title: '오늘의 브리핑',
      summary: '핵심 요약입니다.',
      windowStart: '2026-12-08T06:00:00+09:00',
      windowEnd: null,
      items: [
        {
          title: 'AI 에이전트 동향',
          summary: '주요 릴리스가 있었습니다.',
          tags: ['ai', 'agent'],
          links: [{ title: '원문', url: 'https://example.com/post/1', entryId: 42 }],
          extra: { score: 100 },
        },
      ],
      extra: { model: 'claude' },
    },
    ...overrides,
  };
}

describe('isBriefingKind', () => {
  it('지원하는 브리핑 종류만 true를 반환한다', () => {
    expect(isBriefingKind('briefing.daily')).toBe(true);
    expect(isBriefingKind('briefing.last30days')).toBe(true);
    expect(isBriefingKind('feed.entries')).toBe(false);
    expect(isBriefingKind(123)).toBe(false);
  });
});

describe('parseIngestRequest', () => {
  it('유효한 briefing.daily와 briefing.last30days 요청을 통과시킨다', () => {
    const daily = parseIngestRequest(validBriefingEnvelope());
    expect(daily.ok).toBe(true);

    const last30 = parseIngestRequest(
      validBriefingEnvelope({
        kind: 'briefing.last30days',
        payload: {
          ...validBriefingEnvelope().payload,
          topic: 'ai-agents',
          status: 'partial',
          items: [
            {
              title: '트렌드',
              summary: '요약',
              signals: { xEngagement: 420, worthiness: 'high' },
              highlights: [{ label: 'podcast', text: '핵심 포인트' }],
              links: [{ title: 'X', url: 'https://x.com/example/1', source: 'x' }],
            },
          ],
        },
      }),
    );
    expect(last30.ok).toBe(true);
  });

  it('유효한 feed.entries 요청을 통과시킨다', () => {
    const result = parseIngestRequest({
      schemaVersion: 1,
      idempotencyKey: 'x:2026-12-09',
      source: { workerId: 'minipc', generatedAt: '2026-12-09T06:00:00Z' },
      kind: 'feed.entries',
      payload: {
        feedId: 'geeknews',
        entries: [
          {
            url: 'https://example.com/1',
            title: '제목',
            externalId: 'ext-1',
            publishedAt: '2026-12-09T05:00:00Z',
            author: '작성자',
            summary: '요약',
            extra: { topic: 'x' },
            metrics: { score: 10 },
            raw: { id: 'ext-1' },
          },
        ],
      },
    });
    expect(result.ok).toBe(true);
  });

  it('Envelope 필수 필드나 형식이 잘못되면 실패한다', () => {
    expect(parseIngestRequest(null).ok).toBe(false);
    expect(parseIngestRequest([]).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ schemaVersion: 2 })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ idempotencyKey: '' })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ idempotencyKey: 'a'.repeat(201) })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ source: null })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ source: { workerId: '', generatedAt: '2026-12-09T06:00:00Z' } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ source: { workerId: 'minipc', generatedAt: 'not-a-date' } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ kind: 'unknown.kind' })).ok).toBe(false);
  });

  it('briefing payload 내부 필드가 잘못되면 실패한다', () => {
    expect(parseIngestRequest(validBriefingEnvelope({ payload: 'bad' })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ payload: { title: '' } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ payload: { ...validBriefingEnvelope().payload, windowStart: 'bad' } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ payload: { ...validBriefingEnvelope().payload, items: 'not-array' } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ payload: { ...validBriefingEnvelope().payload, items: ['bad'] } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ payload: { ...validBriefingEnvelope().payload, items: [{ title: 't', summary: 's', tags: [''], links: [] }] } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ payload: { ...validBriefingEnvelope().payload, items: [{ title: 't', summary: 's', links: 'bad' }] } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ payload: { ...validBriefingEnvelope().payload, items: [{ title: 't', summary: 's', links: [{ title: 'l', url: 'ftp://example.com' }] }] } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ payload: { ...validBriefingEnvelope().payload, items: [{ title: 't', summary: 's', links: [{ title: 'l', url: 'not-url' }] }] } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ payload: { ...validBriefingEnvelope().payload, items: [{ title: 't', summary: 's', links: [{ title: 'l', url: 'https://example.com', entryId: '1' }] }] } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ payload: { ...validBriefingEnvelope().payload, extra: [] } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ payload: { ...validBriefingEnvelope().payload, topic: '' } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ payload: { ...validBriefingEnvelope().payload, status: 'bad' } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ payload: { ...validBriefingEnvelope().payload, items: [{ title: 't', summary: 's', signals: { bad: Number.POSITIVE_INFINITY }, links: [] }] } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ payload: { ...validBriefingEnvelope().payload, items: [{ title: 't', summary: 's', signals: { bad: {} }, links: [] }] } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ payload: { ...validBriefingEnvelope().payload, items: [{ title: 't', summary: 's', highlights: 'bad', links: [] }] } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ payload: { ...validBriefingEnvelope().payload, items: [{ title: 't', summary: 's', highlights: [{ label: '', text: 'x' }], links: [] }] } })).ok).toBe(false);
    expect(parseIngestRequest(validBriefingEnvelope({ payload: { ...validBriefingEnvelope().payload, items: [{ title: 't', summary: 's', links: [{ title: 'l', url: 'https://x.com', source: '' }] }] } })).ok).toBe(false);
  });

  it('feed.entries payload 내부 필드가 잘못되면 실패한다', () => {
    const base = {
      schemaVersion: 1,
      idempotencyKey: 'x:1',
      source: { workerId: 'minipc', generatedAt: '2026-12-09T06:00:00Z' },
      kind: 'feed.entries',
    };
    expect(parseIngestRequest({ ...base, payload: null }).ok).toBe(false);
    expect(parseIngestRequest({ ...base, payload: { feedId: '', entries: [] } }).ok).toBe(false);
    expect(parseIngestRequest({ ...base, payload: { feedId: 'geeknews', entries: 'bad' } }).ok).toBe(false);
    expect(parseIngestRequest({ ...base, payload: { feedId: 'geeknews', entries: [null] } }).ok).toBe(false);
    expect(parseIngestRequest({ ...base, payload: { feedId: 'geeknews', entries: [{ url: 'https://example.com', title: 't' }] } }).ok).toBe(false);
    expect(parseIngestRequest({ ...base, payload: { feedId: 'geeknews', entries: [{ url: 'https://example.com', title: 't', raw: {}, author: 123 }] } }).ok).toBe(false);
    expect(parseIngestRequest({ ...base, payload: { feedId: 'geeknews', entries: [{ url: 'https://example.com', title: 't', raw: {}, publishedAt: 'bad' }] } }).ok).toBe(false);
    expect(parseIngestRequest({ ...base, payload: { feedId: 'geeknews', entries: [{ url: 'https://example.com', title: 't', raw: {}, metrics: [] }] } }).ok).toBe(false);
  });
});
