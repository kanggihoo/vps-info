/** 내부 llm 요청에만 활성 Trace를 전파한다(ADR-0018, ADR-0025). */
import type { LlmTurnRequest } from '@trendboda/api-types';
import { context, propagation } from '@opentelemetry/api';
import { traceHttp } from '../shared/tracing.ts';

/** `llm` 서비스에 요청을 보내는 함수. 테스트에서는 가짜를 넣는다. */
export type LlmRequester = (path: '/models' | '/turns', init?: { body: LlmTurnRequest; signal: AbortSignal }) => Promise<Response>;

/** `LLM_URL`(예: `http://llm:8100`)로 요청 함수를 만든다. 없으면 대화를 끈다. */
export function makeLlmRequester(baseUrl: string | undefined): LlmRequester | undefined {
  if (!baseUrl) return undefined;
  return (path, init) => {
    const method = init ? 'POST' : 'GET';
    return traceHttp(new URL(baseUrl), method, () => {
      const headers: Record<string, string> = init ? { 'content-type': 'application/json' } : {};
      propagation.inject(context.active(), headers);
      return fetch(`${baseUrl}${path}`, {
        method, headers, redirect: 'error',
        body: init ? JSON.stringify(init.body) : undefined,
        signal: init?.signal ?? AbortSignal.timeout(30_000),
      });
    });
  };
}
