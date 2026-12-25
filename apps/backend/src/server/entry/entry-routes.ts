/**
 * Entry 단위 API: Entry 하나 조회, Opened At 기록, Bookmark 토글, Bookmark 목록, 원문 읽기, 번역(ADR-0011, ADR-0019).
 * DB 조회·변경은 `entry-queries.ts`가 맡고, 여기서는 입력 검증과 HTTP 응답만 다룬다.
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { BookmarkedEntryView, EntryRangePage, FeedTitledEntryView, ReaderView, TranslationView } from '@trendboda/api-types';
import { feedDefinitions, supportsContentPrefetch } from '../../feed-definitions.ts';
import { sendApiError, sendEntryNotFound } from '../error-reply.ts';
import type { TextTranslator } from './deepl-translator.ts';
import {
  bookmarkEntry,
  findFeedTitledEntry,
  findReaderSource,
  findStoredBodyMarkdown,
  findTranslationSource,
  listBookmarkedEntries,
  markStoredReaderFetched,
  queryEntriesByRange,
  queryMissingEntries,
  queryPublishedEntries,
  type ReaderSource,
  recordEntryOpened,
  saveReaderView,
  saveTranslation,
  unbookmarkEntry,
} from './entry-queries.ts';
import { type EntryRangeQuery, parseEntryRangeQuery, parsePublishedQuery } from './entry-range-query.ts';
import type { OriginalPageFetcher } from '@trendboda/reader/original-page';
import { isWantedJobUrl } from '@trendboda/reader/wanted-job-page';
import { fetchBytesWithTrace } from '../../shared/original-fetch.ts';
import { readOriginal } from '@trendboda/reader/readable-content';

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

/** 한 행이라도 바뀌었으면 204, 해당 Entry가 없으면 404로 응답한다. */
function replyByUpdatedCount(reply: FastifyReply, updatedCount: number) {
  return updatedCount === 0 ? sendEntryNotFound(reply) : reply.code(204).send();
}

/** 새로고침 요청이 아니고 원티드 공고도 아니며 준비된 저장본이 있으면 외부 요청 없이 저장본으로 응답한다(ADR-0023). */
function canServeStoredReader(source: ReaderSource, refresh: string | undefined): source is ReaderSource & { markdown: string } {
  return refresh !== '1' && !isWantedJobUrl(source.url) && source.status === 'ready' && source.markdown !== null;
}

/** Entry 관련 라우트를 등록한다(`/api` prefix). */
export async function registerEntryRoutes(server: FastifyInstance, options: EntryRouteOptions): Promise<void> {
  const listEntriesByRange = options.listEntriesByRange ?? queryEntriesByRange;
  const supported = feedDefinitions.filter(supportsContentPrefetch).map((item) => item.id);
  const declaredFeedIds = feedDefinitions.map((definition) => definition.id);
  const entryIdSchema = { schema: { params: entryIdParamsSchema } };

  /** 여러 Feed의 Bookmark를 최근에 Bookmark한 순서로 모아 돌려준다. */
  server.get('/bookmarks', async (): Promise<BookmarkedEntryView[]> => listBookmarkedEntries());

  /** 구 서버가 알 수 없는 쿼리를 무시하고 First Seen 결과를 반환하지 않도록 경로를 분리한다. */
  server.get<{ Querystring: Record<string, unknown> }>('/published-entries', async (request, reply) => {
    const parsed = parsePublishedQuery(request.query, declaredFeedIds);
    if (!parsed.ok) return sendApiError(reply, 400, parsed.message);
    return queryPublishedEntries(parsed.value);
  });

  await server.register(async (entries) => {
    /** 전체 또는 지정된 Feed의 Entry를 First Seen 기간(`[from, to)`)으로 한 번에 조회한다. */
    entries.get<{ Querystring: Record<string, unknown> }>('/', async (request, reply) => {
      const missing = request.query.contentStatus === 'missing';
      const parsed = parseEntryRangeQuery(request.query, missing ? supported : declaredFeedIds);
      if (!parsed.ok) return sendApiError(reply, 400, parsed.message);
      return missing ? queryMissingEntries(parsed.value) : listEntriesByRange(parsed.value);
    });

    /** Entry 하나를 Feed 이름과 함께 돌려준다. 화면 주소로 Entry를 바로 펼칠 때 쓴다. */
    entries.get<EntryIdRequest>('/:entryId', entryIdSchema, async (request, reply): Promise<FeedTitledEntryView> => {
      const found = await findFeedTitledEntry(request.params.entryId);
      if (!found) return sendEntryNotFound(reply);
      return found;
    });

    // 서재에서 선택한 글 하나의 저장본만 조회한다. 외부 요청과 읽음 기록은 원문 읽기 버튼에 남긴다.
    entries.get<EntryIdRequest>('/:entryId/stored-body', entryIdSchema, async (request, reply) => {
      const markdown = await findStoredBodyMarkdown(request.params.entryId);
      reply.header('Cache-Control', 'private, no-store');
      return { markdown };
    });

    /** Opened At을 기록한다(Entry를 펼치거나 원문을 열 때). 처음 연 시각만 남기므로 여러 번 불러도 값이 바뀌지 않는다. */
    entries.post<EntryIdRequest>('/:entryId/open', entryIdSchema, async (request, reply) =>
      replyByUpdatedCount(reply, await recordEntryOpened(request.params.entryId)));

    /** Bookmark한다. 이미 Bookmark된 Entry는 처음 Bookmark한 시각을 유지한다. */
    entries.put<EntryIdRequest>('/:entryId/bookmark', entryIdSchema, async (request, reply) =>
      replyByUpdatedCount(reply, await bookmarkEntry(request.params.entryId)));

    /** Bookmark를 해제한다. */
    entries.delete<EntryIdRequest>('/:entryId/bookmark', entryIdSchema, async (request, reply) =>
      replyByUpdatedCount(reply, await unbookmarkEntry(request.params.entryId)));

    /**
     * 저장된 원문이 있으면 바로 응답한다. 새로고침과 원티드 공고는 항상 다시 가져온다(ADR-0023).
     * 채용 공고의 마감일을 찾았으면 Entry의 `extra.deadline`에도 저장한다.
     * 받지 못했거나 본문이 비었으면 502와 실패 이유를 주고 아무것도 저장하지 않는다.
     */
    entries.get<EntryIdRequest & { Querystring: { refresh?: string } }>(
      '/:entryId/reader',
      entryIdSchema,
      async (request, reply): Promise<ReaderView> => {
        const { entryId } = request.params;
        const source = await findReaderSource(entryId);
        if (!source) return sendEntryNotFound(reply);
        if (canServeStoredReader(source, request.query.refresh)) {
          await markStoredReaderFetched(entryId);
          return { title: source.title, markdown: source.markdown, siteName: source.siteName, byline: source.byline };
        }
        // 받지 못하면 `ReaderFailure`가 전역 오류 처리기(`route-error-handler.ts`)에서 502가 된다.
        const view = await readOriginal(source.url, options.fetchOriginalPage, fetchBytesWithTrace);
        if (!await saveReaderView(entryId, view)) return sendEntryNotFound(reply);
        return view;
      },
    );

    /**
     * 제목과 요약을 한국어로 번역해 저장하고 돌려준다. 이미 번역이 있으면 DeepL을 부르지 않는다.
     * 실패는 저장하지 않는다. 키가 없으면 503, DeepL이 실패하면 502와 실패 이유를 준다.
     */
    entries.post<EntryIdRequest>('/:entryId/translation', entryIdSchema, async (request, reply): Promise<TranslationView> => {
      const { entryId } = request.params;
      const source = await findTranslationSource(entryId);
      if (!source) return sendEntryNotFound(reply);
      if (source.translatedTitle !== null) return { translatedTitle: source.translatedTitle, translatedSummary: source.translatedSummary };
      if (!options.translateTexts) {
        return sendApiError(reply, 503, '서버에 DeepL 키가 없습니다', 'translation-disabled');
      }

      // DeepL이 실패하면 `TranslationFailure`가 전역 오류 처리기(`route-error-handler.ts`)에서 502가 된다.
      const translated = await options.translateTexts(source.summary ? [source.title, source.summary] : [source.title]);
      const [translatedTitle, translatedSummary = null] = translated;
      if (!await saveTranslation(entryId, { translatedTitle, translatedSummary })) return sendEntryNotFound(reply);
      return { translatedTitle, translatedSummary };
    });
  }, { prefix: '/entries' });
}
