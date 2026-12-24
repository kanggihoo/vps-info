import { describe, expect, it } from 'vitest';
import type { FeedDefinition } from '../feed-definitions.ts';
import { planFetchResult, resolveRankLimit } from './fetch-result-plan.ts';
import type { EntryDraft } from './entry-draft.ts';

const draft = (externalId: string, publishedAt?: string, rest: Partial<EntryDraft> = {}): EntryDraft => ({
  url: `https://example.com/${externalId}`,
  title: `글 ${externalId}`,
  externalId,
  publishedAt: publishedAt === undefined ? undefined : new Date(publishedAt),
  raw: { externalId },
  ...rest,
});

const standardSettings = { rankLimit: undefined, allowEmpty: undefined, publishedSince: undefined };

describe('resolveRankLimit (ADR-0009)', () => {
  const standard: FeedDefinition = { id: 's', title: 's', handler: 'rss', params: { url: 'https://example.com/rss' }, intervalMinutes: 30 };
  const ranked: FeedDefinition = { id: 'r', title: 'r', handler: 'hackernews', params: { section: 'best' }, intervalMinutes: 30, kind: 'ranked', rankLimit: 100 };

  it('Standard Feed는 순위 수가 없다', () => {
    expect(resolveRankLimit(standard, 50)).toBeUndefined();
  });

  it('Ranked Feed는 DB 값을 우선하고, 없으면 선언 값을 쓴다', () => {
    expect(resolveRankLimit(ranked, 20)).toBe(20);
    expect(resolveRankLimit(ranked, null)).toBe(100);
  });
});

describe('planFetchResult 0건 판정 (ADR-0005)', () => {
  it('0건이면 실패다', () => {
    expect(() => planFetchResult([], standardSettings)).toThrow('0건');
  });

  it('allowEmpty인 Feed는 0건도 계획을 돌려준다', () => {
    expect(planFetchResult([], { ...standardSettings, allowEmpty: true })).toEqual({ entries: [], rankSnapshot: null });
  });

  it('게시일 하한으로 모두 걸러져 0건이 되는 것은 실패가 아니다(0건 판정이 필터보다 먼저다)', () => {
    const plan = planFetchResult([draft('old', '2015-06-01T00:00:00Z')], { ...standardSettings, publishedSince: '2026-01-01' });
    expect(plan.entries).toEqual([]);
  });

  it('Handler가 0건을 돌려주면 하한이 있어도 실패다', () => {
    expect(() => planFetchResult([], { ...standardSettings, publishedSince: '2026-01-01' })).toThrow('0건');
  });

  it('순위 수보다 많이 받은 목록은 자른 뒤 판정한다', () => {
    const plan = planFetchResult([draft('a'), draft('b'), draft('c')], { ...standardSettings, rankLimit: 2 });
    expect(plan.entries.map((entry) => entry.dedupKey)).toEqual(['ext:a', 'ext:b']);
  });
});

it('공모전은 한국 날짜의 등록일을 우선하고 등록일이 없을 때만 접수 시작일로 하한을 적용한다', () => {
  const settings = { ...standardSettings, contestSince: '2026-12-01' };
  const plan = planFetchResult([
    draft('nov', '2026-11-30T14:59:59Z', { extra: { startDate: '2026-12-15' } }),
    draft('dec', '2026-11-30T15:00:00Z', { extra: { startDate: '2026-11-01' } }),
    draft('old', undefined, { extra: { startDate: '2026-11-30', deadline: '2027-01-05' } }),
    draft('open', undefined, { extra: { startDate: '2026-12-01' } }),
    draft('unscheduled', undefined, { extra: { startDate: '미정' } }),
    draft('invalid', undefined, { extra: { startDate: '2027-02-29' } }),
    draft('wrong-format', undefined, { extra: { startDate: '2026-9-1' } }),
    draft('unknown'),
  ], settings);
  expect(plan.entries.map(entry => entry.dedupKey)).toEqual(['ext:open', 'ext:dec']);
  expect(plan.entries[0].publishedAt).toBeUndefined();
  expect(planFetchResult([draft('old', '2026-11-02')], settings).entries).toEqual([]);
});

describe('planFetchResult 게시일 하한 (GLOSSARY.md First Seen)', () => {
  const settings = { ...standardSettings, publishedSince: '2026-01-01' };

  it('하한보다 먼저 게시된 항목은 버리고, 하한 시각 정각과 게시 시각이 없는 항목은 남긴다', () => {
    const plan = planFetchResult([draft('old', '2025-12-31T23:59:59Z'), draft('edge', '2026-01-01T00:00:00Z'), draft('undated')], settings);
    expect(plan.entries.map((entry) => entry.dedupKey).toSorted()).toEqual(['ext:edge', 'ext:undated']);
  });

  it('하한을 선언하지 않으면 오래된 항목도 남긴다', () => {
    expect(planFetchResult([draft('old', '2015-06-01T00:00:00Z')], standardSettings).entries).toHaveLength(1);
  });
});

describe('planFetchResult Entry 계획', () => {
  it('게시 시각이 빠른 것부터 정렬하고, 게시 시각이 없는 항목은 Handler 순서를 유지한다', () => {
    const plan = planFetchResult([draft('b', '2026-09-22T12:00:00Z'), draft('x'), draft('a', '2026-09-22T10:00:00Z'), draft('y')], standardSettings);
    expect(plan.entries.map((entry) => entry.dedupKey)).toEqual(['ext:x', 'ext:y', 'ext:a', 'ext:b']);
  });

  it('externalId가 없으면 URL에서 Dedup Key를 만든다(ADR-0002)', () => {
    const plan = planFetchResult([{ url: 'https://example.com/a?utm_source=x', title: 't', raw: {} }], standardSettings);
    expect(plan.entries[0].dedupKey).toMatch(/^url:[0-9a-f]{64}$/);
  });

  it('metrics는 처음 봤을 때의 값으로 extra에 합치고, 같은 이름이면 metrics가 이긴다(ADR-0009)', () => {
    const plan = planFetchResult(
      [draft('a', undefined, { extra: { language: 'ko', score: 0 }, metrics: { score: 10 } }), draft('b', undefined, { extra: { language: 'en' } })],
      standardSettings,
    );
    expect(plan.entries.map((entry) => entry.extra)).toEqual([{ language: 'ko', score: 10 }, { language: 'en' }]);
  });
});

describe('planFetchResult Rank Snapshot (ADR-0009)', () => {
  it('Standard Feed는 Rank Snapshot 계획이 없다', () => {
    expect(planFetchResult([draft('a')], standardSettings).rankSnapshot).toBeNull();
  });

  it('Entry 정렬과 달리 Handler가 돌려준 순서를 그대로 쓰고 metrics를 담는다', () => {
    const plan = planFetchResult(
      [draft('late', '2026-09-22T12:00:00Z', { metrics: { score: 9 } }), draft('early', '2026-09-22T10:00:00Z', { metrics: { score: 3 } })],
      { ...standardSettings, rankLimit: 10 },
    );
    expect(plan.rankSnapshot).toEqual([{ dedupKey: 'ext:late', metrics: { score: 9 } }, { dedupKey: 'ext:early', metrics: { score: 3 } }]);
    expect(plan.entries.map((entry) => entry.dedupKey)).toEqual(['ext:early', 'ext:late']);
  });

  it('같은 Entry가 두 번 나오면 앞의 순위만 남긴다', () => {
    const plan = planFetchResult([draft('a', undefined, { metrics: { score: 5 } }), draft('b'), draft('a', undefined, { metrics: { score: 1 } })], { ...standardSettings, rankLimit: 10 });
    expect(plan.rankSnapshot).toEqual([{ dedupKey: 'ext:a', metrics: { score: 5 } }, { dedupKey: 'ext:b', metrics: undefined }]);
  });

  it('게시일 하한으로 거른 목록이 순위표가 되고, 거른 자리는 당겨진다', () => {
    const plan = planFetchResult([draft('old', '2015-01-01T00:00:00Z'), draft('new', '2026-02-01T00:00:00Z')], { ...standardSettings, rankLimit: 10, publishedSince: '2026-01-01' });
    expect(plan.rankSnapshot?.map((item) => item.dedupKey)).toEqual(['ext:new']);
  });

  it('순위 수만큼만 자른 목록으로 만든다', () => {
    const plan = planFetchResult([draft('a'), draft('b'), draft('c')], { ...standardSettings, rankLimit: 2 });
    expect(plan.rankSnapshot?.map((item) => item.dedupKey)).toEqual(['ext:a', 'ext:b']);
  });
});
