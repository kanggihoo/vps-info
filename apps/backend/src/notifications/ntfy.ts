/** 고정된 내부 ntfy 주소에만 collector 토큰을 전송한다. 오류에 인증 정보나 응답 본문을 넣지 않는다. */
import type { NotificationAction } from '@trendboda/api-types';
import { traceHttp } from '../shared/tracing.ts';

/** ntfy가 처리할 논리 메시지. 취소 대상은 토픽과 sequence ID로 식별한다. */
export type Delivery = {
  topic: string; sequenceId: string; action: NotificationAction; title: string; message: string;
  url: string; priority: number; scheduledAt: Date | null;
};
/** 응답을 받지 못했으면 상태 코드를 비워 둔다. */
export type DeliveryResult = {
  statusCode: number | null; error: string | null; retryable: boolean; retryAfter?: number;
};

function parseRetryAfter(value: string | null) {
  if (!value) return;
  const time = /^\d+$/.test(value) ? Date.now() + Number(value) * 1000 : Date.parse(value);
  return Number.isFinite(time) ? time : undefined;
}

/** 전송은 한 번만 시도한다. 재시도 여부와 시각은 Outbox에 남긴다. */
export async function sendToNtfy(item: Delivery, token: string, send = fetch): Promise<DeliveryResult> {
  const cancel = item.action === 'cancel';
  const path = cancel ? encodeURIComponent(item.topic) + '/' + encodeURIComponent(item.sequenceId) : '';
  const target = new URL('http://ntfy/' + path);
  const method = cancel ? 'DELETE' : 'POST';
  try {
    const response = await traceHttp(target, method, () => send(target, {
      method, redirect: 'error', signal: AbortSignal.timeout(10_000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: cancel ? undefined : JSON.stringify({
        topic: item.topic, title: item.title, message: item.message, priority: item.priority,
        click: item.url, sequence_id: item.sequenceId,
        delay: item.scheduledAt ? String(Math.floor(item.scheduledAt.getTime() / 1000)) : undefined,
      }),
    }));
    const statusCode = response.status;
    await response.body?.cancel();
    if (response.ok) return { statusCode, error: null, retryable: false };
    return {
      statusCode, error: 'HTTP ' + statusCode, retryable: statusCode >= 500 || [408, 425, 429].includes(statusCode),
      retryAfter: parseRetryAfter(response.headers.get('Retry-After')),
    };
  } catch (error) {
    const timeout = error instanceof Error && error.name === 'TimeoutError';
    return { statusCode: null, error: timeout ? '요청 시간 초과' : 'ntfy 연결 실패', retryable: true };
  }
}
