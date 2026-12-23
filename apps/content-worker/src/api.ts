/** 누락 조회와 본문 전송만 사용한다. Reader API를 호출하거나 읽음 위치를 옮기지 않는다. */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import type { IngestResponse, MissingEntry, MissingPage } from '@trendboda/api-types';
import type { Pending } from './outbox.ts';

/** 테스트와 실제 실행에서 같은 설정 우선순위를 사용한다. */
export function settings(env: NodeJS.ProcessEnv) {
  const home = env.HOME || homedir();
  const file = env.VPS_INFO_ENV_FILE || join(home, '.config/vps-info/ingest.env');
  const config = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
  const address = URL.parse(env.INGEST_URL || config.INGEST_URL || '');
  if (!address || !['https:', 'http:'].includes(address.protocol) || address.username || address.password || address.search || address.hash) {
    throw new Error('INGEST_URL 설정을 확인하세요.');
  }
  return {
    base: address.href.replace(/\/+$/, ''),
    token: env.INGEST_TOKEN || config.INGEST_TOKEN,
    path: join(env.VPS_INFO_STATE_DIR || join(home, '.local/state/vps-info'), 'content-worker.db'),
  };
}

/** 오래된 서버가 필터를 무시하면 원문에 접근하기 전에 중지한다. */
export async function* missingEntries(base: string, options: {
  feed?: string; from?: string; to?: string; limit?: number;
}, request: typeof fetch): AsyncGenerator<MissingEntry> {
  const params = new URLSearchParams({ contentStatus: 'missing', to: options.to ?? new Date().toISOString() });
  if (options.feed) params.set('feedId', options.feed);
  if (options.from) params.set('from', options.from);
  let before = Infinity;
  let left = options.limit ?? Infinity;
  while (left > 0) {
    const size = Math.min(100, left);
    params.set('limit', String(size));
    const response = await request(base + '/api/entries?' + params, { signal: AbortSignal.timeout(30000), redirect: 'error' });
    if (!response.ok) throw new Error('미수집 목록 조회 실패 (HTTP ' + response.status + ')');
    const page = await response.json() as MissingPage;
    if (page.contentStatus !== 'missing' || !Array.isArray(page.entries) || page.entries.length > size) {
      throw new Error('서버의 미수집 조회 지원 여부를 확인하세요.');
    }
    for (const row of page.entries) {
      if (!Number.isSafeInteger(row.id) || row.id <= 0 || row.id >= before || (options.feed && row.feedId !== options.feed)) {
        throw new Error('미수집 응답의 Feed 또는 Entry 순서가 잘못되었습니다.');
      }
      before = row.id;
      left--;
      yield row;
    }
    if (page.nextAfterId === null) return;
    if (!page.entries.length || page.nextAfterId !== before) throw new Error('잘못된 다음 페이지 위치입니다.');
    params.set('afterId', String(before));
  }
}

/** 단일 글이 잘못된 경우에만 다음 글로 넘어간다. 전송 자체가 불확실하면 대기열을 보존한다. */
export async function deliver(item: Pending, base: string, token: string, request: typeof fetch) {
  const response = await request(base + '/api/ingest', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: item.body,
  });
  if (response.status === 409 || response.status === 413) return response.status;
  if (response.status === 400) {
    const error = await response.json() as { message?: string };
    if (error.message && !error.message.includes('지원하지 않는 kind')) return 400;
  }
  if (!response.ok) throw new Error('전송 중단 (HTTP ' + response.status + ')');
  const result = await response.json() as IngestResponse;
  if (result.kind !== 'entry.content' || result.idempotencyKey !== 'entry.content:' + item.entryId ||
      !['accepted', 'duplicate'].includes(result.status)) throw new Error('저장 확인 응답이 일치하지 않습니다.');
  return result.status;
}
