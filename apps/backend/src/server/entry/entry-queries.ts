/**
 * Entry 단위 API가 쓰는 DB 조회·변경. 라우트(`entry-routes.ts`)는 입력 검증과 HTTP 응답만 맡는다(ADR-0011, ADR-0019).
 */
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { BookmarkedEntryView, EntryContentStatus, EntryRangePage, MissingPage, FeedTitledEntryView, ReaderView, TranslationView } from '@trendboda/api-types';
import { database } from '../../db/database-client.ts';
import { entry, entryContent, entryTranslation } from '../../db/schema.ts';
import { findFeedDefinition } from '../../feed-definitions.ts';
import type { EntryRangeQuery, PublishedQuery } from './entry-range-query.ts';
import { contentJoin, entryViewColumns, toEntryView, translationJoin } from '../entry-view.ts';

/** Bookmark 목록에서 돌려주는 최대 개수. ponytail: 넘치면 페이지를 나눈다. */
const MAX_BOOKMARK_COUNT = 500;

/** 선언에 없는 Feed의 Entry는 Feed id를 이름 대신 보인다. */
function feedTitleOf(feedId: string): string {
  return findFeedDefinition(feedId)?.title ?? feedId;
}

/**
 * 지정된 Feed의 Entry를 First Seen 기간(`[from, to)`)으로 id 오름차순 조회한다.
 *
 * @returns 한 페이지의 Entry와, 더 있으면 다음 페이지를 시작할 id
 */
export async function queryEntriesByRange(query: EntryRangeQuery): Promise<EntryRangePage> {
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

/** 읽기 목록의 게시일 기준 조회. 날짜가 없으면 First Seen을 쓰며 API와 같은 밀리초 단위로 비교한다. */
export async function queryPublishedEntries(query: PublishedQuery): Promise<EntryRangePage> {
  const date = sql`date_trunc('milliseconds', coalesce(${entry.publishedAt}, ${entry.firstSeenAt}))`;
  const rows = await database.select(entryViewColumns)
    .from(entry)
    .leftJoin(entryTranslation, translationJoin)
    .leftJoin(entryContent, contentJoin)
    .where(and(
      inArray(entry.feedId, query.feedIds),
      query.from ? gte(date, query.from.toISOString()) : undefined,
      query.to ? lt(date, query.to.toISOString()) : undefined,
      query.afterDate && query.afterId
        ? sql`(${date}, ${entry.id}) < (${query.afterDate.toISOString()}::timestamptz, ${query.afterId}::bigint)`
        : undefined,
    ))
    .orderBy(desc(date), desc(entry.id)).limit(query.limit + 1);
  const entries = rows.slice(0, query.limit).map((row) => ({ ...toEntryView(row), feedTitle: feedTitleOf(row.feedId) }));
  return { entries, nextAfterId: rows.length > query.limit ? entries.at(-1)!.id : null };
}

/**
 * Entry 하나를 Feed 이름과 함께 찾는다.
 *
 * @returns Entry가 없으면 `undefined`
 */
export async function findFeedTitledEntry(entryId: number): Promise<FeedTitledEntryView | undefined> {
  const [row] = await database
    .select(entryViewColumns)
    .from(entry)
    .leftJoin(entryTranslation, translationJoin)
    .leftJoin(entryContent, contentJoin)
    .where(eq(entry.id, entryId));
  return row ? { ...toEntryView(row), feedTitle: feedTitleOf(row.feedId) } : undefined;
}

/**
 * 저장된 원문 본문만 읽는다. 외부 요청과 읽음 기록은 하지 않는다.
 *
 * @returns 저장본이 없으면 `null`
 */
export async function findStoredBodyMarkdown(entryId: number): Promise<string | null> {
  const [saved] = await database.select({ markdown: entryContent.markdown })
    .from(entryContent).where(eq(entryContent.entryId, entryId));
  return saved?.markdown ?? null;
}

/**
 * Opened At을 기록한다. 처음 연 시각만 남기므로 여러 번 불러도 값이 바뀌지 않는다.
 *
 * @returns 바뀐 행 수. Entry가 없으면 0이다.
 */
export async function recordEntryOpened(entryId: number): Promise<number> {
  const updated = await database
    .update(entry)
    .set({ openedAt: sql`coalesce(${entry.openedAt}, now())` })
    .where(eq(entry.id, entryId))
    .returning({ id: entry.id });
  return updated.length;
}

/**
 * Bookmark한다. 이미 Bookmark된 Entry는 처음 Bookmark한 시각을 유지한다.
 *
 * @returns 바뀐 행 수. Entry가 없으면 0이다.
 */
export async function bookmarkEntry(entryId: number): Promise<number> {
  const updated = await database
    .update(entry)
    .set({ bookmarkedAt: sql`coalesce(${entry.bookmarkedAt}, now())` })
    .where(eq(entry.id, entryId))
    .returning({ id: entry.id });
  return updated.length;
}

/**
 * Bookmark를 해제한다.
 *
 * @returns 바뀐 행 수. Entry가 없으면 0이다.
 */
export async function unbookmarkEntry(entryId: number): Promise<number> {
  const updated = await database
    .update(entry)
    .set({ bookmarkedAt: null })
    .where(eq(entry.id, entryId))
    .returning({ id: entry.id });
  return updated.length;
}

/** 여러 Feed의 Bookmark를 최근에 Bookmark한 순서로 최대 {@link MAX_BOOKMARK_COUNT}개 모은다. */
export async function listBookmarkedEntries(): Promise<BookmarkedEntryView[]> {
  const rows = await database
    .select(entryViewColumns)
    .from(entry)
    .leftJoin(entryTranslation, translationJoin)
    .leftJoin(entryContent, contentJoin)
    .where(isNotNull(entry.bookmarkedAt))
    .orderBy(desc(entry.bookmarkedAt))
    .limit(MAX_BOOKMARK_COUNT);
  return rows.map((row) => ({ ...toEntryView(row), feedTitle: feedTitleOf(row.feedId) }));
}

/** 원문 읽기에 필요한 Entry 주소와 저장된 원문. 저장본이 없으면 원문 필드가 `null`이다. */
export type ReaderSource = {
  url: string;
  status: EntryContentStatus | null;
  title: string | null;
  markdown: string | null;
  siteName: string | null;
  byline: string | null;
};

/**
 * 원문 읽기에 필요한 Entry 주소와 저장된 원문을 찾는다.
 *
 * @returns Entry가 없으면 `undefined`
 */
export async function findReaderSource(entryId: number): Promise<ReaderSource | undefined> {
  const [row] = await database.select({ url: entry.url, status: entryContent.status, title: entryContent.title,
    markdown: entryContent.markdown, siteName: entryContent.siteName, byline: entryContent.byline })
    .from(entry).leftJoin(entryContent, eq(entryContent.entryId, entry.id)).where(eq(entry.id, entryId));
  return row;
}

/** 저장본으로 응답할 때 Entry의 처음 원문을 가져온 시각이 비어 있으면 지금으로 채운다. */
export async function markStoredReaderFetched(entryId: number): Promise<void> {
  await database.update(entry).set({ readerFetchedAt: sql`now()` })
    .where(and(eq(entry.id, entryId), isNull(entry.readerFetchedAt)));
}

/**
 * 새로 읽은 원문을 저장한다. 채용 공고 마감일을 찾았으면 Entry의 `extra.deadline`에도 남긴다.
 * 처음 가져온 시각만 남기므로 여러 번 불러도 값이 바뀌지 않는다. 마감일은 목록 카드에도 보이도록 Entry에 남기고,
 * 마감이 연장될 수 있어 열 때마다 최신 값으로 덮어쓴다(ADR-0013).
 * @returns 외부 요청 중 Entry가 삭제되면 false를 돌려준다.
 */
export async function saveReaderView(entryId: number, view: ReaderView): Promise<boolean> {
  return database.transaction(async (transaction) => {
    const [updated] = await transaction
      .update(entry)
      .set({
        readerFetchedAt: sql`coalesce(${entry.readerFetchedAt}, now())`,
        ...(view.deadline && { extra: sql`coalesce(${entry.extra}, '{}'::jsonb) || ${JSON.stringify({ deadline: view.deadline })}::jsonb` }),
      })
      .where(eq(entry.id, entryId)).returning({ id: entry.id });
    if (!updated) return false;
    const { title, markdown, siteName, byline } = view;
    const content = { title, markdown, siteName, byline, status: 'ready' as const,
      errorReason: null, errorMessage: null, nextRetryAt: null, fetchedAt: sql`now()` };
    await transaction.insert(entryContent).values({ entryId, ...content })
      .onConflictDoUpdate({ target: entryContent.entryId, set: content });
    return true;
  });
}

/** 번역할 원문 제목·요약과 이미 저장된 번역. 번역이 없으면 번역 필드가 `null`이다. */
export type TranslationSource = {
  title: string;
  summary: string | null;
  translatedTitle: string | null;
  translatedSummary: string | null;
};

/**
 * 번역할 원문 제목·요약과 이미 저장된 번역을 찾는다.
 *
 * @returns Entry가 없으면 `undefined`
 */
export async function findTranslationSource(entryId: number): Promise<TranslationSource | undefined> {
  const [row] = await database
    .select({ title: entry.title, summary: entry.summary, translatedTitle: entryTranslation.title, translatedSummary: entryTranslation.summary })
    .from(entry)
    .leftJoin(entryTranslation, translationJoin)
    .where(eq(entry.id, entryId));
  return row;
}

/** 번역 응답을 받은 다음에만 Entry를 잠근다. 그사이 삭제되었으면 false를 돌려준다. */
export async function saveTranslation(entryId: number, { translatedTitle, translatedSummary }: TranslationView): Promise<boolean> {
  return database.transaction(async (transaction) => {
    const [current] = await transaction.select({ id: entry.id }).from(entry).where(eq(entry.id, entryId)).for('key share');
    if (!current) return false;
    await transaction.insert(entryTranslation)
      .values({ entryId, title: translatedTitle, summary: translatedSummary })
      .onConflictDoUpdate({ target: entryTranslation.entryId, set: { title: translatedTitle, summary: translatedSummary, translatedAt: sql`now()` } });
    return true;
  });
}

/** 최신 누락분부터 한 페이지씩 조회한다. 직전 페이지가 저장되어도 id 경계 아래의 후보는 빠지지 않는다. */
export async function queryMissingEntries(query: EntryRangeQuery): Promise<MissingPage> {
  const rows = await database.select({ id: entry.id, feedId: entry.feedId, url: entry.url, summary: entry.summary })
    .from(entry).leftJoin(entryContent, contentJoin)
    .where(and(inArray(entry.feedId, query.feedIds), gte(entry.firstSeenAt, query.from), lt(entry.firstSeenAt, query.to),
      query.afterId ? lt(entry.id, query.afterId) : undefined,
      or(isNull(entryContent.entryId), ne(entryContent.status, 'ready'))))
    .orderBy(desc(entry.id)).limit(query.limit + 1);
  const entries = rows.slice(0, query.limit);
  return { contentStatus: 'missing', entries, nextAfterId: rows.length > query.limit ? entries.at(-1)!.id : null };
}
