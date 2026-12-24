/** 서버와 수집기가 공유하는 작업 경계와 로그 상관관계(ADR-0025). */
import { isSpanContextValid, SpanKind, SpanStatusCode, trace, type Span, type SpanOptions } from '@opentelemetry/api';

/** Pino는 mixin이 돌려준 객체를 수정하므로 호출마다 새 객체를 만든다. */
export function getTraceFields() {
  const span = trace.getActiveSpan()?.spanContext();
  return span && isSpanContextValid(span) ? { trace_id: span.traceId, span_id: span.spanId } : {};
}

/** 오류 본문에는 URL이나 인증 정보가 포함될 수 있어서 실패 여부만 남긴다. */
export function traceWork<T>(name: string, options: SpanOptions, work: (span: Span) => Promise<T>): Promise<T> {
  return trace.getTracer('vps-info').startActiveSpan(name, options, async (span) => {
    try {
      return await work(span);
    } catch (error) {
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw error;
    } finally {
      span.end();
    }
  });
}

/** 외부 요청별 응답 대기 시간을 잰다. URL 경로, 쿼리와 헤더는 저장하지 않는다. */
export function traceHttp<T extends { status: number } | { statusCode: number }>(
  url: URL, method: string, send: () => Promise<T>,
): Promise<T> {
  if (!trace.getActiveSpan()) return send();
  const verb = method.toUpperCase();
  return traceWork(`${verb} ${url.hostname}`, {
    kind: SpanKind.CLIENT, attributes: { 'server.address': url.hostname, 'http.request.method': verb },
  }, async (span) => {
    const response = await send();
    const status = 'statusCode' in response ? response.statusCode : response.status;
    span.setAttribute('http.response.status_code', status);
    if (status >= 400) span.setStatus({ code: SpanStatusCode.ERROR });
    return response;
  });
}
