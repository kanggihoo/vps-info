/** 단건 실패는 기록하고 진행한다. 응답이 불확실한 전송은 SQLite에서 같은 요청으로 복구한다. */
import type { MissingEntry } from '@trendboda/api-types';
import { findFeedDefinition, supportsLocalContentSync } from '@trendboda/backend/feed-definitions';
import { ReaderFailure } from '@trendboda/reader/original-page';
import { deliver, missingEntries, type settings } from './api.ts';
import { buildUpload, localReader } from './collection.ts';
import { openOutbox, type Pending } from './outbox.ts';
import { queries } from './read.ts';

type Scope = {
  feed?: string; from?: string; to?: string; limit?: number;
  entryIds?: number[]; overwrite?: boolean;
  mode: 'preview' | 'apply' | 'flush';
};

async function* selectedEntries(base: string, entryIds: number[], request: typeof fetch, onError: (entryId: number, reason: string) => void): AsyncGenerator<MissingEntry> {
  const api = queries(base, request);
  for (const id of entryIds) {
    let row: Awaited<ReturnType<typeof api.entry>>;
    try {
      row = await api.entry(String(id));
    } catch (error) {
      if (error instanceof Error && error.message === '조회 실패 (HTTP 404)') {
        onError(id, 'HTTP 404');
        continue;
      }
      throw error;
    }
    const definition = findFeedDefinition(row.feedId);
    if (!definition || !supportsLocalContentSync(definition)) {
      onError(id, 'unsupported-feed');
      continue;
    }
    yield { id: row.id, feedId: row.feedId, url: row.url, summary: row.summary };
  }
}

/** 목록을 한 페이지씩 처리한다. 성공 또는 중복을 확인한 뒤에만 전송 대기에서 제거한다. */
export async function sync(config: ReturnType<typeof settings>, scope: Scope, request: typeof fetch, read = localReader()) {
  const { base, token, path } = config;
  const preview = scope.mode === 'preview';
  if (!preview && !token) throw new Error('INGEST_TOKEN이 필요합니다.');
  const outbox = preview ? undefined : openOutbox(path, base);
  const result = { preview, examined: 0, extracted: 0, accepted: 0, duplicate: 0, failed: 0, pending: 0,
    stopped: '', errors: [] as { entryId: number; reason: string }[] };
  const fail = (entryId: number, reason: string) => {
    result.failed++;
    result.errors.push({ entryId, reason });
  };
  async function send(item: Pending) {
    if (!outbox || !token) return;
    try {
      const state = await deliver(item, base, token, request);
      if (typeof state === 'number') fail(item.entryId, 'HTTP ' + state);
      else result[state]++;
      outbox.remove(item.entryId);
    } catch (error) {
      const reason = error instanceof Error && error.message.startsWith('전송 중단') ? error.message : '전송 결과 미확인';
      outbox.fail(item.entryId, reason);
      result.stopped = reason;
    }
  }
  try {
    if (scope.mode === 'flush' && outbox) {
      for (const row of outbox.list(scope.feed)) {
        const item = outbox.get(Number(row.entryId));
        if (!item) continue;
        result.examined++;
        await send(item);
        if (result.stopped) break;
      }
    } else {
      const source = scope.entryIds
        ? selectedEntries(base, scope.entryIds, request, (id, reason) => { result.examined++; fail(id, reason); })
        : missingEntries(base, scope, request);
      for await (const entry of source) {
        result.examined++;
        let item = scope.overwrite ? undefined : outbox?.get(entry.id);
        if (!item) {
          try {
            item = buildUpload(entry, await read(entry.url), { overwrite: scope.overwrite });
            result.extracted++;
          } catch (error) {
            const reason = error instanceof ReaderFailure ? String(error.httpStatus ?? error.reason)
              : error instanceof Error && ['unverified-content', 'host-paused', 'too-large'].includes(error.message) ? error.message : 'read-error';
            fail(entry.id, reason);
            continue;
          }
          outbox?.put(item);
        }
        if (outbox) await send(item);
        if (result.stopped) break;
      }
    }
  } catch (error) {
    result.stopped = error instanceof Error && /^(미수집|서버의|잘못된 다음|조회 실패)/.test(error.message) ? error.message : '목록 조회 또는 로컬 저장 실패';
  } finally {
    result.pending = outbox?.list(scope.feed).length ?? 0;
    outbox?.close();
  }
  return result;
}
