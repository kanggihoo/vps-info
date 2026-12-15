import { describe, expect, it } from 'vitest';
import type { AdminFeed } from '@trendboda/api-types';
import { describeAdminFeed, previewNextRunAt, upcoming, remaining, delayed, nextCheck, nextRunLabel } from './admin-display.ts';

describe('admin display', () => {
  it('주기 변경 미리보기에 실패 백오프와 주기 상한을 적용한다', () => {
    const now = Date.parse('2026-10-02T00:00:00Z');
    expect(previewNextRunAt(0, 60, now)).toBe('2026-10-02T01:00:00.000Z');
    expect(previewNextRunAt(2, 60, now)).toBe('2026-10-02T00:15:00.000Z');
    expect(previewNextRunAt(2, 10, now)).toBe('2026-10-02T00:10:00.000Z');
  });
  it('자동 수집 일시정지 중에도 수동 요청과 실행 중 상태를 표시한다', () => {
    const feed = { paused: true, manualRequestedAt: null, latestAttempt: null, consecutiveFailures: 0, lastSuccessAt: null } as AdminFeed;
    expect(describeAdminFeed(feed)).toBe('일시정지');
    expect(describeAdminFeed({ ...feed, manualRequestedAt: '2026-10-02T00:00:00Z' })).toBe('요청됨');
    expect(describeAdminFeed({ ...feed, latestAttempt: { status: 'running' } as AdminFeed['latestAttempt'] })).toBe('실행 중');
  });
});

it('같은 분에 실행할 Feed를 묶고 수동·실행 중·중지·맥 연동 대상은 뺀다', () => {
  const now = Date.parse('2026-12-16T06:48:00Z');
  const plan = (offset: number) => ({ nextRunAt: new Date(now + offset).toISOString() } as AdminFeed);
  const first = plan(120_000);
  const second = plan(179_999);
  const excluded = [
    { ...first, paused: true }, { ...second, scheduledExternally: true },
    { ...first, manualRequestedAt: new Date(now).toISOString() },
    { ...second, latestAttempt: { status: 'running', startedAt: new Date(now).toISOString() } as AdminFeed['latestAttempt'] },
  ];
  expect(upcoming([...excluded, plan(180_000), second, first, plan(-100)], now)).toEqual([first, second]);
  expect(upcoming(excluded, now)).toEqual([]);
  expect(excluded.map(nextRunLabel)).toEqual(['일시정지', '맥에서 요청 시', '요청 대기', '실행 중']);
  expect(nextCheck(excluded, now)).toBe(now + 35_000);
  expect(nextCheck([first], now)).toBe(now + 155_000);
  expect(nextCheck([first], now + 155_000)).toBe(now + 420_000);
  expect(nextCheck([first], now + 420_000)).toBe(Infinity);
  expect(delayed(plan(-299_999), now)).toBe(false);
  expect(delayed(plan(-300_000), now)).toBe(true);
  expect(delayed({ ...plan(-300_000), paused: true }, now)).toBe(false);
  expect(remaining(now + 120_000, now)).toBe('2분 후');
  expect(remaining(now + 119_000, now)).toBe('1분 59초 후');
  expect(remaining(now + 3660_000, now)).toBe('1시간 1분 후');
  expect(remaining(now + 100, now)).toBe('1초 후');
  expect(remaining(now, now)).toBe('예정 시각 도달');
});
