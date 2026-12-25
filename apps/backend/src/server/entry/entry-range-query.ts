/**
 * `GET /api/entries` 기간 범위 조회 쿼리 파서.
 * `First Seen`(`[from, to)`) 기준으로 전체 또는 지정된 Feed들의 Entry를 페이지네이션한다.
 */

export const DEFAULT_ENTRY_RANGE_LIMIT = 200;
export const MAX_ENTRY_RANGE_LIMIT = 500;
export const MAX_ENTRY_RANGE_DAYS = 31;

const MAX_ENTRY_RANGE_MS = MAX_ENTRY_RANGE_DAYS * 24 * 60 * 60 * 1000;

/** 검증을 통과한 `GET /api/entries` 조회 조건. */
export type EntryRangeQuery = {
  from: Date;
  to: Date;
  feedIds: string[];
  limit: number;
  afterId: number | undefined;
};

/** 파싱 결과. */
export type EntryRangeParseResult = { ok: true; value: EntryRangeQuery } | { ok: false; message: string };

function parseIsoDate(raw: unknown, field: string): { ok: true; value: Date } | { ok: false; message: string } {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return { ok: false, message: `${field}는 유효한 ISO 날짜 문자열이어야 합니다.` };
  }
  const timestamp = Date.parse(raw.trim());
  if (Number.isNaN(timestamp)) {
    return { ok: false, message: `${field}는 유효한 ISO 날짜 문자열이어야 합니다.` };
  }
  return { ok: true, value: new Date(timestamp) };
}

function parsePositiveInteger(
  raw: unknown,
  field: string,
  min: number,
  max: number | undefined,
): { ok: true; value: number } | { ok: false; message: string } {
  const parsed = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : Number.NaN;
  if (!Number.isSafeInteger(parsed) || parsed < min || (max !== undefined && parsed > max)) {
    const rangeText = max === undefined ? `${min} 이상` : `${min}~${max} 사이`;
    return { ok: false, message: `${field}는 ${rangeText}의 정수여야 합니다.` };
  }
  return { ok: true, value: parsed };
}

function parseFeedIds(raw: unknown, declaredFeedIds: readonly string[]): { ok: true; value: string[] } | { ok: false; message: string } {
  if (raw === undefined) return { ok: true, value: [...declaredFeedIds] };
  if (typeof raw !== 'string') return { ok: false, message: 'feedId는 문자열이어야 합니다.' };
  const requested = [...new Set(raw.split(',').map((item) => item.trim()).filter((item) => item.length > 0))];
  if (requested.length === 0) return { ok: false, message: 'feedId가 비어 있습니다.' };
  const declaredSet = new Set(declaredFeedIds);
  const unknown = requested.find((id) => !declaredSet.has(id));
  if (unknown !== undefined) return { ok: false, message: `등록되지 않은 feedId입니다: ${unknown}` };
  return { ok: true, value: requested };
}

/** `GET /api/entries` 쿼리 파라미터를 검증하고 `EntryRangeQuery`로 변환한다. */
export function parseEntryRangeQuery(query: Record<string, unknown>, declaredFeedIds: readonly string[]): EntryRangeParseResult {
  const missing = query.contentStatus === 'missing';
  if (query.contentStatus !== undefined && !missing) return { ok: false, message: 'contentStatus는 missing만 지원합니다.' };
  const fromResult = parseIsoDate(missing && query.from === undefined ? '1970-01-01T00:00:00Z' : query.from, 'from');
  if (!fromResult.ok) return fromResult;
  const toResult = parseIsoDate(missing && query.to === undefined ? new Date().toISOString() : query.to, 'to');
  if (!toResult.ok) return toResult;

  if (fromResult.value >= toResult.value) {
    return { ok: false, message: 'from은 to보다 이전 시각이어야 합니다.' };
  }
  if (!missing && toResult.value.getTime() - fromResult.value.getTime() > MAX_ENTRY_RANGE_MS) {
    return { ok: false, message: `조회 기간은 최대 ${MAX_ENTRY_RANGE_DAYS}일까지 지정할 수 있습니다.` };
  }

  const page = parsePage(query, declaredFeedIds);
  if (!page.ok) return page;
  return { ok: true, value: { ...page.value, from: fromResult.value, to: toResult.value } };
}

type Page = Pick<EntryRangeQuery, 'feedIds' | 'limit' | 'afterId'>;
type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

function parsePage(query: Record<string, unknown>, declaredFeedIds: readonly string[]): Parsed<Page> {
  const feedIdsResult = parseFeedIds(query.feedId, declaredFeedIds);
  if (!feedIdsResult.ok) return feedIdsResult;

  let limit = DEFAULT_ENTRY_RANGE_LIMIT;
  if (query.limit !== undefined) {
    const limitResult = parsePositiveInteger(query.limit, 'limit', 1, MAX_ENTRY_RANGE_LIMIT);
    if (!limitResult.ok) return limitResult;
    limit = limitResult.value;
  }

  let afterId: number | undefined;
  if (query.afterId !== undefined) {
    const afterIdResult = parsePositiveInteger(query.afterId, 'afterId', 1, undefined);
    if (!afterIdResult.ok) return afterIdResult;
    afterId = afterIdResult.value;
  }

  return { ok: true, value: { feedIds: feedIdsResult.value, limit, afterId } };
}

/** 게시일과 id를 함께 사용해 같은 시각의 글도 빠짐없이 이어 받는다. */
export type PublishedQuery = Page & { from?: Date; to?: Date; afterDate?: Date };

/** 기간 없이 최신 글만 볼 때는 단일 Feed로 한정한다. */
export function parsePublishedQuery(query: Record<string, unknown>, declaredFeedIds: readonly string[]): Parsed<PublishedQuery> {
  if (query.contentStatus !== undefined) return { ok: false, message: '미수집 조회에는 First Seen을 사용하세요.' };
  const ranged = query.from !== undefined || query.to !== undefined;
  const page = ranged ? parseEntryRangeQuery(query, declaredFeedIds) : parsePage(query, declaredFeedIds);
  if (!page.ok) return page;
  if (!ranged && (!query.feedId || page.value.feedIds.length !== 1)) return { ok: false, message: '기간 또는 단일 Feed가 필요합니다.' };
  if ((page.value.afterId === undefined) !== (query.afterDate === undefined)) {
    return { ok: false, message: 'afterDate와 afterId를 함께 지정하세요.' };
  }
  if (query.afterDate === undefined) return page;
  const after = parseIsoDate(query.afterDate, 'afterDate');
  if (!after.ok) return after;
  return { ok: true, value: { ...page.value, afterDate: after.value } };
}
