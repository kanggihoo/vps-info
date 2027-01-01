import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiErrorBody, BookmarkedEntryView, EntryRangePage, EntryView, FeedTitledEntryView, ReaderView, TranslationView } from '@trendboda/api-types';
import { runContentPrefetchTurn } from '../../../src/collector/content-prefetch.ts';
import { runFetchAttempt } from '../../../src/shared/fetch-attempt.ts';
import { connectionPool, database } from '../../../src/db/database-client.ts';
import { entry, entryContent, entryTranslation, feed } from '../../../src/db/schema.ts';
import { findFeedDefinition } from '../../../src/feed-definitions.ts';
import { resetDatabase } from '../../../src/test-support/reset-database.ts';
import { buildServer } from '../../../src/server/build-server.ts';
import { TranslationFailure, type TextTranslator } from '../../../src/server/entry/deepl-translator.ts';
import { fetchOriginalPage, type OriginalPage, type OriginalPageFetcher, ReaderFailure } from '@trendboda/reader/original-page';

// 라우트는 코드의 Feed 선언을 기준으로 동작하므로, 실제로 선언된 Feed id를 쓴다(geeknews: Standard, hn-best: Ranked).

const ARTICLE_HTML = `<!doctype html><html><head><title>Readable article</title><meta property="og:site_name" content="Example Blog"></head>
<body><nav><a href="/">Home</a> <a href="/about">About</a></nav>
<article><h1>Readable article</h1>
<p>This is the first paragraph of a long article about databases. It explains why queues can live inside PostgreSQL.</p>
<p>The second paragraph keeps going with enough words for the extractor to treat it as the main content of the page.</p>
<p>A <a href="/related">related post</a> is linked from the third paragraph, which closes the article.</p>
</article><footer>Copyright</footer></body></html>`;

const page = (overrides: Partial<OriginalPage> = {}): OriginalPage => ({
  status: 200,
  contentType: 'text/html; charset=utf-8',
  html: ARTICLE_HTML,
  finalUrl: 'https://example.com/articles/queue',
  ...overrides,
});

/** 가짜 원문 가져오기·번역 함수로 서버를 만든다. */
async function buildServerWith(options: { fetchOriginalPage?: OriginalPageFetcher; translateTexts?: TextTranslator | null }) {
  return buildServer({ logger: false, fetchOriginalPage: options.fetchOriginalPage ?? (async () => page()), translateTexts: options.translateTexts ?? null });
}

let server: FastifyInstance | undefined;

/** 이 파일의 서버를 바꿔 끼운다. 이전 서버는 닫는다. */
async function useServer(options: Parameters<typeof buildServerWith>[0]) {
  await server?.close();
  server = await buildServerWith(options);
  return server;
}

beforeEach(async () => {
  await resetDatabase();
  await database.insert(feed).values([
    { id: 'geeknews', intervalMinutes: 60 },
    { id: 'hn-best', intervalMinutes: 360, rankLimit: 100 },
  ]);
  await database.insert(entry).values([
    { feedId: 'geeknews', dedupKey: 'ext:1', url: 'https://example.com/1', title: 'Queues in Postgres', summary: 'Why a table can be a queue.', raw: { secret: '원본' } },
    { feedId: 'geeknews', dedupKey: 'ext:2', url: 'https://example.com/2', title: 'No summary here', raw: { secret: '원본' } },
  ]);
});
afterAll(async () => {
  await server?.close();
  await connectionPool.end();
});

describe('GET /api/entries/:entryId', () => {
  it('Entry를 Feed 이름과 함께 주고, raw는 주지 않는다 (ADR-0003)', async () => {
    const app = await useServer({});
    const response = await app.inject('/api/entries/1');
    const body = response.json<FeedTitledEntryView>();
    expect(body).toMatchObject({ id: 1, title: 'Queues in Postgres', feedTitle: 'GeekNews', translatedTitle: null, translatedSummary: null });
    expect(response.body).not.toContain('원본');
  });

  it('없는 Entry는 404다', async () => {
    const app = await useServer({});
    expect((await app.inject('/api/entries/999')).statusCode).toBe(404);
  });
});

describe('GET /api/entries/:entryId/stored-body', () => {
  it('저장된 글 하나만 반환하며 외부 요청과 열람 기록을 만들지 않는다', async () => {
    const fetchOriginalPage = vi.fn(async () => page());
    const app = await useServer({ fetchOriginalPage });
    await database.insert(entryContent).values({ entryId: 1, markdown: '저장된 본문' });
    const response = await app.inject('/api/entries/1/stored-body');
    expect(response.json()).toEqual({ markdown: '저장된 본문' });
    expect(response.headers['cache-control']).toContain('no-store');
    expect((await app.inject('/api/entries/2/stored-body')).json()).toEqual({ markdown: null });
    expect((await app.inject('/api/entries/1')).body).not.toContain('저장된 본문');
    expect(fetchOriginalPage).not.toHaveBeenCalled();
    const [signals] = await database.select({ openedAt: entry.openedAt, fetchedAt: entry.readerFetchedAt }).from(entry).where(eq(entry.id, 1));
    expect(signals).toEqual({ openedAt: null, fetchedAt: null });
  });
});

describe('GET /api/entries/:entryId/reader (ADR-0011)', () => {
  it('원문 페이지에서 본문을 Markdown으로 뽑아 준다', async () => {
    const fetchOriginalPage = vi.fn<OriginalPageFetcher>(async () => page());
    const app = await useServer({ fetchOriginalPage });
    const response = await app.inject('/api/entries/1/reader');
    expect(response.statusCode).toBe(200);
    const reader = response.json<ReaderView>();
    expect(fetchOriginalPage).toHaveBeenCalledWith('https://example.com/1');
    expect(reader.title).toBe('Readable article');
    expect(reader.siteName).toBe('Example Blog');
    expect(reader.markdown).toContain('queues can live inside PostgreSQL');
    // 상대 링크는 리다이렉트 뒤 주소를 기준으로 풀린다.
    expect(reader.markdown).toContain('https://example.com/related');
    expect(reader.markdown).not.toContain('Copyright');
  });

  it('refresh=1일 때만 일반 Entry 원문을 다시 가져온다', async () => {
    const fetchOriginalPage = vi.fn<OriginalPageFetcher>(async () => page());
    const app = await useServer({ fetchOriginalPage });
    const first = (await app.inject('/api/entries/1/reader')).json<ReaderView>();
    for (const query of ['', '?refresh=0', '?refresh=true']) {
      expect((await app.inject('/api/entries/1/reader' + query)).json()).toEqual(first);
    }
    expect(fetchOriginalPage).toHaveBeenCalledTimes(1);
    await app.inject('/api/entries/1/reader?refresh=1');
    expect(fetchOriginalPage).toHaveBeenCalledTimes(2);
  });

  it('본문을 entry_content에 저장하고 읽음 신호(reader_fetched_at)를 남긴다 (ADR-0019)', async () => {
    const app = await useServer({});
    const reader = (await app.inject('/api/entries/1/reader')).json<ReaderView>();

    const [content] = await database.select().from(entryContent).where(eq(entryContent.entryId, 1));
    expect(content?.markdown).toBe(reader.markdown);
    const [stored] = await database.select({ readerFetchedAt: entry.readerFetchedAt, openedAt: entry.openedAt }).from(entry).where(eq(entry.id, 1));
    expect(stored?.readerFetchedAt).toBeInstanceOf(Date);
    // 읽음 신호는 Opened At과 따로 기록한다.
    expect(stored?.openedAt).toBeNull();
  });

  it('다시 가져오면 본문은 최신으로 덮어쓰고 처음 가져온 시각은 유지한다', async () => {
    const first = await useServer({});
    await first.inject('/api/entries/1/reader');
    const [{ readerFetchedAt: firstFetchedAt }] = await database.select({ readerFetchedAt: entry.readerFetchedAt }).from(entry).where(eq(entry.id, 1));

    const app = await useServer({ fetchOriginalPage: async () => page({ html: '<html><body><p>Updated body of the article.</p></body></html>' }) });
    await app.inject('/api/entries/1/reader?refresh=1');

    const contents = await database.select().from(entryContent).where(eq(entryContent.entryId, 1));
    expect(contents).toHaveLength(1);
    expect(contents[0]?.markdown).toContain('Updated body of the article.');
    const [{ readerFetchedAt }] = await database.select({ readerFetchedAt: entry.readerFetchedAt }).from(entry).where(eq(entry.id, 1));
    expect(readerFetchedAt?.getTime()).toBe(firstFetchedAt?.getTime());
  });

  it('가져오지 못했으면 본문도 읽음 신호도 남기지 않는다', async () => {
    const app = await useServer({ fetchOriginalPage: async () => page({ status: 403 }) });
    expect((await app.inject('/api/entries/1/reader')).statusCode).toBe(502);

    expect(await database.select().from(entryContent)).toHaveLength(0);
    const [stored] = await database.select({ readerFetchedAt: entry.readerFetchedAt }).from(entry).where(eq(entry.id, 1));
    expect(stored?.readerFetchedAt).toBeNull();
  });

  it('목록에서 지나간 Entry는 저장하지 않고, Entry 응답에는 본문이 섞이지 않는다', async () => {
    const app = await useServer({});
    await app.inject('/api/entries/1/reader');

    expect(await database.select().from(entryContent).where(eq(entryContent.entryId, 2))).toHaveLength(0);
    expect((await app.inject('/api/entries/1')).body).not.toContain('queues can live inside PostgreSQL');
  });

  it('Entry가 지워지면 본문도 함께 지워진다', async () => {
    const app = await useServer({});
    await app.inject('/api/entries/1/reader');
    await database.delete(entry).where(eq(entry.id, 1));
    expect(await database.select().from(entryContent)).toHaveLength(0);
  });

  it.each([
    ['200이 아닌 응답', async () => page({ status: 403 }), 'upstream-status'],
    ['HTML이 아닌 응답', async () => page({ contentType: 'application/pdf' }), 'not-html'],
    ['본문이 빈 페이지', async () => page({ html: '<html><body></body></html>' }), 'empty'],
    [
      '타임아웃',
      async () => {
        throw new ReaderFailure('timeout', '15초 안에 받지 못했습니다');
      },
      'timeout',
    ],
  ] satisfies [string, OriginalPageFetcher, string][])('%s는 502와 실패 이유를 준다', async (_case, fetchOriginalPage, reason) => {
    const app = await useServer({ fetchOriginalPage });
    const response = await app.inject('/api/entries/1/reader');
    expect(response.statusCode).toBe(502);
    expect(response.json<ApiErrorBody>().reason).toBe(reason);
  });

  it('짧은 본문도 그대로 준다', async () => {
    const app = await useServer({ fetchOriginalPage: async () => page({ html: '<html><body><p>Please enable JS.</p></body></html>' }) });
    const response = await app.inject('/api/entries/1/reader');
    expect(response.statusCode).toBe(200);
    expect(response.json<ReaderView>().markdown).toContain('Please enable JS.');
  });

  it('없는 Entry는 404다', async () => {
    const app = await useServer({});
    expect((await app.inject('/api/entries/999/reader')).statusCode).toBe(404);
  });
});

describe('GET /api/entries/:entryId/reader: 원티드 공고의 마감일 (ADR-0013)', () => {
  // 공유 시드 Entry(1, 2) 다음이라 원티드 공고는 3(extra 있음), 4(extra 없음)가 된다.
  beforeEach(async () => {
    await database.insert(feed).values({ id: 'wanted-backend', intervalMinutes: 360 });
    await database.insert(entry).values([
      { feedId: 'wanted-backend', dedupKey: 'ext:389506', url: 'https://www.wanted.co.kr/wd/389506', title: '백엔드 개발자', extra: { career: '신입', tags: ['서버 개발자'] }, raw: {} },
      { feedId: 'wanted-backend', dedupKey: 'ext:389507', url: 'https://www.wanted.co.kr/wd/389507', title: '상시 채용 개발자', raw: {} },
    ]);
  });

  const wantedPage = (dueTime: string | null): OriginalPage =>
    page({
      finalUrl: 'https://www.wanted.co.kr/wd/389506',
      html: `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
        props: { pageProps: { initialData: { position: '백엔드 개발자', company: { company_name: '회사' }, main_tasks: 'ㆍ서버 개발', due_time: dueTime } } },
      })}</script></body></html>`,
    });

  it('마감일이 있으면 응답에 주고 Entry의 extra에 남기며, 기존 extra는 지킨다', async () => {
    const app = await useServer({ fetchOriginalPage: async () => wantedPage('2026-10-31T00:00:00') });
    const response = await app.inject('/api/entries/3/reader');
    expect(response.statusCode).toBe(200);
    expect(response.json<ReaderView>()).toMatchObject({ deadline: '2026-10-31', siteName: '원티드' });
    expect(response.json<ReaderView>().markdown).toContain('마감 2026-10-31');

    const stored = (await app.inject('/api/entries/3')).json<EntryView>();
    expect(stored.extra).toEqual({ career: '신입', tags: ['서버 개발자'], deadline: '2026-10-31' });
    expect(response.body).not.toContain('secret');
  });

  it('원티드 공고 본문도 같은 경로로 저장한다 (ADR-0019)', async () => {
    const app = await useServer({ fetchOriginalPage: async () => wantedPage('2026-10-31T00:00:00') });
    const reader = (await app.inject('/api/entries/3/reader')).json<ReaderView>();

    const [content] = await database.select().from(entryContent).where(eq(entryContent.entryId, 3));
    expect(content?.markdown).toBe(reader.markdown);
    const [stored] = await database.select({ readerFetchedAt: entry.readerFetchedAt }).from(entry).where(eq(entry.id, 3));
    expect(stored?.readerFetchedAt).toBeInstanceOf(Date);
  });

  it('마감이 연장되면 새로고침(?refresh=1)으로 열 때 최신 값으로 바뀐다', async () => {
    await (await useServer({ fetchOriginalPage: async () => wantedPage('2026-10-31T00:00:00') })).inject('/api/entries/3/reader');
    const app = await useServer({ fetchOriginalPage: async () => wantedPage('2026-11-15T00:00:00') });
    await app.inject('/api/entries/3/reader?refresh=1');
    expect((await app.inject('/api/entries/3')).json<EntryView>().extra).toMatchObject({ deadline: '2026-11-15' });
  });

  it('마감일이 없으면 extra를 건드리지 않는다(extra가 비어 있어도 그대로다)', async () => {
    const app = await useServer({ fetchOriginalPage: async () => wantedPage(null) });
    const response = await app.inject('/api/entries/4/reader');
    expect(response.json<ReaderView>().deadline).toBeUndefined();
    expect((await app.inject('/api/entries/4')).json<EntryView>().extra).toBeNull();
  });

  it('extra가 비어 있던 Entry에도 마감일을 저장한다', async () => {
    const app = await useServer({ fetchOriginalPage: async () => wantedPage('2026-10-31T00:00:00') });
    await app.inject('/api/entries/4/reader');
    expect((await app.inject('/api/entries/4')).json<EntryView>().extra).toEqual({ deadline: '2026-10-31' });
  });
});

describe('POST /api/entries/:entryId/translation (ADR-0011)', () => {
  const fakeTranslator = () => vi.fn<TextTranslator>(async (texts) => texts.map((text) => `번역: ${text}`));

  it('제목과 요약을 한 번에 번역해 저장하고, 두 번째에는 DeepL을 부르지 않는다', async () => {
    const translateTexts = fakeTranslator();
    const app = await useServer({ translateTexts });
    const first = await app.inject({ method: 'POST', url: '/api/entries/1/translation' });
    expect(first.json<TranslationView>()).toEqual({ translatedTitle: '번역: Queues in Postgres', translatedSummary: '번역: Why a table can be a queue.' });
    expect(translateTexts).toHaveBeenCalledWith(['Queues in Postgres', 'Why a table can be a queue.']);

    const second = await app.inject({ method: 'POST', url: '/api/entries/1/translation' });
    expect(second.json<TranslationView>()).toEqual(first.json<TranslationView>());
    expect(translateTexts).toHaveBeenCalledTimes(1);
  });

  it('요약이 없으면 제목만 보낸다', async () => {
    const translateTexts = fakeTranslator();
    const app = await useServer({ translateTexts });
    const response = await app.inject({ method: 'POST', url: '/api/entries/2/translation' });
    expect(response.json<TranslationView>()).toEqual({ translatedTitle: '번역: No summary here', translatedSummary: null });
    expect(translateTexts).toHaveBeenCalledWith(['No summary here']);
  });

  it('키가 없으면 503 translation-disabled이고 아무것도 저장하지 않는다', async () => {
    const app = await useServer({ translateTexts: null });
    const response = await app.inject({ method: 'POST', url: '/api/entries/1/translation' });
    expect(response.statusCode).toBe(503);
    expect(response.json<ApiErrorBody>().reason).toBe('translation-disabled');
    expect(await database.$count(entryTranslation)).toBe(0);
  });

  it.each(['translation-quota', 'translation-auth', 'translation-busy'] as const)('DeepL이 %s로 실패하면 502와 그 이유를 주고 저장하지 않는다', async (reason) => {
    const app = await useServer({
      translateTexts: async () => {
        throw new TranslationFailure(reason, 'DeepL 실패');
      },
    });
    const response = await app.inject({ method: 'POST', url: '/api/entries/1/translation' });
    expect(response.statusCode).toBe(502);
    expect(response.json<ApiErrorBody>().reason).toBe(reason);
    expect(await database.$count(entryTranslation)).toBe(0);
  });

  it('없는 Entry는 404다', async () => {
    const app = await useServer({ translateTexts: fakeTranslator() });
    expect((await app.inject({ method: 'POST', url: '/api/entries/999/translation' })).statusCode).toBe(404);
  });
});

describe('Entry 응답의 번역 필드', () => {
  it('번역한 Entry는 타임라인·Bookmark·순위표·하나 조회에서 번역이 채워지고, 나머지는 null이다', async () => {
    const hnBest = findFeedDefinition('hn-best')!;
    await runFetchAttempt(hnBest, async () => [
      { url: 'https://example.com/hn', title: 'Ranked post', externalId: 'hn-1', raw: {} },
    ]);
    const app = await useServer({ translateTexts: fakeTranslator() });
    await app.inject({ method: 'POST', url: '/api/entries/1/translation' });
    await app.inject({ method: 'POST', url: '/api/entries/3/translation' });
    await app.inject({ method: 'PUT', url: '/api/entries/1/bookmark' });

    const timeline = (await app.inject('/api/feeds/geeknews/entries')).json<EntryView[]>();
    expect(timeline.map((item) => [item.id, item.translatedTitle])).toEqual([
      [1, '번역: Queues in Postgres'],
      [2, null],
    ]);
    const bookmarks = (await app.inject('/api/bookmarks')).json<BookmarkedEntryView[]>();
    expect(bookmarks[0].translatedSummary).toBe('번역: Why a table can be a queue.');
    const snapshot = (await app.inject('/api/feeds/hn-best/rank-snapshot')).json<{ entries: EntryView[] }>();
    expect(snapshot.entries[0].translatedTitle).toBe('번역: Ranked post');
    expect((await app.inject('/api/entries/3')).json<EntryView>().translatedTitle).toBe('번역: Ranked post');
  });

  function fakeTranslator(): TextTranslator {
    return async (texts) => texts.map((text) => `번역: ${text}`);
  }
});

describe('GET /api/entries (기간 범위 조회)', () => {
  it('반열린 구간 [from, to)으로 선언된 Feed만 조회하고 feedId 필터와 afterId 페이지네이션을 지원한다', async () => {
    await database.insert(feed).values([
      { id: 'openai-news', intervalMinutes: 360 },
      { id: 'removed-feed', intervalMinutes: 360 },
    ]);
    await database.insert(entry).values([
      {
        feedId: 'geeknews',
        dedupKey: 'ext:before',
        url: 'https://example.com/before',
        title: '구간 이전',
        firstSeenAt: new Date('2026-12-07T23:59:59.000Z'),
        raw: {},
      },
      {
        feedId: 'openai-news',
        dedupKey: 'ext:in-1',
        url: 'https://example.com/in-1',
        title: '구간 시작 경계',
        firstSeenAt: new Date('2026-12-08T00:00:00.000Z'),
        raw: {},
      },
      {
        feedId: 'geeknews',
        dedupKey: 'ext:in-2',
        url: 'https://example.com/in-2',
        title: '구간 내부',
        firstSeenAt: new Date('2026-12-08T12:00:00.000Z'),
        raw: {},
      },
      {
        feedId: 'removed-feed',
        dedupKey: 'ext:removed',
        url: 'https://example.com/removed',
        title: '선언에서 빠진 Feed',
        firstSeenAt: new Date('2026-12-08T12:00:00.000Z'),
        raw: {},
      },
      {
        feedId: 'geeknews',
        dedupKey: 'ext:end',
        url: 'https://example.com/end',
        title: '구간 끝 경계 제외',
        firstSeenAt: new Date('2026-12-09T00:00:00.000Z'),
        raw: {},
      },
    ]);

    const app = await useServer({});
    const firstPageResponse = await app.inject(
      '/api/entries?from=2026-12-08T00:00:00.000Z&to=2026-12-09T00:00:00.000Z&limit=1',
    );
    expect(firstPageResponse.statusCode).toBe(200);
    const firstPage = firstPageResponse.json<EntryRangePage>();
    expect(firstPage.entries.map((item: FeedTitledEntryView) => [item.feedId, item.title])).toEqual([
      ['openai-news', '구간 시작 경계'],
    ]);
    expect(firstPage.nextAfterId).not.toBeNull();

    const secondPageResponse = await app.inject(
      `/api/entries?from=2026-12-08T00:00:00.000Z&to=2026-12-09T00:00:00.000Z&limit=10&afterId=${firstPage.nextAfterId}`,
    );
    const secondPage = secondPageResponse.json<EntryRangePage>();
    expect(secondPage.entries.map((item: FeedTitledEntryView) => [item.feedId, item.title])).toEqual([
      ['geeknews', '구간 내부'],
    ]);
    expect(secondPage.nextAfterId).toBeNull();

    const filteredResponse = await app.inject(
      '/api/entries?from=2026-12-08T00:00:00.000Z&to=2026-12-09T00:00:00.000Z&feedId=geeknews',
    );
    expect(filteredResponse.json<EntryRangePage>().entries.map((item: FeedTitledEntryView) => item.title)).toEqual(['구간 내부']);
  });
});

it('자동 수집 실패 후 직접 읽으면 메타데이터까지 저장하고 오류를 지운다', async () => {
  await database.insert(entryContent).values({ entryId: 1, status: 'failed', errorReason: 'timeout', errorMessage: '시간 초과' });
  const app = await useServer({});
  const view = (await app.inject('/api/entries/1/reader')).json<ReaderView>();
  expect(view.markdown).toContain('queues can live');
  const [stored] = await database.select({ title: entryContent.title, siteName: entryContent.siteName, byline: entryContent.byline,
    markdown: entryContent.markdown, status: entryContent.status, reason: entryContent.errorReason, message: entryContent.errorMessage }).from(entryContent);
  expect(stored).toEqual({ ...view, status: 'ready', reason: null, message: null });
});

it.each([
  ['https://example.org/1', '?refresh=1'],
  ['https://www.wanted.co.kr/wd/389506', '?refresh=1'],
])('저장본이 있는 %s의 원문 재요청이 실패해도 본문과 메타데이터를 유지한다', async (url, query) => {
  await database.update(entry).set({ url }).where(eq(entry.id, 1));
  const original = { markdown: '기존 본문', title: '제목', byline: '글쓴이', siteName: '저장본', fetchedAt: new Date(0) };
  await database.insert(entryContent).values({ entryId: 1, ...original });
  const app = await useServer({ fetchOriginalPage: async () => page({ status: 503 }) });
  const response = await app.inject('/api/entries/1/reader' + query);
  expect(response.statusCode).toBe(502);
  expect(response.json<ApiErrorBody>().reason).toBe('upstream-status');
  const rows = await database.select({ title: entryContent.title, siteName: entryContent.siteName, byline: entryContent.byline,
    markdown: entryContent.markdown, status: entryContent.status, fetchedAt: entryContent.fetchedAt }).from(entryContent);
  expect(rows).toEqual([{ ...original, status: 'ready' }]);
  expect(await database.select({ read: entry.readerFetchedAt }).from(entry).where(eq(entry.id, 1))).toEqual([{ read: null }]);
});

it('미리 수집한 원문은 사용자가 저장본을 처음 읽을 때만 Reader Fetched At을 남긴다', async () => {
  await database.update(feed).set({ prefetchContent: true }).where(eq(feed.id, 'geeknews'));
  await runContentPrefetchTurn({ fetchOriginalPage: async () => page(), now: () => new Date() });
  const readTime = async () => (await database.select({ time: entry.readerFetchedAt }).from(entry).where(eq(entry.id, 2)))[0].time;
  expect(await readTime()).toBeNull();
  const fetchOriginalPage = vi.fn<OriginalPageFetcher>();
  const app = await useServer({ fetchOriginalPage });
  expect((await app.inject('/api/entries/2/reader')).json<ReaderView>().siteName).toBe('Example Blog');
  const first = await readTime();
  expect(first).toBeInstanceOf(Date);
  await app.inject('/api/entries/2/reader');
  expect(await readTime()).toEqual(first);
  expect(fetchOriginalPage).not.toHaveBeenCalled();
});

it.each(['ready', 'deferred'] as const)('목록·기간·북마크·단건·순위표에는 본문과 오류 설명 없이 %s 상태만 노출한다', async (status) => {
  const hnBest = findFeedDefinition('hn-best')!;
  await runFetchAttempt(hnBest, async () => [{ url: 'https://example.com/hn', title: 'Ranked post', raw: {} }]);
  await database.update(entry).set({ bookmarkedAt: new Date(), firstSeenAt: new Date('2026-12-08T01:00:00Z') });
  const content = status === 'ready' ? { status, markdown: '비공개 본문' }
    : { status, attemptCount: 1, nextRetryAt: new Date(), errorMessage: '비공개 오류' };
  await database.insert(entryContent).values([
    { entryId: 1, ...content }, { entryId: 2, status: 'failed', errorMessage: '비공개 오류' },
    { entryId: 3, ...content },
  ]);
  const app = await useServer({});
  for (const url of ['/api/feeds/geeknews/entries', '/api/entries?from=2026-12-08T00:00:00.000Z&to=2026-12-09T00:00:00.000Z',
    '/api/bookmarks', '/api/entries/1', '/api/feeds/hn-best/rank-snapshot']) {
    const response = await app.inject(url);
    expect(response.statusCode).toBe(200);
    expect(response.body).not.toMatch(/비공개|markdown|errorMessage|byline|siteName|attemptCount|nextRetryAt/);
    const result = response.json<EntryView[] | EntryView | EntryRangePage>();
    const rows = Array.isArray(result) ? result : 'entries' in result ? result.entries : [result];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row.contentStatus).toBe(row.id === 2 ? 'failed' : status);
  }
  await database.delete(entryContent);
  expect((await app.inject('/api/entries/1')).json<EntryView>().contentStatus).toBeNull();
});

it('주소가 잘못된 자동 수집 실패 글을 직접 읽으면 원문 연결 실패를 알린다', async () => {
  await database.update(entry).set({ url: 'broken link' }).where(eq(entry.id, 1));
  await database.insert(entryContent).values({ entryId: 1, status: 'failed', errorReason: 'unreachable' });
  const app = await useServer({ fetchOriginalPage });
  const response = await app.inject('/api/entries/1/reader');
  expect(response.statusCode).toBe(502);
  expect(response.json<ApiErrorBody>().reason).toBe('unreachable');
});

it('재시도 대기 중 직접 읽으면 예약을 지우고 최신 원문을 저장한다', async () => {
  await database.insert(entryContent).values({ entryId: 1, status: 'deferred', attemptCount: 1,
    errorReason: 'timeout', nextRetryAt: new Date(Date.now() + 300_000) });
  const fetchOriginalPage = vi.fn<OriginalPageFetcher>(async () => page());
  const app = await useServer({ fetchOriginalPage });
  const response = await app.inject('/api/entries/1/reader');
  expect(response.statusCode).toBe(200);
  expect(fetchOriginalPage).toHaveBeenCalledTimes(1);
  expect(await database.select({ status: entryContent.status, retry: entryContent.nextRetryAt, reason: entryContent.errorReason,
    attempts: entryContent.attemptCount }).from(entryContent)).toEqual([{ status: 'ready', retry: null, reason: null, attempts: 1 }]);
});

it('게시일로 늦은 수집을 포함하고 게시일이 없는 글만 First Seen으로 대체해 같은 시각의 페이지도 잇는다', async () => {
  await resetDatabase();
  await database.insert(feed).values({ id: 'geeknews', intervalMinutes: 60 });
  const start = new Date('2026-12-24T00:00:00+09:00');
  const end = new Date('2026-12-25T00:00:00+09:00');
  const row = (title: string, publishedAt: Date | null, firstSeenAt: Date) => ({
    feedId: 'geeknews', url: 'https://example.org/article', title, dedupKey: title, publishedAt, firstSeenAt, raw: {},
  });
  await database.insert(entry).values([
    row('늦은 수집', new Date(end.getTime() - 1), end),
    row('전날 게시', new Date(start.getTime() - 1), start),
    row('시작 경계', start, end),
    row('게시일 없음', null, start),
    row('종료 경계', end, start),
    row('기간 밖', null, end),
  ]);
  const app = await useServer({});
  const params = new URLSearchParams({ from: start.toISOString(), to: end.toISOString(), feedId: 'geeknews', limit: '2' });
  const first = (await app.inject('/api/published-entries?' + params)).json<EntryRangePage>();
  expect(first.entries.map((item) => item.title)).toEqual(['늦은 수집', '게시일 없음']);
  expect(first.nextAfterId).toBe(4);
  params.set('afterDate', start.toISOString());
  params.set('afterId', '4');
  const second = (await app.inject('/api/published-entries?' + params)).json<EntryRangePage>();
  expect(second.entries.map((item) => item.title)).toEqual(['시작 경계']);
  expect(second.nextAfterId).toBeNull();
  const latest = (await app.inject('/api/published-entries?feedId=geeknews&limit=3')).json<EntryRangePage>();
  expect(latest.entries.map((item) => item.title)).toEqual(['기간 밖', '종료 경계', '늦은 수집']);
  const original = (await app.inject('/api/entries?from=' + start.toISOString() + '&to=' + end.toISOString())).json<EntryRangePage>();
  expect(original.entries.map((item) => item.title)).toEqual(['전날 게시', '게시일 없음', '종료 경계']);
});
