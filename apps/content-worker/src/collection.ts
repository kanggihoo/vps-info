/** 명시적으로 호출한 로컬 수집에서 도메인별 요청을 조절하고 공통 Reader의 결과를 검증한다. */
import { setTimeout as sleep } from 'node:timers/promises';
import { fetchOriginalBytes, fetchOriginalPage, ReaderFailure, type OriginalPageFetcher } from '@trendboda/reader/original-page';
import { readOriginal } from '@trendboda/reader/readable-content';
import { contentError, INGEST_BODY_LIMIT_BYTES, matchesExcerpt } from '@trendboda/reader/content-policy';
import type { EntryContentPayload, IngestRequest, MissingEntry, ReaderView } from '@trendboda/api-types';

/** 한 실행에 한 작업자. 원문과 리다이렉트, 추가 리소스 모두 실제 호스트의 간격을 지킨다. */
export function localReader(fetchPage: OriginalPageFetcher = fetchOriginalPage, wait: (milliseconds: number) => Promise<void> = sleep) {
  const next = new Map<string, number>();
  const failures = new Map<string, number>();
  const blocked = new Set<string>();
  let host = '';
  const finish = () => next.set(host, Date.now() + 5000);
  async function begin(url: URL) {
    host = url.hostname;
    if (blocked.has(host)) throw new Error('host-paused');
    const delay = (next.get(host) ?? 0) - Date.now();
    if (delay > 0) await wait(delay);
  }
  const redirect = async (target: URL) => { finish(); await begin(target); };
  return async (url: string) => {
    await begin(new URL(url));
    try {
      let firstPage = true;
      const view = await readOriginal(url, async (address) => {
        if (!firstPage) await redirect(new URL(address));
        firstPage = false;
        return fetchPage(address, redirect);
      }, async (address) => {
        finish();
        await begin(new URL(address));
        return fetchOriginalBytes(address, redirect);
      });
      failures.delete(host);
      return view;
    } catch (error) {
      if (error instanceof ReaderFailure) {
        const status = error.httpStatus ?? 0;
        if (status === 403 || status === 429 || error.retryAfter) blocked.add(host);
        if (status >= 500 || error.reason === 'timeout' || error.reason === 'unreachable') {
          const count = (failures.get(host) ?? 0) + 1;
          failures.set(host, count);
          if (count >= 3) blocked.add(host);
        }
      }
      throw error;
    } finally {
      finish();
    }
  };
}

/** Markdown은 공통 Reader가 한 번 정리한다. 전송 전에는 내용과 직렬화한 크기만 검사한다. */
export function buildUpload(entry: MissingEntry, view: ReaderView, options?: { overwrite?: boolean }) {
  const { id: entryId, feedId, url } = entry;
  const { title, siteName, byline, markdown } = view;
  const payload: EntryContentPayload = {
    entryId, feedId, url, title, siteName, byline, markdown,
    ...(options?.overwrite ? { overwrite: true } : {}),
  };
  if (contentError(payload) || (feedId === 'geeknews' && !matchesExcerpt(entry.summary, markdown))) {
    throw new Error('unverified-content');
  }
  const envelope: IngestRequest = {
    schemaVersion: 1, kind: 'entry.content', idempotencyKey: 'entry.content:' + entryId,
    source: { workerId: 'local-reader', generatedAt: new Date().toISOString() }, payload,
  };
  const body = JSON.stringify(envelope);
  if (Buffer.byteLength(body) > INGEST_BODY_LIMIT_BYTES) throw new Error('too-large');
  return { entryId, feedId, body };
}
