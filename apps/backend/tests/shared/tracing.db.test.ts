/** 풀의 대기열에서 꺼낸 쿼리가 연결을 반납한 다른 요청의 Trace에 붙지 않도록 한다. */
import { context, propagation, trace } from '@opentelemetry/api';
import { ExportResultCode } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import type { ReadableSpan } from '@opentelemetry/sdk-trace';
import { expect, it, vi } from 'vitest';
import { startTracing } from '../../src/shared/start-tracing.ts';
import { traceWork } from '../../src/shared/tracing.ts';

it('같은 연결을 기다리는 각 요청에 pool wait와 해당 SELECT가 하나씩 기록된다', async () => {
  const spans: ReadableSpan[] = [];
  const exporter = vi.spyOn(OTLPTraceExporter.prototype, 'export').mockImplementation((batch, done) => {
    spans.push(...batch);
    done({ code: ExportResultCode.SUCCESS });
  });
  const stop = startTracing('app', 'http://127.0.0.1:4318/v1/traces');
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({
    max: 1, host: process.env.POSTGRES_HOST, port: Number(process.env.POSTGRES_PORT),
    user: process.env.POSTGRES_USER, password: process.env.POSTGRES_PASSWORD, database: process.env.POSTGRES_DB,
  });
  try {
    // 임의의 지연 없이 두 요청을 모두 대기열에 넣고, 요청 바깥에서 연결을 반납한다.
    const held = await pool.connect();
    const pending = ['one', 'two'].map((name) => traceWork(name, {}, () => pool.query('select 1')));
    const waiting = pool.waitingCount;
    held.release();
    await Promise.all(pending);
    expect(waiting).toBe(2);
  } finally {
    await pool.end();
    await stop?.();
    exporter.mockRestore();
    trace.disable();
    propagation.disable();
    context.disable();
  }
  const roots = spans.filter((span) => !span.parentSpanContext);
  expect(roots.map((span) => span.name).sort()).toEqual(['one', 'two']);
  for (const root of roots) {
    const children = spans.filter((span) => span.parentSpanContext?.spanId === root.spanContext().spanId);
    expect(children.map((span) => span.name).sort()).toEqual(['PostgreSQL SELECT', 'PostgreSQL pool wait']);
    expect(children.every((span) => span.spanContext().traceId === root.spanContext().traceId)).toBe(true);
  }
});
