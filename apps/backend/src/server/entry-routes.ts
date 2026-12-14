/**
 * Entry 단위 API: Entry 하나 조회, Opened At 기록, Bookmark 토글, Bookmark 목록, 원문 읽기, 번역(ADR-0011, ADR-0019).
 */
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ApiErrorBody, BookmarkedEntryView, EntryRangePage, FeedTitledEntryView, ReaderView, TranslationView } from '@trendboda/api-types';
import { database } from '../db/database-client.ts';
import { entry, entryContent, entryTranslation } from '../db/schema.ts';
import { feedDefinitions, findFeedDefinition } from '../feed-definitions.ts';
import { type TextTranslator, TranslationFailure } from './deepl-translator.ts';
import { type EntryRangeQuery, parseEntryRangeQuery } from './entry-range-query.ts';
import { contentJoin, entryViewColumns, toEntryView, translationJoin } from './entry-view.ts';
import { type OriginalPageFetcher, ReaderFailure } from './original-page.ts';
import { isWantedJobUrl } from './wanted-job-page.ts';
import { readOriginal } from './readable-content.ts';

/** Bookmark 목록에서 돌려주는 최대 개수. ponytail: 넘치면 페이지를 나눈다. */
const MAX_BOOKMARK_COUNT = 500;

const entryIdParamsSchema = {
  type: 'object',
  required: ['entryId'],
  properties: { entryId: { type: 'integer', minimum: 1 } },
} as const;

type EntryIdRequest = { Params: { entryId: number } };

/** Entry 라우트가 바깥 세계와 닿는 곳. 테스트에서는 가짜를 넣는다. */
export type EntryRouteOptions = {
  fetchOriginalPage: OriginalPageFetcher;
  /** DeepL 번역 함수. 키가 없으면 비워 두고, 번역 요청에 503으로 응답한다. */
  translateTexts: TextTranslator | undefined;
  /** 기간 범위 조회 구현. 생략하면 DB를 직접 조회한다. */
  listEntriesByRange?: (query: EntryRangeQuery) => Promise<EntryRangePage>;
};

async function queryEntriesByRange(query: EntryRangeQuery): Promise<EntryRangePage> {
  if (query.feedIds.length === 0) return { entries: [], nextAfterId: null };
  const conditions = [
    gte(entry.firstSeenAt, query.from),
    lt(entry.firstSeenAt, query.to),
    inArray(entry.feedId, query.feedIds),
    ...(query.afterId !== undefined ? [gt(entry.id, query.afterId)] : []),
  ];
  const rows = await database
    .select(entryViewColumns)
    .from(entry)
    .leftJoin(entryTranslation, translationJoin)
    .leftJoin(entryContent, contentJoin)
    .where(and(...conditions))
    .orderBy(asc(entry.id))
    .limit(query.limit + 1);
  const hasMore = rows.length > query.limit;
  const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
  const entries = pageRows.map((row) => ({ ...toEntryView(row), feedTitle: feedTitleOf(row.feedId) }));
  return { entries, nextAfterId: hasMore ? (entries.at(-1)?.id ?? null) : null };
}

/** 선언에 없는 Feed의 Entry는 Feed id를 이름 대신 보인다. */
function feedTitleOf(feedId: string): string {
  return findFeedDefinition(feedId)?.title ?? feedId;
}

const entryNotFound = { message: 'Entry가 없습니다' } satisfies ApiErrorBody;

/** 한 행이라도 바뀌었으면 204, 해당 Entry가 없으면 404로 응답한다. */
function replyByUpdatedCount(reply: FastifyReply, updatedCount: number) {
  return updatedCount === 0 ? reply.code(404).send(entryNotFound) : reply.code(204).send();
}

/** Entry 관련 라우트를 등록한다. */
export async function registerEntryRoutes(server: FastifyInstance, options: EntryRouteOptions): Promise<void> {
  const listEntriesByRange = options.listEntriesByRange ?? queryEntriesByRange;
  const declaredFeedIds = feedDefinitions.map((definition) => definition.id);

  /** 전체 또는 지정된 Feed의 Entry를 First Seen 기간(`[from, to)`)으로 한 번에 조회한다. */
  server.get<{ Querystring: Record<string, unknown> }>('/api/entries', async (request, reply) => {
    const parsed = parseEntryRangeQuery(request.query, declaredFeedIds);
    if (!parsed.ok) return reply.code(400).send({ message: parsed.message } satisfies ApiErrorBody);
    return listEntriesByRange(parsed.value);
  });

  /** Entry 하나를 Feed 이름과 함께 돌려준다. 화면 주소로 Entry를 바로 펼칠 때 쓴다. */
  server.get<EntryIdRequest>(
    '/api/entries/:entryId',
    { schema: { params: entryIdParamsSchema } },
    async (request, reply): Promise<FeedTitledEntryView> => {
      const [row] = await database
        .select(entryViewColumns)
        .from(entry)
        .leftJoin(entryTranslation, translationJoin)
        .leftJoin(entryContent, contentJoin)
        .where(eq(entry.id, request.params.entryId));
      if (!row) return reply.code(404).send(entryNotFound);
      return { ...toEntryView(row), feedTitle: feedTitleOf(row.feedId) };
    },
  );

  // 서재에서 선택한 글 하나의 저장본만 조회한다. 외부 요청과 읽음 기록은 원문 읽기 버튼에 남긴다.
  server.get<EntryIdRequest>('/api/entries/:entryId/stored-body', { schema: { params: entryIdParamsSchema } }, async (request, reply) => {
    const [saved] = await database.select({ markdown: entryContent.markdown })
      .from(entryContent).where(eq(entryContent.entryId, request.params.entryId));
    reply.header('Cache-Control', 'private, no-store');
    return { markdown: saved?.markdown ?? null };
  });

  /** Opened At을 기록한다(Entry를 펼치거나 원문을 열 때). 처음 연 시각만 남기므로 여러 번 불러도 값이 바뀌지 않는다. */
  server.post<EntryIdRequest>('/api/entries/:entryId/open', { schema: { params: entryIdParamsSchema } }, async (request, reply) => {
    const updated = await database
      .update(entry)
      .set({ openedAt: sql`coalesce(${entry.openedAt}, now())` })
      .where(eq(entry.id, request.params.entryId))
      .returning({ id: entry.id });
    return replyByUpdatedCount(reply, updated.length);
  });

  /** Bookmark한다. 이미 Bookmark된 Entry는 처음 Bookmark한 시각을 유지한다. */
  server.put<EntryIdRequest>('/api/entries/:entryId/bookmark', { schema: { params: entryIdParamsSchema } }, async (request, reply) => {
    const updated = await database
      .update(entry)
      .set({ bookmarkedAt: sql`coalesce(${entry.bookmarkedAt}, now())` })
      .where(eq(entry.id, request.params.entryId))
      .returning({ id: entry.id });
    return replyByUpdatedCount(reply, updated.length);
  });

  /** Bookmark를 해제한다. */
  server.delete<EntryIdRequest>('/api/entries/:entryId/bookmark', { schema: { params: entryIdParamsSchema } }, async (request, reply) => {
    const updated = await database
      .update(entry)
      .set({ bookmarkedAt: null })
      .where(eq(entry.id, request.params.entryId))
      .returning({ id: entry.id });
    return replyByUpdatedCount(reply, updated.length);
  });

  /** 여러 Feed의 Bookmark를 최근에 Bookmark한 순서로 모아 돌려준다. */
  server.get('/api/bookmarks', async (): Promise<BookmarkedEntryView[]> => {
    const rows = await database
      .select(entryViewColumns)
      .from(entry)
      .leftJoin(entryTranslation, translationJoin)
      .leftJoin(entryContent, contentJoin)
      .where(isNotNull(entry.bookmarkedAt))
      .orderBy(desc(entry.bookmarkedAt))
      .limit(MAX_BOOKMARK_COUNT);
    return rows.map((row) => ({ ...toEntryView(row), feedTitle: feedTitleOf(row.feedId) }));
  });

  /**
   * 저장된 원문이 있으면 바로 응답한다. 새로고침과 원티드 공고는 항상 다시 가져온다(ADR-0023).
   * 채용 공고의 마감일을 찾았으면 Entry의 `extra.deadline`에도 저장한다.
   * 받지 못했거나 본문이 비었으면 502와 실패 이유를 주고 아무것도 저장하지 않는다.
   */
  server.get<EntryIdRequest & { Querystring: { refresh?: string } }>(
    '/api/entries/:entryId/reader',
    { schema: { params: entryIdParamsSchema } },
    async (request, reply): Promise<ReaderView> => {
      const { entryId } = request.params;
      const [row] = await database.select({ url: entry.url, status: entryContent.status, title: entryContent.title,
        markdown: entryContent.markdown, siteName: entryContent.siteName, byline: entryContent.byline })
        .from(entry).leftJoin(entryContent, eq(entryContent.entryId, entry.id)).where(eq(entry.id, entryId));
      if (!row) return reply.code(404).send(entryNotFound);
      if (request.query.refresh !== '1' && !isWantedJobUrl(row.url) && row.status === 'ready' && row.markdown !== null) {
        await database.update(entry).set({ readerFetchedAt: sql`now()` })
          .where(and(eq(entry.id, entryId), isNull(entry.readerFetchedAt)));
        return { title: row.title, markdown: row.markdown, siteName: row.siteName, byline: row.byline };
      }
      try {
        const view = await readOriginal(row.url, options.fetchOriginalPage);
        await database.transaction(async (transaction) => {
          // 처음 가져온 시각만 남기므로 여러 번 불러도 값이 바뀌지 않는다. 마감일은 목록 카드에도 보이도록 Entry에 남기고,
          // 마감이 연장될 수 있어 열 때마다 최신 값으로 덮어쓴다(ADR-0013).
          await transaction
            .update(entry)
            .set({
              readerFetchedAt: sql`coalesce(${entry.readerFetchedAt}, now())`,
              ...(view.deadline && { extra: sql`coalesce(${entry.extra}, '{}'::jsonb) || ${JSON.stringify({ deadline: view.deadline })}::jsonb` }),
            })
            .where(eq(entry.id, entryId));
          const { title, markdown, siteName, byline } = view;
          const content = { title, markdown, siteName, byline, status: 'ready' as const,
            errorReason: null, errorMessage: null, nextRetryAt: null, fetchedAt: sql`now()` };
          await transaction.insert(entryContent).values({ entryId, ...content })
            .onConflictDoUpdate({ target: entryContent.entryId, set: content });
        });
        return view;
      } catch (error) {
        if (!(error instanceof ReaderFailure)) throw error;
        request.log.warn({ url: row.url, reason: error.reason }, error.message);
        return reply.code(502).send({ message: error.message, reason: error.reason } satisfies ApiErrorBody);
      }
    },
  );

  /**
   * 제목과 요약을 한국어로 번역해 저장하고 돌려준다. 이미 번역이 있으면 DeepL을 부르지 않는다.
   * 실패는 저장하지 않는다. 키가 없으면 503, DeepL이 실패하면 502와 실패 이유를 준다.
   */
  server.post<EntryIdRequest>(
    '/api/entries/:entryId/translation',
    { schema: { params: entryIdParamsSchema } },
    async (request, reply): Promise<TranslationView> => {
      const { entryId } = request.params;
      const [row] = await database
        .select({ title: entry.title, summary: entry.summary, translatedTitle: entryTranslation.title, translatedSummary: entryTranslation.summary })
        .from(entry)
        .leftJoin(entryTranslation, translationJoin)
        .where(eq(entry.id, entryId));
      if (!row) return reply.code(404).send(entryNotFound);
      if (row.translatedTitle !== null) return { translatedTitle: row.translatedTitle, translatedSummary: row.translatedSummary };
      if (!options.translateTexts) {
        return reply.code(503).send({ message: '서버에 DeepL 키가 없습니다', reason: 'translation-disabled' } satisfies ApiErrorBody);
      }

      let translated: string[];
      try {
        translated = await options.translateTexts(row.summary ? [row.title, row.summary] : [row.title]);
      } catch (error) {
        if (!(error instanceof TranslationFailure)) throw error;
        request.log.warn({ entryId, reason: error.reason }, error.message);
        return reply.code(502).send({ message: error.message, reason: error.reason } satisfies ApiErrorBody);
      }
      const [translatedTitle, translatedSummary = null] = translated;
      // 두 요청이 겹쳐도 같은 Entry의 번역이라 나중에 쓴 쪽이 남으면 된다.
      await database
        .insert(entryTranslation)
        .values({ entryId, title: translatedTitle, summary: translatedSummary })
        .onConflictDoUpdate({ target: entryTranslation.entryId, set: { title: translatedTitle, summary: translatedSummary, translatedAt: sql`now()` } });
      return { translatedTitle, translatedSummary };
    },
  );
}
