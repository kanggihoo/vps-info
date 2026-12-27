/**
 * 외부 워커 ingest와 브리핑 조회가 쓰는 저장소. 기본 구현은 PostgreSQL(Drizzle)과 `runFetchAttempt`를 쓴다.
 * 라우트(`ingest-routes.ts`)는 이 추상화만 보고, 단위 테스트에서는 가짜 구현을 주입한다.
 */
import { saveEntryContent } from './save-entry-content.ts';
import { desc, eq } from 'drizzle-orm';
import type { BriefingKind, BriefingPayload, BriefingView, IngestSource } from '@trendboda/api-types';
import { runFetchAttempt, type FetchAttemptResult } from '../../shared/fetch-attempt.ts';
import type { EntryDraft } from '../../shared/entry-draft.ts';
import { database } from '../../db/database-client.ts';
import { briefing, feed } from '../../db/schema.ts';
import { findFeedDefinition } from '../../feed-definitions.ts';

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
  saveEntryContent: typeof saveEntryContent;
  saveBriefing: (input: SaveBriefingInput) => Promise<{ status: 'accepted' | 'duplicate'; briefingId: number }>;
  listBriefings: (options: { kind?: BriefingKind; limit: number }) => Promise<BriefingView[]>;
  getLatestBriefing: (kind?: BriefingKind) => Promise<BriefingView | null>;
  ingestFeedEntries: (feedId: string, drafts: EntryDraft[]) => Promise<FetchAttemptResult | 'not-found'>;
};

const briefingColumns = {
  id: briefing.id,
  kind: briefing.kind,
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

/** 실제 PostgreSQL과 `runFetchAttempt`를 사용하는 기본 저장소를 만든다. */
export function createDrizzleIngestStore(): IngestStore {
  return {
    saveEntryContent,
    async saveBriefing(input) {
      const inserted = await database
        .insert(briefing)
        .values({
          kind: input.kind,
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

    async listBriefings({ kind, limit }) {
      const baseQuery = database.select(briefingColumns).from(briefing);
      const rows = await (kind ? baseQuery.where(eq(briefing.kind, kind)) : baseQuery)
        .orderBy(desc(briefing.generatedAt), desc(briefing.id))
        .limit(limit);
      return rows.map(toBriefingView);
    },

    async getLatestBriefing(kind) {
      const baseQuery = database.select(briefingColumns).from(briefing);
      const [row] = await (kind ? baseQuery.where(eq(briefing.kind, kind)) : baseQuery)
        .orderBy(desc(briefing.generatedAt), desc(briefing.id))
        .limit(1);
      return row ? toBriefingView(row) : null;
    },

    async ingestFeedEntries(feedId, drafts) {
      const definition = findFeedDefinition(feedId);
      // 외부 ingest가 수집기 전용 토픽의 발행·예약·취소 명령을 만들 수 없게 한다.
      if (!definition || definition.notification) return 'not-found';
      const result = await runFetchAttempt(definition, async () => drafts);
      if (result.status === 'skipped') {
        const [registered] = await database.select({ id: feed.id }).from(feed).where(eq(feed.id, feedId));
        if (!registered) return 'not-found';
      }
      return result;
    },
  };
}
