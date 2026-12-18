/** 원문 수집기의 도메인 오류 분류와 서킷 전이(ADR-0023). */
import { expect, it } from 'vitest';
import { ReaderFailure } from '../server/entry/original-page.ts';
import { readOriginal } from '../server/entry/readable-content.ts';
import { isSiteFailure, computeSiteFailureState, beginProbe, parseRetryAfter } from './content-circuit.ts';

it('비정상 HTTP 상태를 보존하고 4xx 중 403·429와 모든 5xx만 사이트 문제로 센다', async () => {
  for (let status = 300; status < 600; status++) {
    const result = readOriginal('https://example.org', async (finalUrl) => ({ status, finalUrl, html: '', contentType: 'text/html' }));
    await expect(result).rejects.toMatchObject({ reason: 'upstream-status', httpStatus: status });
    const error: unknown = await result.catch((failure: unknown) => failure);
    if (!(error instanceof ReaderFailure)) throw error;
    expect(isSiteFailure(error)).toBe([403, 429].includes(status) || status >= 500);
  }
  for (const reason of ['unreachable', 'timeout', 'empty', 'not-html', 'too-large'] as const) {
    expect(isSiteFailure(new ReaderFailure(reason, '실패'))).toBe(['unreachable', 'timeout'].includes(reason));
  }
});

it('세 번째 사이트 실패부터 차단하고 15분부터 단계별로 최대 24시간까지 기다린다', () => {
  const now = new Date('2026-12-14T00:00:00Z');
  let current = { consecutiveFailures: 0, openCount: 0 };
  for (const [index, hours] of [0, 0, 0.25, 1, 4, 12, 24, 24, 24, 24].entries()) {
    const next = computeSiteFailureState(current, now);
    expect(next).toEqual({ consecutiveFailures: index + 1, openCount: Math.max(0, index - 1),
      state: hours ? 'open' : 'closed', openedUntil: hours ? new Date(now.getTime() + hours * 3_600_000) : null });
    current = next;
  }
});

it('차단 만료 전에는 기다리고 만료 시점부터 half_open으로 확인한다', () => {
  const limit = { state: 'open' as const, openedUntil: new Date(1000), nextAllowedAt: null };
  expect(beginProbe(limit, new Date(999))).toBeNull();
  expect(beginProbe(limit, new Date(1000))).toBe('half_open');
  expect(beginProbe({ ...limit, state: 'half_open', openedUntil: null }, new Date(1001))).toBe('half_open');
});

it('429는 첫 응답에 바로 차단하고 복구 확인이 실패하면 실패 횟수가 2여도 재차단한다', () => {
  const first = computeSiteFailureState({ consecutiveFailures: 0, openCount: 0 }, new Date(0), 429);
  expect(first).toEqual({ state: 'open', consecutiveFailures: 1, openCount: 1, openedUntil: new Date(900_000) });
  expect(computeSiteFailureState(first, new Date(900_000), 503)).toEqual({
    state: 'open', consecutiveFailures: 2, openCount: 2, openedUntil: new Date(4_500_000),
  });
});

it('Retry-After는 정수 초 또는 미래 HTTP 날짜만 인정한다', () => {
  const now = new Date('2026-12-14T01:00:00Z');
  const later = new Date('2026-12-14T01:05:00Z');
  expect(parseRetryAfter(' 300 ', now)).toEqual(later);
  expect(parseRetryAfter('Mon, 14 Dec 2026 01:05:00 GMT', now)).toEqual(later);
  for (const value of [undefined, '', '0', '-1', '1.5', 'tomorrow', '1e3', '999999999999999', 'Sun, 13 Dec 2026 01:00:00 GMT']) {
    expect(parseRetryAfter(value, now)).toBeNull();
  }
});
