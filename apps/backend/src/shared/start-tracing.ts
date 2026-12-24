/** pg가 로드되기 전에 프로세스별로 한 번만 실행한다(ADR-0025). */
import { context, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor, TracerProvider, type ReadableSpan } from '@opentelemetry/sdk-trace';
import { logger } from './logger.ts';

/** pg는 기본 설정에서도 SQL과 DB 오류 메시지를 담는다. 전송 대기열에 넣기 전에 제거한다. */
function sanitizeDatabaseSpan(span: ReadableSpan): ReadableSpan {
  const spanContext = span.spanContext();
  const acquisition = span.name === 'pg-pool.connect' || span.name === 'pg.connect';
  const connection = span.name === 'pg-pool.connect' ? 'pool wait' : 'connect';
  const operation = /^pg\.query:(SELECT|INSERT|UPDATE|DELETE|BEGIN|COMMIT|ROLLBACK|WITH)\b/.exec(span.name)?.[1] ?? 'QUERY';
  return {
    name: `PostgreSQL ${acquisition ? connection : operation}`,
    attributes: acquisition
      ? { 'db.system.name': 'postgresql' }
      : { 'db.system.name': 'postgresql', 'db.operation.name': operation },
    status: { code: span.status.code }, events: [], links: [],
    spanContext: () => spanContext, parentSpanContext: span.parentSpanContext,
    kind: span.kind, startTime: span.startTime, endTime: span.endTime, duration: span.duration, ended: span.ended,
    resource: span.resource, instrumentationScope: span.instrumentationScope,
    droppedAttributesCount: span.droppedAttributesCount, droppedEventsCount: span.droppedEventsCount, droppedLinksCount: span.droppedLinksCount,
  };
}

class TraceBatch extends BatchSpanProcessor {
  override onEnd(span: ReadableSpan) {
    super.onEnd(span.instrumentationScope.name === '@opentelemetry/instrumentation-pg' ? sanitizeDatabaseSpan(span) : span);
  }
}

/** Alloy가 없는 환경에서는 전송·계측을 모두 끈다. 종료할 때 남은 span을 한 번에 보낸다. */
export function startTracing(service: 'app' | 'collector', endpoint = process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT) {
  const url = endpoint?.trim();
  if (!url) return;
  const exporter = new OTLPTraceExporter({ url, timeoutMillis: 3000 });
  const provider = new TracerProvider({
    resource: resourceFromAttributes({ 'service.name': service, 'service.namespace': 'vps-info' }),
    spanProcessors: [new TraceBatch({ exporter, exportTimeoutMillis: 4000 })],
  });
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(provider);
  // pool 대기 중인 callback을 원래 요청의 context에 묶으려면 connect 계측도 필요하다.
  const postgres = new PgInstrumentation({ requireParentSpan: true });
  return async () => {
    postgres.disable();
    try {
      await provider.shutdown();
    } catch {
      // 전송 오류에는 URL이 포함될 수 있다. 종료 중이던 작업의 결과를 보존한다.
      logger.warn('종료 시 남은 Trace를 전송하지 못했습니다.');
    }
  };
}
