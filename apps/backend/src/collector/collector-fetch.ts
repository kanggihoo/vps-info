/** Handler의 공통 HTTP 요청을 현재 Trace에 연결한다(ADR-0006, ADR-0025). */
import { traceHttp } from '../shared/tracing.ts';

/** 호출자가 지정한 헤더, 취소 신호, dispatcher를 Node fetch에 그대로 전달한다. */
export async function fetchCollectorResource(input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]): Promise<Response> {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
  return traceHttp(url, method, () => globalThis.fetch(input, init));
}
