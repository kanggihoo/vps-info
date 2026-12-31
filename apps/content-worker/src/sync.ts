/** 단건 실패는 기록하고 진행한다. 응답이 불확실한 전송은 SQLite에서 같은 요청으로 복구한다. */
import { ReaderFailure } from '@trendboda/reader/original-page';
import { deliver, missingEntries, type settings } from './api.ts';
import { buildUpload, localReader } from './collection.ts';
import { openOutbox, type Pending } from './outbox.ts';

type Scope = { feed?: string; from?: string; to?: string; limit?: number; mode: 'preview' | 'apply' | 'flush' };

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
      for await (const entry of missingEntries(base, scope, request)) {
        result.examined++;
        let item = outbox?.get(entry.id);
        if (!item) {
          try {
            item = buildUpload(entry, await read(entry.url));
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
    result.stopped = error instanceof Error && /^(미수집|서버의|잘못된 다음)/.test(error.message) ? error.message : '목록 조회 또는 로컬 저장 실패';
  } finally {
    result.pending = outbox?.list(scope.feed).length ?? 0;
    outbox?.close();
  }
  return result;
}
