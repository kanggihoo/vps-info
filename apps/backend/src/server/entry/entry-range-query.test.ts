import type { EntryRangePage } from '@trendboda/api-types';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../db/database-client.ts', () => ({ database: {}, connectionPool: {} }));

import { buildServer } from '../build-server.ts';
import { DEFAULT_ENTRY_RANGE_LIMIT, MAX_ENTRY_RANGE_LIMIT, parseEntryRangeQuery, parsePublishedQuery } from './entry-range-query.ts';

const DECLARED_FEEDS = ['geeknews', 'hn-best', 'openai-news'] as const;

describe('parseEntryRangeQuery', () => {
  it('유효한 기간·전체 Feed·기본 limit을 파싱한다', () => {
    const result = parseEntryRangeQuery(
      { from: '2026-12-08T00:00:00+09:00', to: '2026-12-09T00:00:00+09:00' },
      DECLARED_FEEDS,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.feedIds).toEqual([...DECLARED_FEEDS]);
    expect(result.value.limit).toBe(DEFAULT_ENTRY_RANGE_LIMIT);
    expect(result.value.afterId).toBeUndefined();
    expect(result.value.from.toISOString()).toBe('2026-12-07T15:00:00.000Z');
    expect(result.value.to.toISOString()).toBe('2026-12-08T15:00:00.000Z');
  });

  it('쉼표 구분 feedId(중복 제거)·limit·afterId를 파싱한다', () => {
    const result = parseEntryRangeQuery(
      {
        from: '2026-12-01T00:00:00Z',
        to: '2026-12-09T00:00:00Z',
        feedId: ' geeknews, hn-best ,geeknews ',
        limit: '50',
        afterId: '10',
      },
      DECLARED_FEEDS,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.feedIds).toEqual(['geeknews', 'hn-best']);
    expect(result.value.limit).toBe(50);
    expect(result.value.afterId).toBe(10);
  });

  it('잘못된 날짜·역전된 기간·최대 기간 초과를 거부한다', () => {
    expect(parseEntryRangeQuery({ to: '2026-12-09T00:00:00Z' }, DECLARED_FEEDS).ok).toBe(false);
    expect(parseEntryRangeQuery({ from: 'bad-date', to: '2026-12-09T00:00:00Z' }, DECLARED_FEEDS).ok).toBe(false);
    expect(parseEntryRangeQuery({ from: '2026-12-09T00:00:00Z', to: '2026-12-09T00:00:00Z' }, DECLARED_FEEDS).ok).toBe(false);
    expect(parseEntryRangeQuery({ from: '2026-12-10T00:00:00Z', to: '2026-12-09T00:00:00Z' }, DECLARED_FEEDS).ok).toBe(false);
    // 10월 1일부터 31일 뒤가 11월 1일이다.
    expect(parseEntryRangeQuery({ from: '2026-10-01T00:00:00Z', to: '2026-11-01T00:00:00Z' }, DECLARED_FEEDS).ok).toBe(true);
    expect(parseEntryRangeQuery({ from: '2026-10-01T00:00:00Z', to: '2026-11-01T00:00:00.001Z' }, DECLARED_FEEDS).ok).toBe(false);
  });

  it('잘못된 feedId·limit·afterId를 거부한다', () => {
    const base = { from: '2026-12-08T00:00:00Z', to: '2026-12-09T00:00:00Z' };
    expect(parseEntryRangeQuery({ ...base, feedId: '' }, DECLARED_FEEDS).ok).toBe(false);
    expect(parseEntryRangeQuery({ ...base, feedId: 123 }, DECLARED_FEEDS).ok).toBe(false);
    expect(parseEntryRangeQuery({ ...base, feedId: 'geeknews,unknown-feed' }, DECLARED_FEEDS).ok).toBe(false);
    expect(parseEntryRangeQuery({ ...base, limit: '0' }, DECLARED_FEEDS).ok).toBe(false);
    expect(parseEntryRangeQuery({ ...base, limit: String(MAX_ENTRY_RANGE_LIMIT + 1) }, DECLARED_FEEDS).ok).toBe(false);
    expect(parseEntryRangeQuery({ ...base, limit: 'abc' }, DECLARED_FEEDS).ok).toBe(false);
    expect(parseEntryRangeQuery({ ...base, afterId: '0' }, DECLARED_FEEDS).ok).toBe(false);
    expect(parseEntryRangeQuery({ ...base, afterId: 'bad' }, DECLARED_FEEDS).ok).toBe(false);
  });
});

describe('GET /api/entries (unit)', () => {
  it('파라미터 검증 실패 시 400을, 성공 시 listEntriesByRange 결과를 반환한다', async () => {
    const fakeList = vi.fn(async (): Promise<EntryRangePage> => ({ entries: [], nextAfterId: null }));
    const server = await buildServer({ logger: false, listEntriesByRange: fakeList });

    expect((await server.inject('/api/entries')).statusCode).toBe(400);

    const ok = await server.inject('/api/entries?from=2026-12-08T00:00:00Z&to=2026-12-09T00:00:00Z&feedId=geeknews&limit=10');
    expect(ok.statusCode).toBe(200);
    expect(ok.json<EntryRangePage>()).toEqual({ entries: [], nextAfterId: null });
    expect(fakeList).toHaveBeenCalledTimes(1);

    await server.close();
  });
});

it('게시일 조회는 단일 Feed 또는 양쪽 기간 경계, 페이지 이동에는 날짜와 id를 함께 요구한다', async () => {
  const feedId = 'geeknews';
  const range = { from: '2026-12-01', to: '2026-12-02' };
  expect(parsePublishedQuery({ feedId }, DECLARED_FEEDS)).toMatchObject({ ok: true, value: { feedIds: [feedId] } });
  expect(parsePublishedQuery(range, DECLARED_FEEDS)).toMatchObject({ ok: true, value: { from: new Date(range.from), to: new Date(range.to) } });
  expect(parsePublishedQuery({ feedId, afterId: '9', afterDate: range.from }, DECLARED_FEEDS))
    .toMatchObject({ ok: true, value: { afterId: 9, afterDate: new Date(range.from) } });
  for (const query of [{}, { feedId: 'geeknews,hn-best' }, { feedId: 'undeclared' }, { from: range.from },
    { ...range, contentStatus: 'missing' }, { feedId, afterId: 1 }, { feedId, afterDate: range.from },
    { feedId, afterId: 1, afterDate: 'bad' }, { feedId, limit: '501' }]) {
    expect(parsePublishedQuery(query, DECLARED_FEEDS).ok).toBe(false);
  }
  const server = await buildServer({ logger: false });
  expect((await server.inject('/api/published-entries?feedId=geeknews&afterId=1')).statusCode).toBe(400);
  await server.close();
});
