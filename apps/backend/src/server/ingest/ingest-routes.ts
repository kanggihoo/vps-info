/**
 * 외부 워커(`minipc`, `mac` 등)용 ingest 및 브리핑 조회 API.
 * `POST /api/ingest`는 `tbi_` Bearer 토큰으로 인증하고, `kind`별로 브리핑 스냅샷, 기존 Entry의 본문 저장 또는 Feed 적재를 수행한다.
 * 저장은 `ingest-store.ts`의 `IngestStore`가 맡고, 여기서는 인증·입력 검증과 HTTP 응답만 다룬다.
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { BriefingKind, BriefingListView, IngestEntryDraftInput, IngestRequest, IngestResponse } from '@trendboda/api-types';
import type { EntryDraft } from '../../shared/entry-draft.ts';
import { sendApiError } from '../error-reply.ts';
import { isConfiguredIngestToken, verifyIngestToken } from './ingest-auth.ts';
import { createDrizzleIngestStore, type IngestStore } from './ingest-store.ts';
import { isBriefingKind, parseIngestRequest } from './ingest-validation.ts';
import { INGEST_BODY_LIMIT_BYTES } from '@trendboda/reader/content-policy';

const DEFAULT_BRIEFING_LIMIT = 20;
const MAX_BRIEFING_LIMIT = 100;

/** `POST /api/ingest` 라우트 옵션. */
export type IngestRouteOptions = {
  /** 설정된 `tbi_` 토큰. 비어 있거나 잘못된 형식이면 ingest 엔드포인트는 503으로 닫힌다. */
  ingestToken?: string;
  /** 생략하면 실제 Drizzle + `runFetchAttempt` 저장소를 쓴다. */
  ingestStore?: IngestStore;
};

type FeedEntriesEnvelope = Extract<IngestRequest, { kind: 'feed.entries' }>;
type BriefingEnvelope = Extract<IngestRequest, { kind: BriefingKind }>;

function toEntryDraft(input: IngestEntryDraftInput): EntryDraft {
  return {
    url: input.url,
    title: input.title,
    externalId: input.externalId,
    publishedAt: input.publishedAt ? new Date(input.publishedAt) : undefined,
    author: input.author,
    summary: input.summary,
    extra: input.extra,
    metrics: input.metrics,
    raw: input.raw,
  };
}

function parseOptionalBriefingKind(rawKind: unknown): { ok: true; kind: BriefingKind | undefined } | { ok: false; message: string } {
  if (rawKind === undefined) return { ok: true, kind: undefined };
  if (!isBriefingKind(rawKind)) return { ok: false, message: '지원하지 않는 브리핑 kind입니다.' };
  return { ok: true, kind: rawKind };
}

function parseLimitQuery(rawLimit: unknown): { ok: true; limit: number } | { ok: false; message: string } {
  if (rawLimit === undefined) return { ok: true, limit: DEFAULT_BRIEFING_LIMIT };
  if (typeof rawLimit !== 'string' || !/^\d+$/.test(rawLimit)) {
    return { ok: false, message: `limit는 1~${MAX_BRIEFING_LIMIT} 사이의 정수여야 합니다.` };
  }
  const limit = Number(rawLimit);
  if (limit < 1 || limit > MAX_BRIEFING_LIMIT) {
    return { ok: false, message: `limit는 1~${MAX_BRIEFING_LIMIT} 사이의 정수여야 합니다.` };
  }
  return { ok: true, limit };
}

/** Feed Entry 적재를 Fetch Attempt로 실행하고 결과를 HTTP 응답으로 바꾼다. */
async function replyToFeedEntriesIngest(store: IngestStore, envelope: FeedEntriesEnvelope, reply: FastifyReply) {
  const drafts = envelope.payload.entries.map(toEntryDraft);
  const result = await store.ingestFeedEntries(envelope.payload.feedId, drafts);
  if (result === 'not-found') {
    return sendApiError(reply, 404, `등록되지 않은 Feed입니다: ${envelope.payload.feedId}`);
  }
  if (result.status === 'skipped') {
    return sendApiError(reply, 409, '같은 Feed가 이미 수집 중입니다.');
  }
  if (result.status === 'failed') {
    return sendApiError(reply, 422, '수집 규칙 검증에 실패했습니다.');
  }
  const response: IngestResponse = {
    status: 'accepted',
    idempotencyKey: envelope.idempotencyKey,
    kind: envelope.kind,
    insertedCount: result.inserted,
  };
  return reply.code(201).send(response);
}

/** 브리핑을 저장하고, 새로 저장했으면 201, 같은 idempotency key가 이미 있으면 200으로 응답한다. */
async function replyToBriefingIngest(store: IngestStore, envelope: BriefingEnvelope, reply: FastifyReply) {
  const saved = await store.saveBriefing({
    kind: envelope.kind,
    idempotencyKey: envelope.idempotencyKey,
    schemaVersion: envelope.schemaVersion,
    source: envelope.source,
    payload: envelope.payload,
  });
  const response: IngestResponse = {
    status: saved.status,
    idempotencyKey: envelope.idempotencyKey,
    kind: envelope.kind,
    briefingId: saved.briefingId,
  };
  return reply.code(saved.status === 'accepted' ? 201 : 200).send(response);
}

/** 외부 워커 ingest 및 브리핑 조회 라우트를 등록한다. */
export async function registerIngestRoutes(server: FastifyInstance, options: IngestRouteOptions): Promise<void> {
  const store = options.ingestStore ?? createDrizzleIngestStore();

  server.post('/api/ingest', { bodyLimit: INGEST_BODY_LIMIT_BYTES }, async (request, reply) => {
    if (!isConfiguredIngestToken(options.ingestToken)) {
      return sendApiError(reply, 503, 'Ingest가 비활성화되어 있습니다.');
    }
    if (!verifyIngestToken(request.headers.authorization, options.ingestToken)) {
      return sendApiError(reply, 401, '인증에 실패했습니다.');
    }

    const parsed = parseIngestRequest(request.body);
    if (!parsed.ok) {
      return sendApiError(reply, 400, parsed.message);
    }

    const envelope = parsed.value;
    if (envelope.kind === 'feed.entries') return replyToFeedEntriesIngest(store, envelope, reply);
    if (envelope.kind === 'entry.content') {
      const status = await store.saveEntryContent(envelope.payload);
      if (status === 'mismatch') return sendApiError(reply, 409, '본문을 저장할 Entry와 Feed 또는 URL이 일치하지 않습니다.');
      const response: IngestResponse = { status, kind: envelope.kind, idempotencyKey: envelope.idempotencyKey };
      return reply.code(status === 'accepted' ? 201 : 200).send(response);
    }
    return replyToBriefingIngest(store, envelope, reply);
  });

  server.get<{ Querystring: { kind?: unknown; limit?: unknown } }>('/api/briefings', async (request, reply) => {
    const kindResult = parseOptionalBriefingKind(request.query.kind);
    if (!kindResult.ok) return sendApiError(reply, 400, kindResult.message);
    const limitResult = parseLimitQuery(request.query.limit);
    if (!limitResult.ok) return sendApiError(reply, 400, limitResult.message);

    const briefings = await store.listBriefings({ kind: kindResult.kind, limit: limitResult.limit });
    const body: BriefingListView = { briefings };
    return body;
  });

  server.get<{ Querystring: { kind?: unknown } }>('/api/briefings/latest', async (request, reply) => {
    const kindResult = parseOptionalBriefingKind(request.query.kind);
    if (!kindResult.ok) return sendApiError(reply, 400, kindResult.message);

    const latest = await store.getLatestBriefing(kindResult.kind);
    if (!latest) return sendApiError(reply, 404, '저장된 브리핑이 없습니다.');
    return latest;
  });
}
