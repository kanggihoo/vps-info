/** 관리자 화면의 날짜·주기·실행 상태와 변경 시각 미리보기(ADR-0017). */
import type { AdminFeed } from '@trendboda/api-types';

const dateFormatter = new Intl.DateTimeFormat('ko', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** 표시할 날짜가 없으면 아직 기록이 없음을 나타낸다. */
export function formatAdminDate(value: string | null): string {
  return value ? dateFormatter.format(new Date(value)) : '기록 없음';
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

/** 다음 실행과 지연 판정 때 한 번씩 다시 확인한다. 이미 지난 확인 시각은 재예약하지 않는다. */
export function nextCheck(feeds: AdminFeed[], checkedAt: number) {
  const times = feeds.flatMap((feed) => {
    const started = feed.manualRequestedAt ?? (feed.latestAttempt?.status === 'running' ? feed.latestAttempt.startedAt : null);
    if (started) return [Date.parse(started) + 35_000];
    if (!waiting(feed)) return [];
    const due = Date.parse(feed.nextRunAt);
    return [due + 35_000, due + delayThreshold];
  });
  return Math.min(...times.filter((time) => time > checkedAt));
}

/** 남은 시간은 서버 요청 없이 브라우저에서 계산한다. */
export function remaining(target: number, now: number) {
  const seconds = Math.ceil((target - now) / 1000);
  if (seconds <= 0) return '예정 시각 도달';
  if (seconds >= 3600) {
    const minutes = Math.floor(seconds / 60) % 60;
    return Math.floor(seconds / 3600) + '시간' + (minutes ? ' ' + minutes + '분' : '') + ' 후';
  }
  return [Math.floor(seconds / 60) ? Math.floor(seconds / 60) + '분' : '', seconds % 60 ? seconds % 60 + '초' : ''].filter(Boolean).join(' ') + ' 후';
}

/** 상세 패널과 표에서 같은 다음 수집 안내를 쓴다. */
export function nextRunLabel(feed: AdminFeed) {
  if (feed.latestAttempt?.status === 'running') return '실행 중';
  if (feed.manualRequestedAt) return '요청 대기';
  if (feed.paused) return '일시정지';
  return feed.scheduledExternally ? '맥에서 요청 시' : formatAdminDate(feed.nextRunAt);
}
