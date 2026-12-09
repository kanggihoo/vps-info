/**
 * `POST /api/ingest` 요청 본문 검증기.
 * 공통 Envelope(`schemaVersion`, `idempotencyKey`, `source`, `kind`)를 먼저 확인한 뒤 `kind`별 payload를 검증한다.
 */
import type {
  BriefingHighlight,
  BriefingItem,
  BriefingKind,
  BriefingLink,
  BriefingPayload,
  BriefingStatus,
  FeedEntriesPayload,
  IngestEntryDraftInput,
  IngestRequest,
} from '@trendboda/api-types';

const MAX_IDEMPOTENCY_KEY_LENGTH = 200;
const MAX_WORKER_ID_LENGTH = 100;
const MAX_TOPIC_LENGTH = 100;
const BRIEFING_STATUSES: ReadonlySet<string> = new Set<BriefingStatus>(['ok', 'partial', 'empty']);

/** 검증 결과. 성공 시 좁혀진 `IngestRequest`를 돌려준다. */
export type ValidationResult<T> = { ok: true; value: T } | { ok: false; message: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNonEmptyString(value: unknown, field: string, maxLength?: number): ValidationResult<string> {
  if (typeof value !== 'string') return { ok: false, message: `${field}는 문자열이어야 합니다.` };
  const trimmed = value.trim();
  if (trimmed.length === 0) return { ok: false, message: `${field}는 비어 있을 수 없습니다.` };
  if (maxLength !== undefined && trimmed.length > maxLength) {
    return { ok: false, message: `${field}는 ${maxLength}자를 넘을 수 없습니다.` };
  }
  return { ok: true, value: trimmed };
}

function readIsoDateString(value: unknown, field: string): ValidationResult<string> {
  const stringResult = readNonEmptyString(value, field);
  if (!stringResult.ok) return stringResult;
  if (Number.isNaN(Date.parse(stringResult.value))) {
    return { ok: false, message: `${field}는 유효한 ISO 날짜 문자열이어야 합니다.` };
  }
  return stringResult;
}

function readNullableIsoDateString(value: unknown, field: string): ValidationResult<string | null> {
  if (value === null || value === undefined) return { ok: true, value: null };
  return readIsoDateString(value, field);
}

function readHttpUrl(value: unknown, field: string): ValidationResult<string> {
  const stringResult = readNonEmptyString(value, field);
  if (!stringResult.ok) return stringResult;
  try {
    const parsed = new URL(stringResult.value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, message: `${field}는 http 또는 https URL이어야 합니다.` };
    }
    return { ok: true, value: stringResult.value };
  } catch {
    return { ok: false, message: `${field}는 유효한 URL이어야 합니다.` };
  }
}

function readOptionalRecord(value: unknown, field: string): ValidationResult<Record<string, unknown> | undefined> {
  if (value === undefined) return { ok: true, value: undefined };
  if (!isPlainObject(value)) return { ok: false, message: `${field}는 객체여야 합니다.` };
  return { ok: true, value };
}

function parseBriefingLink(value: unknown, indexLabel: string): ValidationResult<BriefingLink> {
  if (!isPlainObject(value)) return { ok: false, message: `${indexLabel}은 객체여야 합니다.` };
  const title = readNonEmptyString(value.title, `${indexLabel}.title`);
  if (!title.ok) return title;
  const url = readHttpUrl(value.url, `${indexLabel}.url`);
  if (!url.ok) return url;
  let source: string | undefined;
  if (value.source !== undefined) {
    const sourceResult = readNonEmptyString(value.source, `${indexLabel}.source`);
    if (!sourceResult.ok) return sourceResult;
    source = sourceResult.value;
  }
  if (value.entryId !== undefined && value.entryId !== null && (typeof value.entryId !== 'number' || !Number.isInteger(value.entryId))) {
    return { ok: false, message: `${indexLabel}.entryId는 정수 또는 null이어야 합니다.` };
  }
  return {
    ok: true,
    value: {
      title: title.value,
      url: url.value,
      ...(source !== undefined ? { source } : {}),
      ...(value.entryId !== undefined ? { entryId: value.entryId } : {}),
    },
  };
}

function parseSignals(value: unknown, field: string): ValidationResult<Record<string, number | string> | undefined> {
  if (value === undefined) return { ok: true, value: undefined };
  if (!isPlainObject(value)) return { ok: false, message: `${field}는 객체여야 합니다.` };
  const parsed: Record<string, number | string> = {};
  for (const [key, entryValue] of Object.entries(value)) {
    if (typeof entryValue === 'number') {
      if (!Number.isFinite(entryValue)) return { ok: false, message: `${field}.${key}는 유한한 숫자여야 합니다.` };
      parsed[key] = entryValue;
    } else if (typeof entryValue === 'string' && entryValue.trim().length > 0) {
      parsed[key] = entryValue.trim();
    } else {
      return { ok: false, message: `${field}.${key}는 숫자 또는 비어 있지 않은 문자열이어야 합니다.` };
    }
  }
  return { ok: true, value: parsed };
}

function parseHighlights(value: unknown, field: string): ValidationResult<BriefingHighlight[] | undefined> {
  if (value === undefined) return { ok: true, value: undefined };
  if (!Array.isArray(value)) return { ok: false, message: `${field}는 배열이어야 합니다.` };
  const parsed: BriefingHighlight[] = [];
  for (const [index, rawHighlight] of value.entries()) {
    const itemLabel = `${field}[${index}]`;
    if (!isPlainObject(rawHighlight)) return { ok: false, message: `${itemLabel}은 객체여야 합니다.` };
    const labelResult = readNonEmptyString(rawHighlight.label, `${itemLabel}.label`);
    if (!labelResult.ok) return labelResult;
    const textResult = readNonEmptyString(rawHighlight.text, `${itemLabel}.text`);
    if (!textResult.ok) return textResult;
    parsed.push({ label: labelResult.value, text: textResult.value });
  }
  return { ok: true, value: parsed };
}

function parseBriefingItem(value: unknown, index: number): ValidationResult<BriefingItem> {
  const label = `payload.items[${index}]`;
  if (!isPlainObject(value)) return { ok: false, message: `${label}은 객체여야 합니다.` };
  const title = readNonEmptyString(value.title, `${label}.title`);
  if (!title.ok) return title;
  const summary = readNonEmptyString(value.summary, `${label}.summary`);
  if (!summary.ok) return summary;

  let tags: string[] | undefined;
  if (value.tags !== undefined) {
    if (!Array.isArray(value.tags) || value.tags.some((tag) => typeof tag !== 'string' || tag.trim().length === 0)) {
      return { ok: false, message: `${label}.tags는 비어 있지 않은 문자열 배열이어야 합니다.` };
    }
    tags = value.tags.map((tag) => tag.trim());
  }

  if (!Array.isArray(value.links)) return { ok: false, message: `${label}.links는 배열이어야 합니다.` };
  const links: BriefingLink[] = [];
  for (const [linkIndex, rawLink] of value.links.entries()) {
    const parsedLink = parseBriefingLink(rawLink, `${label}.links[${linkIndex}]`);
    if (!parsedLink.ok) return parsedLink;
    links.push(parsedLink.value);
  }

  const signals = parseSignals(value.signals, `${label}.signals`);
  if (!signals.ok) return signals;

  const highlights = parseHighlights(value.highlights, `${label}.highlights`);
  if (!highlights.ok) return highlights;

  const extra = readOptionalRecord(value.extra, `${label}.extra`);
  if (!extra.ok) return extra;

  return {
    ok: true,
    value: {
      title: title.value,
      summary: summary.value,
      ...(tags !== undefined ? { tags } : {}),
      links,
      ...(signals.value !== undefined ? { signals: signals.value } : {}),
      ...(highlights.value !== undefined ? { highlights: highlights.value } : {}),
      ...(extra.value !== undefined ? { extra: extra.value } : {}),
    },
  };
}

function parseBriefingPayload(value: unknown): ValidationResult<BriefingPayload> {
  if (!isPlainObject(value)) return { ok: false, message: 'payload는 객체여야 합니다.' };

  let topic: string | null | undefined;
  if (value.topic === null) {
    topic = null;
  } else if (value.topic !== undefined) {
    const topicResult = readNonEmptyString(value.topic, 'payload.topic', MAX_TOPIC_LENGTH);
    if (!topicResult.ok) return topicResult;
    topic = topicResult.value;
  }

  let status: BriefingStatus | undefined;
  if (value.status !== undefined) {
    if (typeof value.status !== 'string' || !BRIEFING_STATUSES.has(value.status)) {
      return { ok: false, message: 'payload.status는 ok, partial, empty 중 하나여야 합니다.' };
    }
    status = value.status as BriefingStatus;
  }

  const title = readNonEmptyString(value.title, 'payload.title');
  if (!title.ok) return title;
  const summary = readNonEmptyString(value.summary, 'payload.summary');
  if (!summary.ok) return summary;
  const windowStart = readNullableIsoDateString(value.windowStart, 'payload.windowStart');
  if (!windowStart.ok) return windowStart;
  const windowEnd = readNullableIsoDateString(value.windowEnd, 'payload.windowEnd');
  if (!windowEnd.ok) return windowEnd;

  if (!Array.isArray(value.items)) return { ok: false, message: 'payload.items는 배열이어야 합니다.' };
  const items: BriefingItem[] = [];
  for (const [index, rawItem] of value.items.entries()) {
    const parsedItem = parseBriefingItem(rawItem, index);
    if (!parsedItem.ok) return parsedItem;
    items.push(parsedItem.value);
  }

  const extra = readOptionalRecord(value.extra, 'payload.extra');
  if (!extra.ok) return extra;

  return {
    ok: true,
    value: {
      ...(topic !== undefined ? { topic } : {}),
      ...(status !== undefined ? { status } : {}),
      title: title.value,
      summary: summary.value,
      windowStart: windowStart.value,
      windowEnd: windowEnd.value,
      items,
      ...(extra.value !== undefined ? { extra: extra.value } : {}),
    },
  };
}

function parseEntryDraftInput(value: unknown, index: number): ValidationResult<IngestEntryDraftInput> {
  const label = `payload.entries[${index}]`;
  if (!isPlainObject(value)) return { ok: false, message: `${label}은 객체여야 합니다.` };
  const url = readHttpUrl(value.url, `${label}.url`);
  if (!url.ok) return url;
  const title = readNonEmptyString(value.title, `${label}.title`);
  if (!title.ok) return title;
  if (value.raw === undefined) return { ok: false, message: `${label}.raw는 필수입니다.` };

  const optionalStrings: Array<['externalId' | 'author' | 'summary', string]> = [
    ['externalId', `${label}.externalId`],
    ['author', `${label}.author`],
    ['summary', `${label}.summary`],
  ];
  const parsed: IngestEntryDraftInput = { url: url.value, title: title.value, raw: value.raw };

  for (const [key, fieldName] of optionalStrings) {
    const rawField = value[key];
    if (rawField !== undefined) {
      const checked = readNonEmptyString(rawField, fieldName);
      if (!checked.ok) return checked;
      parsed[key] = checked.value;
    }
  }

  if (value.publishedAt !== undefined) {
    const publishedAt = readIsoDateString(value.publishedAt, `${label}.publishedAt`);
    if (!publishedAt.ok) return publishedAt;
    parsed.publishedAt = publishedAt.value;
  }

  const extra = readOptionalRecord(value.extra, `${label}.extra`);
  if (!extra.ok) return extra;
  if (extra.value !== undefined) parsed.extra = extra.value;

  const metrics = readOptionalRecord(value.metrics, `${label}.metrics`);
  if (!metrics.ok) return metrics;
  if (metrics.value !== undefined) parsed.metrics = metrics.value;

  return { ok: true, value: parsed };
}

function parseFeedEntriesPayload(value: unknown): ValidationResult<FeedEntriesPayload> {
  if (!isPlainObject(value)) return { ok: false, message: 'payload는 객체여야 합니다.' };
  const feedId = readNonEmptyString(value.feedId, 'payload.feedId');
  if (!feedId.ok) return feedId;
  if (!Array.isArray(value.entries)) return { ok: false, message: 'payload.entries는 배열이어야 합니다.' };

  const entries: IngestEntryDraftInput[] = [];
  for (const [index, rawEntry] of value.entries.entries()) {
    const parsedEntry = parseEntryDraftInput(rawEntry, index);
    if (!parsedEntry.ok) return parsedEntry;
    entries.push(parsedEntry.value);
  }
  return { ok: true, value: { feedId: feedId.value, entries } };
}

const BRIEFING_KINDS: ReadonlySet<string> = new Set<BriefingKind>(['briefing.daily', 'briefing.last30days']);

/** `kind` 쿼리 파라미터가 유효한 브리핑 종류인지 판별한다. */
export function isBriefingKind(value: unknown): value is BriefingKind {
  return typeof value === 'string' && BRIEFING_KINDS.has(value);
}

/**
 * `POST /api/ingest` 요청 본문을 검증하고 정규화된 `IngestRequest`로 변환한다.
 */
export function parseIngestRequest(body: unknown): ValidationResult<IngestRequest> {
  if (!isPlainObject(body)) return { ok: false, message: '요청 본문은 JSON 객체여야 합니다.' };
  if (body.schemaVersion !== 1) return { ok: false, message: '지원하지 않는 schemaVersion입니다. (1만 지원)' };

  const idempotencyKey = readNonEmptyString(body.idempotencyKey, 'idempotencyKey', MAX_IDEMPOTENCY_KEY_LENGTH);
  if (!idempotencyKey.ok) return idempotencyKey;

  if (!isPlainObject(body.source)) return { ok: false, message: 'source는 객체여야 합니다.' };
  const workerId = readNonEmptyString(body.source.workerId, 'source.workerId', MAX_WORKER_ID_LENGTH);
  if (!workerId.ok) return workerId;
  const generatedAt = readIsoDateString(body.source.generatedAt, 'source.generatedAt');
  if (!generatedAt.ok) return generatedAt;

  const source = { workerId: workerId.value, generatedAt: generatedAt.value };

  if (isBriefingKind(body.kind)) {
    const payload = parseBriefingPayload(body.payload);
    if (!payload.ok) return payload;
    return {
      ok: true,
      value: {
        schemaVersion: 1,
        idempotencyKey: idempotencyKey.value,
        source,
        kind: body.kind,
        payload: payload.value,
      },
    };
  }

  if (body.kind === 'feed.entries') {
    const payload = parseFeedEntriesPayload(body.payload);
    if (!payload.ok) return payload;
    return {
      ok: true,
      value: {
        schemaVersion: 1,
        idempotencyKey: idempotencyKey.value,
        source,
        kind: 'feed.entries',
        payload: payload.value,
      },
    };
  }

  return { ok: false, message: '지원하지 않는 kind입니다.' };
}
