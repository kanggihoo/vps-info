/** 관리자 화면의 날짜·주기·실행 상태와 변경 시각 미리보기(ADR-0017). */
import type { AdminCollectionError, AdminFeed } from '@trendboda/api-types';

const dateOptions = { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
const dateFormatter = new Intl.DateTimeFormat('ko', dateOptions);
const secondFormatter = new Intl.DateTimeFormat('ko', { ...dateOptions, second: '2-digit' });

/** 발송 요청 기한처럼 초 단위로 동작이 달라질 때만 초를 표시한다. */
export function formatAdminDate(value: string | null, precision: 'minute' | 'second' = 'minute'): string {
  const formatter = precision === 'second' ? secondFormatter : dateFormatter;
  return value ? formatter.format(new Date(value)) : '기록 없음';
}

/** 분 단위 운영 주기를 사람이 읽는 단위로 표시한다. */
export function formatInterval(minutes: number): string {
  if (minutes % 1440 === 0) return `${minutes / 1440}일`;
  if (minutes % 60 === 0) return `${minutes / 60}시간`;
  return `${minutes}분`;
}

/** 일시정지와 별개로 수동 요청·실행 상태를 우선 표시한다. */
export function describeAdminFeed(feed: AdminFeed): string {
  if (feed.latestAttempt?.status === 'running') return '실행 중';
  if (feed.manualRequestedAt) return '요청됨';
  if (feed.paused) return '일시정지';
  if (feed.consecutiveFailures > 0) return `연속 ${feed.consecutiveFailures}회 실패`;
  if (feed.latestAttempt?.status === 'failed') return '수집 실패';
  return feed.lastSuccessAt ? '정상' : '첫 수집 대기';
}

/** 저장 시각은 서버가 확정한다. 화면은 기존 5분·3배 백오프에 따른 예상 시각만 표시한다. */
export function previewNextRunAt(failures: number, intervalMinutes: number, now = Date.now()): string {
  const delayMinutes = failures === 0 ? intervalMinutes : Math.min(5 * 3 ** (failures - 1), intervalMinutes);
  return new Date(now + delayMinutes * 60_000).toISOString();
}

const minute = 60_000;
const delayThreshold = 5 * minute;

/** 외부에서 요청하는 원티드와 멈춘 Feed에는 자동 수집 일정이 없다. */
export function isAutomatic(feed: AdminFeed) {
  return !feed.paused && !feed.scheduledExternally;
}

function waiting(feed: AdminFeed) {
  return isAutomatic(feed) && !feed.manualRequestedAt && feed.latestAttempt?.status !== 'running';
}

/** 조회 시점까지 5분 이상 시작하지 못한 경우만 경고한다. */
export function delayed(feed: AdminFeed, checkedAt: number) {
  return waiting(feed) && checkedAt - Date.parse(feed.nextRunAt) >= delayThreshold;
}

/** 같은 분에 예정된 대상은 첫 대상의 시각을 기준으로 함께 안내한다. */
export function upcoming(feeds: AdminFeed[], checkedAt: number) {
  const plans = feeds.filter((feed) => waiting(feed) && Date.parse(feed.nextRunAt) >= checkedAt)
    .sort((a, b) => Date.parse(a.nextRunAt) - Date.parse(b.nextRunAt));
  const first = plans[0];
  if (!first) return [];
  const group = Math.floor(Date.parse(first.nextRunAt) / minute);
  return plans.filter((feed) => Math.floor(Date.parse(feed.nextRunAt) / minute) === group);
}

/** 상세 패널과 표에서 같은 다음 수집 안내를 쓴다. */
export function nextRunLabel(feed: AdminFeed) {
  if (feed.latestAttempt?.status === 'running') return '실행 중';
  if (feed.manualRequestedAt) return '요청 대기';
  if (feed.paused) return '일시정지';
  return feed.scheduledExternally ? '맥에서 요청 시' : formatAdminDate(feed.nextRunAt);
}

/** 원문을 열 수 없는 경우와 본문을 추출하지 못한 경우를 구별한다. */
export function describeIssue(issue: AdminCollectionError) {
  const status = issue.original?.unavailableStatus;
  if (status === 404) return '원문을 찾을 수 없습니다 (404)';
  if (status === 410) return '원문이 더 이상 제공되지 않습니다 (410)';
  if (status === 451) return '법적 사유로 접근이 제한됐습니다 (451)';
  return issue.message;
}
