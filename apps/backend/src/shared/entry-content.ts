/** 직접 읽기, 미리 수집, 로컬 보완이 공유하는 Entry 본문 저장 규칙(ADR-0023). */
import type { ReaderView } from '@trendboda/api-types';

/** 본문을 확보하면 오류와 재시도 예약을 지운다. 저장 시각과 시도 횟수는 각 경로에서 정한다. */
export function readyContentFields({ title, markdown, siteName, byline }: ReaderView) {
  return { title, markdown, siteName, byline, status: 'ready' as const, errorReason: null, errorMessage: null, nextRetryAt: null };
}
