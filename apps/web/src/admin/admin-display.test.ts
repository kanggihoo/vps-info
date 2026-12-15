import { describe, expect, it } from 'vitest';
import type { AdminFeed } from '@trendboda/api-types';
import { describeAdminFeed, previewNextRunAt, upcoming, delayed, nextRunLabel, formatAdminDate } from './admin-display.ts';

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
  expect(delayed(plan(-299_999), now)).toBe(false);
  expect(delayed(plan(-300_000), now)).toBe(true);
  expect(delayed({ ...plan(-300_000), paused: true }, now)).toBe(false);
});

it('다음 수집은 조회 시각 기준으로 가장 가까운 분에 실행할 Feed와 예정 시각을 유지한다', () => {
  const checkedAt = Date.parse('2026-12-16T06:48:00Z');
  const feed = (id: string, seconds: number) => ({ id, nextRunAt: new Date(checkedAt + seconds * 1000).toISOString() } as AdminFeed);
  const first = feed('geeknews', 120);
  const last = feed('hn-best', 180);
  const sameMinute = feed('hn-show', 149);
  const feeds = [last, sameMinute, first];
  expect(upcoming(feeds, checkedAt)).toEqual([first, sameMinute]);
  expect(nextRunLabel(first)).toBe(formatAdminDate(first.nextRunAt));
  expect(nextRunLabel(sameMinute)).toBe(nextRunLabel(first));
  expect(nextRunLabel(last)).not.toBe(nextRunLabel(first));
  expect(upcoming(feeds, checkedAt + 120_000)).toEqual([first, sameMinute]);
  expect(upcoming(feeds, checkedAt + 121_000)).toEqual([sameMinute]);
  expect(upcoming(feeds, checkedAt + 150_000)).toEqual([last]);
  expect(upcoming(feeds, checkedAt + 181_000)).toEqual([]);
  expect(feeds).toEqual([last, sameMinute, first]);
});
