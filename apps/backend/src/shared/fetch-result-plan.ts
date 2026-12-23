/**
 * Fetch Attempt가 Handler에게서 받은 EntryDraft 목록을 "무엇을 저장할지"로 바꾸는 순수 규칙.
 * DB·시계·네트워크를 쓰지 않으므로 규칙만 따로 테스트한다. 저장과 트랜잭션은 `fetch-attempt.ts`가 맡는다.
 */
import type { FeedDefinition } from '../feed-definitions.ts';
import { isCalendarDay } from './calendar-day.ts';
import { makeDedupKey } from './dedup-key.ts';
import type { EntryDraft } from './entry-draft.ts';

/** 저장할 Entry 한 건. `feed_id`와 `id`는 저장하는 쪽이 채운다. */
export type PlannedEntry = {
  dedupKey: string;
  url: string;
  title: string;
  publishedAt: Date | undefined;
  author: string | undefined;
  summary: string | undefined;
  /** Ranked Feed의 `metrics`는 처음 봤을 때의 값으로 여기에 합쳐져 있다(ADR-0009). */
  extra: Record<string, unknown> | undefined;
  raw: unknown;
};

/** Rank Snapshot에 남길 한 줄. 배열에서의 위치가 Rank다(위치 + 1). */
export type PlannedRankSnapshotItem = { dedupKey: string; metrics: Record<string, unknown> | undefined };

/** `planFetchResult`가 계산한 저장 계획. */
export type FetchPlan = {
  /** 저장할 Entry. 게시 시각이 빠른 것부터 정렬되어 있다. */
  entries: PlannedEntry[];
  /** Rank Snapshot에 남길 항목. Handler가 돌려준 순서이고 같은 Entry는 앞의 것만 남는다. Standard Feed는 `null`이다. */
  rankSnapshot: PlannedRankSnapshotItem[] | null;
};

/** `planFetchResult`가 선언과 DB에서 읽은 값 중 계획에 필요한 것. */
export type FetchPlanSettings = {
  /** Ranked Feed가 이번에 가져올 순위 수. Standard Feed는 `undefined`. */
  rankLimit: number | undefined;
  /** 0건을 정상으로 볼지 여부(ADR-0005). */
  allowEmpty: boolean | undefined;
  /** 게시일 하한(`YYYY-MM-DD`, UTC). */
  publishedSince: string | undefined;
  /** 공모전의 한국 날짜 하한. 게시일이 없으면 접수 시작일을 비교한다. */
  contestSince?: string;
};

/**
 * Ranked Feed가 이번에 가져올 순위 수. DB 값이 원본이고, 없으면 선언 값을 쓴다(ADR-0009). Standard Feed는 `undefined`.
 *
 * @param storedRankLimit - DB `feed.rank_limit`.
 */
export function resolveRankLimit(definition: FeedDefinition, storedRankLimit: number | null): number | undefined {
  if (definition.kind !== 'ranked') return undefined;
  return storedRankLimit ?? definition.rankLimit;
}

/**
 * Handler가 돌려준 목록에서 저장 계획을 만든다. 규칙의 순서가 곧 의미이므로 한곳에 둔다.
 *
 * 1. Ranked Feed면 목록을 `rankLimit`개로 자른다.
 * 2. 자른 목록이 0건이고 `allowEmpty`가 아니면 실패다(ADR-0005). 정보원 구조가 바뀐 신호이기 때문이다.
 * 3. 그 뒤에 게시일 하한으로 거른다. 하한으로 모두 걸러져 0건이 되는 것은 정상이라, 2번보다 먼저 거르면 안 된다.
 *    공모전 하한을 따로 둔 경우에만 게시 시각이 없는 항목도 접수 시작일로 거른다.
 * 4. Entry는 게시 시각이 빠른 것부터 저장해서 `entry.id` 순서가 "First Seen → 게시 시각" 순서가 되게 한다.
 *    게시 시각이 없는 항목은 안정 정렬 덕분에 Handler 순서를 유지한다. `metrics`는 `extra`에 합친다.
 * 5. Rank Snapshot은 3번까지 거른 목록을 Handler 순서 그대로 쓰고, 같은 Dedup Key는 앞의 순위만 남긴다.
 *
 * @param fetchedDrafts - Handler가 돌려준 목록. 정보원의 순서를 지키고 있어야 한다.
 * @throws 0건 판정에 걸리면 `Error`. `runFetchAttempt`가 실패로 기록한다.
 */
export function planFetchResult(fetchedDrafts: EntryDraft[], { rankLimit, allowEmpty, publishedSince, contestSince }: FetchPlanSettings): FetchPlan {
  const limitedDrafts = rankLimit === undefined ? fetchedDrafts : fetchedDrafts.slice(0, rankLimit);
  if (limitedDrafts.length === 0 && !allowEmpty) {
    throw new Error('Handler가 0건을 돌려줬습니다. 정보원 구조가 바뀌었을 수 있습니다');
  }
  const drafts = filterByContestSince(filterByPublishedSince(limitedDrafts, publishedSince), contestSince);
  const keyedDrafts = drafts.map((draft) => ({ draft, dedupKey: makeDedupKey(draft) }));
  return {
    entries: keyedDrafts
      .toSorted((first, second) => (first.draft.publishedAt?.getTime() ?? 0) - (second.draft.publishedAt?.getTime() ?? 0))
      .map(({ draft, dedupKey }) => toPlannedEntry(draft, dedupKey)),
    rankSnapshot: rankLimit === undefined ? null : planRankSnapshot(keyedDrafts),
  };
}

/** 게시일 하한보다 먼저 게시된 항목을 버린다. 게시 시각이 없는 항목은 남긴다. */
function filterByPublishedSince(drafts: EntryDraft[], publishedSince: string | undefined): EntryDraft[] {
  if (publishedSince === undefined) return drafts;
  const lowerBound = new Date(`${publishedSince}T00:00:00Z`);
  return drafts.filter((draft) => draft.publishedAt === undefined || draft.publishedAt >= lowerBound);
}

/** 등록일과 접수 시작일이 모두 없으면 수집일로 추정하지 않는다. */
function filterByContestSince(drafts: EntryDraft[], since: string | undefined): EntryDraft[] {
  if (!since) return drafts;
  const lowerBound = new Date(`${since}T00:00:00+09:00`);
  return drafts.filter(({ publishedAt, extra }) => {
    if (publishedAt) return publishedAt >= lowerBound;
    const start = extra?.startDate;
    return isCalendarDay(start) && start >= since;
  });
}

function toPlannedEntry(draft: EntryDraft, dedupKey: string): PlannedEntry {
  return {
    dedupKey,
    url: draft.url,
    title: draft.title,
    publishedAt: draft.publishedAt,
    author: draft.author,
    summary: draft.summary,
    extra: draft.metrics ? { ...draft.extra, ...draft.metrics } : draft.extra,
    raw: draft.raw,
  };
}

function planRankSnapshot(keyedDrafts: { draft: EntryDraft; dedupKey: string }[]): PlannedRankSnapshotItem[] {
  const seenDedupKeys = new Set<string>();
  return keyedDrafts.flatMap(({ draft, dedupKey }) => {
    if (seenDedupKeys.has(dedupKey)) return [];
    seenDedupKeys.add(dedupKey);
    return [{ dedupKey, metrics: draft.metrics }];
  });
}
