/** 원문 미리 수집에서 같은 도메인의 요청을 멈출지 판단한다(ADR-0023). */
import type { ContentDomainCircuitState } from '@trendboda/api-types';
import type { ReaderFailure } from '../server/entry/original-page.ts';

/** 개별 글의 문제는 사이트 전체의 실패 횟수에서 제외한다. */
export function isSiteFailure({ reason, httpStatus }: ReaderFailure): boolean {
  if (reason === 'unreachable' || reason === 'timeout') return true;
  return reason === 'upstream-status' && httpStatus !== undefined &&
    (httpStatus === 403 || httpStatus === 429 || (httpStatus >= 500 && httpStatus < 600));
}

const OPEN_MINUTES = [15, 60, 240, 720, 1440];

/** 429와 복구 확인 실패는 즉시 차단한다. 다른 사이트 장애는 세 번 쌓이면 차단한다. */
export function computeSiteFailureState(current: { consecutiveFailures: number; openCount: number }, time: Date, httpStatus?: number, retryAt: Date | null = null) {
  const consecutiveFailures = current.consecutiveFailures + 1;
  if (httpStatus !== 429 && current.openCount === 0 && consecutiveFailures < 3) return { state: 'closed' as const, consecutiveFailures, openCount: 0, openedUntil: null };
  const minutes = OPEN_MINUTES[Math.min(current.openCount, OPEN_MINUTES.length - 1)];
  return { state: 'open' as const, consecutiveFailures, openCount: current.openCount + 1,
    openedUntil: new Date(Math.max(time.getTime() + minutes * 60_000, retryAt?.getTime() ?? 0)) };
}

/** 요청 시 적용할 상태를 반환한다. 쿨다운이나 차단 중이면 이번 턴에서는 건너뛴다. */
export function beginProbe(limit: {
  state: ContentDomainCircuitState;
  openedUntil: Date | null;
  nextAllowedAt: Date | null;
} | undefined, time: Date) {
  if (!limit) return 'closed';
  if (limit.nextAllowedAt && limit.nextAllowedAt > time) return null;
  if (limit.state !== 'open') return limit.state;
  return limit.openedUntil && limit.openedUntil <= time ? 'half_open' : null;
}

/** 서버가 지정한 대기 시간을 해석한다. 잘못된 날짜나 이미 지난 시각은 기본 정책을 따른다. */
export function parseRetryAfter(value: string | undefined, now: Date): Date | null {
  const header = value?.trim();
  if (!header) return null;
  if (/^\d+$/.test(header)) {
    const date = new Date(now.getTime() + Number(header) * 1000);
    return date > now ? date : null;
  }
  const date = new Date(header);
  return date > now && date.toUTCString() === header ? date : null;
}
