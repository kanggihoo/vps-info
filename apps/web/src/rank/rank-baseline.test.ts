import { describe, expect, it } from 'vitest';
import { baselineName, describeBaseline, describeBaselineBriefly, describeSinceBaseline } from './rank-baseline.ts';

const now = new Date('2026-12-12T15:00:00.000Z');
const viewed = (previousViewedAt: string) => ({ previousTakenAt: '2026-12-12T00:17:00.000Z', previousViewedAt });
const collectedOnly = { previousTakenAt: '2026-12-12T00:17:00.000Z', previousViewedAt: null };
const first = { previousTakenAt: null, previousViewedAt: null };

describe('비교 기준 문구', () => {
  it('지난번에 본 순위표가 있으면 그때부터 지난 시간을 적는다', () => {
    expect(describeBaseline(viewed('2026-12-12T14:20:00.000Z'), now)).toBe('40분 전에 본 순위와 비교');
    expect(describeBaseline(viewed('2026-12-12T12:00:00.000Z'), now)).toBe('3시간 전에 본 순위와 비교');
    expect(describeBaselineBriefly(viewed('2026-12-10T12:00:00.000Z'), now)).toBe('2일 전과 비교');
    expect(describeSinceBaseline(viewed('2026-12-12T14:59:59.000Z'), now)).toBe('1분 전에 본 뒤');
    expect(baselineName(viewed('2026-12-12T12:00:00.000Z'))).toBe('지난번');
  });

  it('본 적이 없으면 직전 수집과 비교했다고 적는다', () => {
    expect(describeBaseline(collectedOnly, now)).toMatch(/^처음 보는 순위표라 직전 수집\(.+\)과 비교$/);
    expect(describeBaselineBriefly(collectedOnly, now)).toBe('직전 수집과 비교');
    expect(describeSinceBaseline(collectedOnly, now)).toBe('직전 수집 뒤');
    expect(baselineName(collectedOnly)).toBe('직전');
  });

  it('첫 수집이면 비교할 순위가 없다고 적는다', () => {
    expect(describeBaseline(first, now)).toBe('첫 수집이라 비교할 순위가 없음');
    expect(describeBaselineBriefly(first, now)).toBe('첫 수집');
  });
});
