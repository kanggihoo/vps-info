/** 일일 브리핑의 조회 범위와 발행 계약을 관리한다. 작성과 선별은 CLI 호출자가 맡는다. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { isDeepStrictEqual } from 'node:util';
import type { BriefingKind, IngestRequest, IngestResponse } from '@trendboda/api-types';
import { parseIngestRequest } from '@trendboda/backend/ingest-validation';
import { INGEST_BODY_LIMIT_BYTES } from '@trendboda/reader/content-policy';
import type { settings } from './api.ts';
import { dateRange, readWindow, type Queries } from './read.ts';
import { openOutbox } from './outbox.ts';

type Draft = Extract<IngestRequest, { kind: BriefingKind }>;
const day = 86400000;

/** 별도 기간과 Feed 브리핑은 일일 진행 위치를 바꾸지 않는다. 재전송 순서와 무관하게 가장 먼 끝점을 쓴다. */
async function dailyStart(api: Queries, end: string) {
  const { briefings } = await api.briefings(new URLSearchParams({ kind: 'briefing.daily', limit: '100' }));
  if (!Array.isArray(briefings)) throw new Error('잘못된 브리핑 목록입니다.');
  let latest = 0;
  for (const row of briefings) {
    if (row.kind !== 'briefing.daily') throw new Error('잘못된 브리핑 종류입니다.');
    if (row.extra?.scope === 'custom') continue;
    if (!row.windowEnd || !Number.isFinite(Date.parse(row.windowEnd))) throw new Error('일일 브리핑 종료 시각을 확인하세요.');
    latest = Math.max(latest, Date.parse(row.windowEnd));
  }
  if (!latest && briefings.length >= 100) throw new Error('최근 100건에서 일일 브리핑 진행 위치를 찾을 수 없습니다.');
  return new Date(latest || Date.parse(end) - day).toISOString();
}

function keyFor(start: string, end: string, feeds: string | null, custom: boolean) {
  const range = start + '..' + end;
  if (!custom) return 'daily:' + range;
  return 'custom:' + createHash('sha256').update(JSON.stringify([feeds, start, end])).digest('hex');
}

/** 먼저 범위 전체를 받아야 발행 가능한 초안이 생긴다. 밀린 기간은 한 번에 31일씩 처리한다. */
export async function fetchBriefing(api: Queries, options: { feed?: string; from?: string; to?: string; since?: string }) {
  const custom = Boolean(options.feed || options.from || options.to || options.since);
  const feeds = options.feed ? [...new Set(options.feed.split(','))].sort().join(',') : null;
  const range = dateRange(options);
  const start = custom ? range.start : await dailyStart(api, range.end);
  const end = custom ? range.end : new Date(Math.min(Date.parse(range.end), Date.parse(start) + 31 * day)).toISOString();
  const result = await readWindow(api, feeds ?? undefined, start, end);
  const draft: Draft = {
    schemaVersion: 1, source: { workerId: hostname(), generatedAt: new Date().toISOString() },
    kind: 'briefing.daily', idempotencyKey: keyFor(start, end, feeds, custom),
    payload: {
      title: result.total ? '' : '새 글 없음', summary: result.total ? '' : '조회 기간에 새로 수집된 글이 없습니다.',
      windowStart: start, windowEnd: end, items: [],
      extra: { scope: custom ? 'custom' : 'daily', feeds, entryCount: result.total, status: result.total ? 'ok' : 'empty' },
    },
  };
  return { ...result, draft };
}

/** 서버가 제외할 필드나 불완전한 초안은 미리보기부터 거절한다. */
function validate(body: string) {
  if (Buffer.byteLength(body) > INGEST_BODY_LIMIT_BYTES) throw new Error('브리핑 크기가 2 MiB를 넘습니다.');
  const raw: unknown = JSON.parse(body);
  const parsed = parseIngestRequest(raw);
  if (!parsed.ok) throw new Error('브리핑 검증 실패. ' + parsed.message);
  const draft = parsed.value;
  if (draft.kind !== 'briefing.daily' || !isDeepStrictEqual(raw, draft)) throw new Error('지원하지 않는 필드 또는 정규화되지 않은 값입니다. 부가 정보는 extra에 넣으세요.');
  const { windowStart, windowEnd, items, extra } = draft.payload;
  if (!windowStart || !windowEnd || Date.parse(windowStart) >= Date.parse(windowEnd) ||
    Date.parse(windowEnd) - Date.parse(windowStart) > 31 * day) throw new Error('잘못된 브리핑 기간입니다.');
  const { scope, feeds, entryCount, status } = extra ?? {};
  if ((scope !== 'daily' && scope !== 'custom') || (feeds !== null && (typeof feeds !== 'string' || scope === 'daily')) ||
    draft.idempotencyKey !== keyFor(windowStart, windowEnd, feeds, scope === 'custom')) throw new Error('초안의 범위와 키를 보존하세요.');
  if (typeof entryCount !== 'number' || !Number.isSafeInteger(entryCount) || entryCount < 0 ||
    (entryCount === 0 ? status !== 'empty' || items.length : status !== 'ok' || !items.length) ||
    items.some((item) => !item.links.length)) throw new Error('조회 건수와 카드, 출처 링크를 확인하세요.');
  return draft;
}

function serialize(draft: Draft) {
  const body = JSON.stringify(draft);
  if (Buffer.byteLength(body) > INGEST_BODY_LIMIT_BYTES) throw new Error('브리핑 크기가 2 MiB를 넘습니다.');
  return body;
}

async function deliver(base: string, token: string, draft: Draft, request: typeof fetch) {
  const body = serialize(draft);
  const response = await request(base + '/api/ingest', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body,
  });
  if (!response.ok) throw new Error('전송 중단 (HTTP ' + response.status + ')');
  const result = await response.json() as IngestResponse;
  if (result.kind !== draft.kind || result.idempotencyKey !== draft.idempotencyKey ||
    !Number.isSafeInteger(result.briefingId) || Number(result.briefingId) < 1 ||
    !['accepted', 'duplicate'].includes(result.status)) throw new Error('브리핑 저장 확인 응답이 일치하지 않습니다.');
  return { status: result.status, briefingId: result.briefingId, idempotencyKey: result.idempotencyKey };
}

/** push는 지정한 한 건만 전송한다. 실패하면 같은 서버의 명시적인 flush로만 재전송한다. */
export async function publish(config: ReturnType<typeof settings>, file: string | undefined, apply: boolean, request: typeof fetch) {
  const body = file ? readFileSync(file, 'utf8') : undefined;
  const draft = body === undefined ? undefined : validate(body);
  if (draft && !apply) return { code: 0, result: { preview: true, idempotencyKey: draft.idempotencyKey, itemCount: draft.payload.items.length } };
  if (apply && !config.token) throw new Error('INGEST_TOKEN이 필요합니다.');
  const queue = openOutbox(config.path, config.base);
  try {
    if (!apply || !config.token) return { code: 0, result: queue.briefings() };
    if (draft && body) {
      queue.enqueue(draft.idempotencyKey, body);
      if (queue.briefing(draft.idempotencyKey) !== body) throw new Error('같은 키의 다른 브리핑이 대기 중입니다.');
    }
    const results = [];
    for (const { idempotencyKey } of draft ? [draft] : queue.briefings()) {
      const pending = queue.briefing(idempotencyKey);
      if (!pending) continue;
      try {
        results.push(await deliver(config.base, config.token, validate(pending), request));
        queue.confirm(idempotencyKey, pending);
      } catch (error) {
        const stopped = error instanceof Error && error.message.startsWith('전송 중단') ? error.message : '브리핑 전송 결과 미확인';
        return { code: 2, result: { results, stopped, pending: queue.briefings().length } };
      }
    }
    return { code: 0, result: { results, pending: queue.briefings().length } };
  } finally { queue.close(); }
}

/** 기존 JSON에는 서버 정보가 없다. 지정한 파일 한 건만 원래 키로 보내고 재시도 원본은 유지한다. */
export async function retryLegacy(config: ReturnType<typeof settings>, file: string, apply: boolean, request: typeof fetch) {
  const contents = readFileSync(file, 'utf8');
  if (Buffer.byteLength(contents) > INGEST_BODY_LIMIT_BYTES) throw new Error('브리핑 크기가 2 MiB를 넘습니다.');
  const raw = JSON.parse(contents);
  const parsed = parseIngestRequest(raw);
  if (!parsed.ok || (parsed.value.kind !== 'briefing.daily' && parsed.value.kind !== 'briefing.last30days')
    || raw.payload.extra?.scope !== undefined) throw new Error('기존 브리핑 JSON 파일을 확인하세요.');
  const draft = parsed.value;
  const { windowStart, windowEnd, items } = draft.payload;
  if (!windowStart || !windowEnd || Date.parse(windowStart) >= Date.parse(windowEnd)) throw new Error('기존 브리핑 기간을 확인하세요.');
  // 과거 요청은 특정 Feed만 조회했는지 확인할 수 없어 자동 일일 진행 위치에서 분리한다.
  const { topic, status } = raw.payload;
  draft.payload.extra = {
    ...draft.payload.extra, scope: 'custom',
    ...(topic !== undefined ? { topic } : {}),
    ...(status !== undefined ? { status } : {}),
  };
  for (const [index, item] of items.entries()) {
    const { signals, highlights, links } = raw.payload.items[index];
    const sources = links.flatMap((link: { source?: unknown }) =>
      typeof link.source === 'string' && link.source.trim() ? [link.source] : []);
    item.extra = {
      ...item.extra,
      ...(signals !== undefined ? { signals } : {}),
      ...(highlights !== undefined ? { highlights } : {}),
      ...(sources.length ? { sources } : {}),
    };
  }
  if (!apply) {
    serialize(draft);
    return { preview: true, idempotencyKey: draft.idempotencyKey, itemCount: items.length };
  }
  if (!config.token) throw new Error('INGEST_TOKEN이 필요합니다.');
  return deliver(config.base, config.token, draft, request);
}
