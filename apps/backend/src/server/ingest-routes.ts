/**
 * 외부 워커(`minipc`, `mac` 등)용 ingest 및 브리핑 조회 API.
 * `POST /api/ingest`는 `tbi_` Bearer 토큰으로 인증하고, `kind`별로 브리핑 스냅샷 또는 `planFetchResult` 기반 Feed 적재를 수행한다.
 */
import { and, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type {
  BriefingKind,
  BriefingListView,
  BriefingPayload,
  BriefingView,
  IngestEntryDraftInput,
  IngestResponse,
  IngestSource,
} from '@trendboda/api-types';
import { runFetchAttempt, type FetchAttemptResult } from '../collector/fetch-attempt.ts';
import type { EntryDraft } from '../collector/handlers/define-handler.ts';
import { database } from '../db/database-client.ts';
import { briefing } from '../db/schema.ts';
import { findFeedDefinition } from '../feed-definitions.ts';
import { isConfiguredIngestToken, verifyIngestToken } from './ingest-auth.ts';
import { isBriefingKind, parseIngestRequest } from './ingest-validation.ts';

const INGEST_BODY_LIMIT_BYTES = 2 * 1024 * 1024;
const DEFAULT_BRIEFING_LIMIT = 20;
const MAX_BRIEFING_LIMIT = 100;
const MAX_TOPIC_QUERY_LENGTH = 100;

/** 브리핑 저장 입력. */
export type SaveBriefingInput = {
  kind: BriefingKind;
  idempotencyKey: string;
  schemaVersion: 1;
  source: IngestSource;
  payload: BriefingPayload;
};

/** `ingest-routes`가 사용하는 저장소 추상화. 단위 테스트에서는 가짜 구현을 주입한다. */
export type IngestStore = {
  saveBriefing: (input: SaveBriefingInput) => Promise<{ status: 'accepted' | 'duplicate'; briefingId: number }>;
  listBriefings: (options: { kind?: BriefingKind; topic?: string; limit: number }) => Promise<BriefingView[]>;
  getLatestBriefing: (options: { kind?: BriefingKind; topic?: string }) => Promise<BriefingView | null>;
  ingestFeedEntries: (feedId: string, drafts: EntryDraft[]) => Promise<FetchAttemptResult | 'not-found'>;
};

/** `POST /api/ingest` 라우트 옵션. */
export type IngestRouteOptions = {
  /** 설정된 `tbi_` 토큰. 비어 있거나 잘못된 형식이면 ingest 엔드포인트는 503으로 닫힌다. */
  ingestToken?: string;
  /** 생략하면 실제 Drizzle + `runFetchAttempt` 저장소를 쓴다. */
  ingestStore?: IngestStore;
};

const briefingColumns = {
  id: briefing.id,
  kind: briefing.kind,
  topic: briefing.topic,
  status: briefing.status,
  idempotencyKey: briefing.idempotencyKey,
  workerId: briefing.workerId,
  generatedAt: briefing.generatedAt,
  receivedAt: briefing.receivedAt,
  title: briefing.title,
  summary: briefing.summary,
  windowStart: briefing.windowStart,
  windowEnd: briefing.windowEnd,
  items: briefing.items,
  extra: briefing.extra,
};

function toBriefingView(row: typeof briefing.$inferSelect | Omit<typeof briefing.$inferSelect, 'schemaVersion'>): BriefingView {
  return {
    id: row.id,
    kind: row.kind,
    topic: row.topic ?? null,
    status: row.status,
    idempotencyKey: row.idempotencyKey,
    workerId: row.workerId,
    generatedAt: row.generatedAt.toISOString(),
    receivedAt: row.receivedAt.toISOString(),
    title: row.title,
    summary: row.summary,
    windowStart: row.windowStart?.toISOString() ?? null,
    windowEnd: row.windowEnd?.toISOString() ?? null,
    items: row.items,
    extra: row.extra ?? null,
  };
}

function buildBriefingFilter(kind?: BriefingKind, topic?: string) {
  const conditions = [
    ...(kind ? [eq(briefing.kind, kind)] : []),
    ...(topic ? [eq(briefing.topic, topic)] : []),
  ];
  return conditions.length > 0 ? and(...conditions) : undefined;
}

/** 실제 PostgreSQL과 `runFetchAttempt`를 사용하는 기본 저장소를 만든다. */
export function createDrizzleIngestStore(): IngestStore {
  return {
    async saveBriefing(input) {
      const inserted = await database
        .insert(briefing)
        .values({
          kind: input.kind,
          topic: input.payload.topic ?? null,
          status: input.payload.status ?? 'ok',
          idempotencyKey: input.idempotencyKey,
          schemaVersion: input.schemaVersion,
          workerId: input.source.workerId,
          generatedAt: new Date(input.source.generatedAt),
          title: input.payload.title,
          summary: input.payload.summary,
          windowStart: input.payload.windowStart ? new Date(input.payload.windowStart) : null,
          windowEnd: input.payload.windowEnd ? new Date(input.payload.windowEnd) : null,
          items: input.payload.items,
          extra: input.payload.extra ?? null,
        })
        .onConflictDoNothing({ target: briefing.idempotencyKey })
        .returning({ id: briefing.id });
      if (inserted[0]) return { status: 'accepted', briefingId: inserted[0].id };
      const [existing] = await database
        .select({ id: briefing.id })
        .from(briefing)
        .where(eq(briefing.idempotencyKey, input.idempotencyKey))
        .limit(1);
      if (!existing) throw new Error(`중복된 브리핑을 조회하지 못했습니다: ${input.idempotencyKey}`);
      return { status: 'duplicate', briefingId: existing.id };
    },

    async listBriefings({ kind, topic, limit }) {
      const filter = buildBriefingFilter(kind, topic);
      const baseQuery = database.select(briefingColumns).from(briefing);
      const rows = await (filter ? baseQuery.where(filter) : baseQuery)
        .orderBy(desc(briefing.generatedAt), desc(briefing.id))
        .limit(limit);
      return rows.map(toBriefingView);
    },

    async getLatestBriefing({ kind, topic }) {
      const filter = buildBriefingFilter(kind, topic);
      const baseQuery = database.select(briefingColumns).from(briefing);
      const [row] = await (filter ? baseQuery.where(filter) : baseQuery)
        .orderBy(desc(briefing.generatedAt), desc(briefing.id))
        .limit(1);
      return row ? toBriefingView(row) : null;
    },

    async ingestFeedEntries(feedId, drafts) {
      const definition = findFeedDefinition(feedId);
      if (!definition) return 'not-found';
      return runFetchAttempt(definition, async () => drafts);
    },
  };
}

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

function parseOptionalTopic(rawTopic: unknown): { ok: true; topic: string | undefined } | { ok: false; message: string } {
  if (rawTopic === undefined) return { ok: true, topic: undefined };
  if (typeof rawTopic !== 'string') return { ok: false, message: 'topic은 문자열이어야 합니다.' };
  const trimmed = rawTopic.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_TOPIC_QUERY_LENGTH) {
    return { ok: false, message: `topic은 1~${MAX_TOPIC_QUERY_LENGTH}자여야 합니다.` };
  }
  return { ok: true, topic: trimmed };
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

/** 외부 워커 ingest 및 브리핑 조회 라우트를 등록한다. */
export async function registerIngestRoutes(server: FastifyInstance, options: IngestRouteOptions): Promise<void> {
  const store = options.ingestStore ?? createDrizzleIngestStore();

  server.post('/api/ingest', { bodyLimit: INGEST_BODY_LIMIT_BYTES }, async (request, reply) => {
    if (!isConfiguredIngestToken(options.ingestToken)) {
      return reply.code(503).send({ message: 'Ingest가 비활성화되어 있습니다.' });
    }
    if (!verifyIngestToken(request.headers.authorization, options.ingestToken)) {
      return reply.code(401).send({ message: '인증에 실패했습니다.' });
    }

    const parsed = parseIngestRequest(request.body);
    if (!parsed.ok) {
      return reply.code(400).send({ message: parsed.message });
    }

    const envelope = parsed.value;
    if (envelope.kind === 'feed.entries') {
      const drafts = envelope.payload.entries.map(toEntryDraft);
      const result = await store.ingestFeedEntries(envelope.payload.feedId, drafts);
      if (result === 'not-found') {
        return reply.code(404).send({ message: `등록되지 않은 Feed입니다: ${envelope.payload.feedId}` });
      }
      if (result.status === 'skipped') {
        return reply.code(409).send({ message: '같은 Feed가 이미 수집 중입니다.' });
      }
      if (result.status === 'failed') {
        return reply.code(422).send({ message: '수집 규칙 검증에 실패했습니다.' });
      }
      const response: IngestResponse = {
        status: 'accepted',
        idempotencyKey: envelope.idempotencyKey,
        kind: envelope.kind,
        insertedCount: result.inserted,
      };
      return reply.code(201).send(response);
    }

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
  });

  server.get<{ Querystring: { kind?: unknown; topic?: unknown; limit?: unknown } }>('/api/briefings', async (request, reply) => {
    const kindResult = parseOptionalBriefingKind(request.query.kind);
    if (!kindResult.ok) return reply.code(400).send({ message: kindResult.message });
    const topicResult = parseOptionalTopic(request.query.topic);
    if (!topicResult.ok) return reply.code(400).send({ message: topicResult.message });
    const limitResult = parseLimitQuery(request.query.limit);
    if (!limitResult.ok) return reply.code(400).send({ message: limitResult.message });

    const briefings = await store.listBriefings({ kind: kindResult.kind, topic: topicResult.topic, limit: limitResult.limit });
    const body: BriefingListView = { briefings };
    return body;
  });

  server.get<{ Querystring: { kind?: unknown; topic?: unknown } }>('/api/briefings/latest', async (request, reply) => {
    const kindResult = parseOptionalBriefingKind(request.query.kind);
    if (!kindResult.ok) return reply.code(400).send({ message: kindResult.message });
    const topicResult = parseOptionalTopic(request.query.topic);
    if (!topicResult.ok) return reply.code(400).send({ message: topicResult.message });

    const latest = await store.getLatestBriefing({ kind: kindResult.kind, topic: topicResult.topic });
    if (!latest) return reply.code(404).send({ message: '저장된 브리핑이 없습니다.' });
    return latest;
  });
}
