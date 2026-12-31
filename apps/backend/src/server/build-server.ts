/**
 * Fastify 서버를 조립한다. 라우트를 등록하고 화면 빌드 결과가 있으면 함께 서빙한다.
 * `listen`은 하지 않으므로 테스트에서 `server.inject`로 바로 요청을 보낼 수 있다.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import { sql } from 'drizzle-orm';
import Fastify, { type FastifyInstance } from 'fastify';
import { database } from '../db/database-client.ts';
import { registerConversationRoutes } from './conversation-routes.ts';
import { type LlmRequester, makeLlmRequester } from './llm-requester.ts';
import { createDeepLTranslator, type TextTranslator } from './entry/deepl-translator.ts';
import { registerEntryRoutes, type EntryRouteOptions } from './entry/entry-routes.ts';
import { registerFeedRoutes } from './feed/feed-routes.ts';
import { registerFeedNavigationRoutes } from './feed/feed-navigation-routes.ts';
import { registerIngestRoutes } from './ingest/ingest-routes.ts';
import type { IngestStore } from './ingest/ingest-store.ts';
import { fetchPageWithTrace } from '../shared/original-fetch.ts';
import type { OriginalPageFetcher } from '@trendboda/reader/original-page';
import { registerAdminRoutes, type AdminRouteOptions } from './admin/admin-routes.ts';
import { sendApiError } from './error-reply.ts';
import { handleRouteError } from './route-error-handler.ts';
import { RequestTracing } from './request-tracing.ts';
import { PINO_LOGGER_OPTIONS } from '../shared/logger.ts';

/** 화면 빌드 결과(`apps/web/dist`) 위치. 운영 이미지에는 Dockerfile이 같은 경로에 넣어 두고, 로컬에서는 Vite 개발 서버를 쓰므로 없을 수 있다. */
const WEB_BUILD_DIRECTORY = resolve(import.meta.dirname, '../../../web/dist');

/** 서버를 만들 때의 설정. 원문 가져오기와 번역은 바깥 세계와 닿는 곳이라 테스트에서 가짜로 바꿔 넣는다. */
export type BuildServerOptions = AdminRouteOptions & {
  /** 요청 로그 출력 여부. 테스트에서는 끈다. */
  logger: boolean;
  /** 생략하면 실제 원문 페이지를 가져온다. */
  fetchOriginalPage?: OriginalPageFetcher;
  /** 생략하면 `DEEPL_API_KEY`로 DeepL 번역 함수를 만든다. `null`이면 번역을 끈다. */
  translateTexts?: TextTranslator | null;
  /** 생략하면 `LLM_URL`의 `llm` 서비스로 보낸다(ADR-0015). `null`이면 Entry 대화를 끈다. */
  requestLlm?: LlmRequester | null;
  /** 생략하면 `INGEST_TOKEN` 환경변수를 읽는다. `null`이면 ingest를 끈다. */
  ingestToken?: string | null;
  /** 생략하면 실제 Drizzle + `runFetchAttempt` 저장소를 쓴다. */
  ingestStore?: IngestStore;
  /** 생략하면 실제 DB에서 기간 범위 Entry를 조회한다. */
  listEntriesByRange?: EntryRouteOptions['listEntriesByRange'];
};

/** `DEEPL_API_KEY`가 있으면 DeepL 번역 함수를, 없으면 `undefined`를 돌려준다. 키가 없는 환경(로컬 개발)에서는 번역만 빠진다. */
function makeDefaultTranslator(): TextTranslator | undefined {
  const apiKey = process.env.DEEPL_API_KEY?.trim();
  return apiKey ? createDeepLTranslator(apiKey) : undefined;
}

/** 서버를 만든다. */
export async function buildServer(options: BuildServerOptions): Promise<FastifyInstance> {
  const tracing = new RequestTracing();
  const server = Fastify({
    logger: options.logger ? PINO_LOGGER_OPTIONS : false,
    logController: tracing,
  });
  tracing.register(server);
  // 라우트 plugin은 등록될 때 오류 처리기를 물려받으므로 등록보다 먼저 건다.
  server.setErrorHandler(handleRouteError);

  /** 컨테이너 상태 확인용. DB까지 닿는지 함께 본다. */
  server.get('/api/health', async () => {
    await database.execute(sql`select 1`);
    return { status: 'ok' };
  });

  await server.register(registerFeedRoutes, { prefix: '/api/feeds' });
  await server.register(registerAdminRoutes, { readDeepLUsage: options.readDeepLUsage });
  await server.register(registerFeedNavigationRoutes, { prefix: '/api' });
  await server.register(registerEntryRoutes, {
    prefix: '/api',
    fetchOriginalPage: options.fetchOriginalPage ?? fetchPageWithTrace,
    translateTexts: options.translateTexts === undefined ? makeDefaultTranslator() : (options.translateTexts ?? undefined),
    listEntriesByRange: options.listEntriesByRange,
  });

  await server.register(registerConversationRoutes, {
    requestLlm: options.requestLlm === undefined ? makeLlmRequester(process.env.LLM_URL?.trim()) : (options.requestLlm ?? undefined),
  });

  await server.register(registerIngestRoutes, {
    ingestToken: options.ingestToken === undefined ? process.env.INGEST_TOKEN?.trim() : (options.ingestToken ?? undefined),
    ingestStore: options.ingestStore,
  });

  if (existsSync(WEB_BUILD_DIRECTORY)) {
    await server.register(fastifyStatic, { root: WEB_BUILD_DIRECTORY });
    // 화면은 SPA라서 API가 아닌 모르는 경로에는 index.html을 준다.
    server.setNotFoundHandler((request, reply) => {
      if (request.method === 'GET' && !request.url.startsWith('/api/')) return reply.sendFile('index.html');
      return sendApiError(reply, 404, '없는 경로입니다');
    });
  }
  return server;
}
