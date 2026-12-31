/**
 * DB의 Entry 행을 API 응답(`EntryView`)으로 바꾸는 규칙.
 * 조회 컬럼을 여기 한 곳에 모아 `raw`가 응답에 섞이지 않게 한다(ADR-0003).
 * 번역과 본문 상태가 없는 Entry도 목록에 포함한다(ADR-0011, ADR-0023).
 */
import { eq } from 'drizzle-orm';
import type { EntryView } from '@trendboda/api-types';
import { database } from '../db/database-client.ts';
import { entry, entryContent, entryTranslation } from '../db/schema.ts';

/** Entry와 Rank Snapshot 조회가 공유하는 공개 컬럼. 원본과 본문은 제외한다. */
export const entryViewColumns = {
  id: entry.id,
  feedId: entry.feedId,
  url: entry.url,
  title: entry.title,
  publishedAt: entry.publishedAt,
  author: entry.author,
  summary: entry.summary,
  extra: entry.extra,
  firstSeenAt: entry.firstSeenAt,
  openedAt: entry.openedAt,
  bookmarkedAt: entry.bookmarkedAt,
  contentStatus: entryContent.status,
  translatedTitle: entryTranslation.title,
  translatedSummary: entryTranslation.summary,
};

/** 본문이 없는 Entry도 결과에 포함한다. */
export const contentJoin = eq(entryContent.entryId, entry.id);

/** `entryViewColumns`의 번역 컬럼을 채우는 LEFT JOIN 조건. */
export const translationJoin = eq(entryTranslation.entryId, entry.id);

/** Entry에서 시작하는 조회에 번역과 본문 상태를 붙인다. 조건과 정렬은 호출하는 쪽에서 정한다. */
export function selectEntryViews() {
  return database.select(entryViewColumns).from(entry)
    .leftJoin(entryTranslation, translationJoin)
    .leftJoin(entryContent, contentJoin);
}

/** LEFT JOIN 결과의 null을 포함한 변환 전 Entry 한 행. */
export type EntryViewRow = Awaited<ReturnType<typeof selectEntryViews>>[number];

/** 조회한 행을 응답 형태로 바꾼다. 날짜는 ISO 8601 문자열이 된다. */
export function toEntryView(row: EntryViewRow): EntryView {
  return {
    ...row,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    firstSeenAt: row.firstSeenAt.toISOString(),
    openedAt: row.openedAt?.toISOString() ?? null,
    bookmarkedAt: row.bookmarkedAt?.toISOString() ?? null,
  };
}
