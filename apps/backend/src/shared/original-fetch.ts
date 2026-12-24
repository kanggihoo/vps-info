/** 서버와 수집기에서만 원문 요청을 현재 trace에 연결한다(ADR-0025). */
import { fetchOriginalBytes, fetchOriginalPage, type OriginalBytesFetcher, type OriginalPageFetcher } from '@trendboda/reader/original-page';
import { traceHttp } from './tracing.ts';

/** 리다이렉트마다 응답 헤더를 받기까지 걸린 시간을 기록한다. */
export const fetchPageWithTrace: OriginalPageFetcher = (url, beforeRedirect) => fetchOriginalPage(url, beforeRedirect, traceHttp);

/** 원문에 첨부된 바이너리 요청에도 같은 HTTP 계측을 적용한다. */
export const fetchBytesWithTrace: OriginalBytesFetcher = (url, beforeRedirect) => fetchOriginalBytes(url, beforeRedirect, traceHttp);
