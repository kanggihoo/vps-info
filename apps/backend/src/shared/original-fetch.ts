/** 서버와 수집기에서만 원문 요청을 현재 trace에 연결한다. */
import { fetchOriginalBytes, fetchOriginalPage, type OriginalBytesFetcher, type OriginalPageFetcher } from '@trendboda/reader/original-page';
import { traceHttp } from './tracing.ts';

export const fetchPageWithTrace: OriginalPageFetcher = (url, beforeRedirect) => fetchOriginalPage(url, beforeRedirect, traceHttp);
export const fetchBytesWithTrace: OriginalBytesFetcher = (url, beforeRedirect) => fetchOriginalBytes(url, beforeRedirect, traceHttp);
