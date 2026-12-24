/** 단일 상주 수집기가 Entry와 원문 저장 상태를 대기열로 사용한다(ADR-0023). */
import { setTimeout as sleep } from 'node:timers/promises';
import { SpanStatusCode } from '@opentelemetry/api';
import { traceWork } from '../shared/tracing.ts';
import { logger } from '../shared/logger.ts';
import { and, desc, eq, gte, inArray, isNull, lt, lte, notInArray, sql, type SQL } from 'drizzle-orm';
import { database } from '../db/database-client.ts';
import { collectionError, contentDomainCircuit as circuit, entry, entryContent, feed } from '../db/schema.ts';
import { feedDefinitions, supportsContentPrefetch } from '../feed-definitions.ts';
import { fetchBytesWithTrace, fetchPageWithTrace } from '../shared/original-fetch.ts';
import { ReaderFailure, type OriginalPageFetcher } from '@trendboda/reader/original-page';
import { readOriginal } from '@trendboda/reader/readable-content';
import { beginProbe, isSiteFailure, computeSiteFailureState, parseRetryAfter } from './content-circuit.ts';

const supportedFeedIds = feedDefinitions.filter(supportsContentPrefetch).map(({ id }) => id);

const pageSize = 100;

async function loadCandidates(condition: SQL, selectedFeeds: Set<string>, blocked: Set<string>, before?: { seen: string; id: number }) {
  return database.select({ id: entry.id, feedId: entry.feedId, url: entry.url,
    // DB의 마이크로초 정밀도를 유지해야 같은 시각에 들어온 후보를 건너뛰지 않는다.
    seen: sql<string>`${entry.firstSeenAt}::text`, attemptCount: entryContent.attemptCount })
    .from(entry).innerJoin(feed, eq(feed.id, entry.feedId))
    .leftJoin(entryContent, eq(entryContent.entryId, entry.id))
    .where(and(
      inArray(feed.id, supportedFeedIds), eq(feed.prefetchContent, true), eq(feed.paused, false),
      selectedFeeds.size ? notInArray(entry.feedId, [...selectedFeeds]) : undefined,
      // 앞 페이지에서 이미 대기 중으로 판정한 호스트만 제외한다. 일반적인 URL 외에는 아래의 URL 파서가 판정한다.
      blocked.size ? notInArray(sql<string>`coalesce(lower(substring(${entry.url} from '^https?://([^/?#:@]+)(?::[0-9]+)?(?:[/?#]|$)')), '')`, [...blocked]) : undefined,
      before && sql`(${entry.firstSeenAt}, ${entry.id}) < (${before.seen}::timestamptz, ${before.id})`,
      condition,
    )).orderBy(desc(entry.firstSeenAt), desc(entry.id)).limit(pageSize);
}

const circuitColumns = { domain: circuit.domain, state: circuit.state, openedUntil: circuit.openedUntil,
  nextAllowedAt: circuit.nextAllowedAt, consecutiveFailures: circuit.consecutiveFailures, openCount: circuit.openCount };
type Limit = Pick<typeof circuit.$inferSelect, keyof typeof circuitColumns>;
type Candidate = Awaited<ReturnType<typeof loadCandidates>>[number] & { domain: string; limit?: Limit };

const COOLDOWN_MILLISECONDS = 5000;

class HostUnavailable extends Error {
  readonly retryAt: Date;

  constructor(retryAt: Date) {
    super('요청 호스트 대기 중');
    this.retryAt = retryAt;
  }
}

function makeRecoveredCircuit(updatedAt: Date) {
  return { updatedAt, nextAllowedAt: new Date(updatedAt.getTime() + COOLDOWN_MILLISECONDS),
    state: 'closed' as const, consecutiveFailures: 0, openCount: 0, lastError: null, openedUntil: null };
}

async function startProbe(limit: Limit | undefined, time: Date) {
  if (limit?.state === 'open') {
    await database.update(circuit).set({ state: 'half_open', openedUntil: null, updatedAt: time })
      .where(eq(circuit.domain, limit.domain));
  }
}

async function fetchCandidate(candidate: Candidate, owners: Map<string, number>, fetchPage: OriginalPageFetcher, now: () => Date) {
  let { domain, limit } = candidate;
  await startProbe(limit, now());
  const forwarded = new Set<string>();
  let downloadedPageHost: string | undefined;

  // 한 턴이 끝날 때까지 호스트를 한 Entry에 배정한다. 같은 글의 리다이렉트는 순차 실행된다.
  const reserveDestination = async (destination: URL) => {
    const target = destination.hostname;
    if (target === downloadedPageHost) {
      // 같은 호스트에서 다른 언어의 원문이나 바이너리를 이어 받으면 여기서 간격을 둔다.
      await sleep(COOLDOWN_MILLISECONDS);
      downloadedPageHost = undefined;
    }
    if (target === domain) return;
    forwarded.add(domain);
    const owner = owners.get(target);
    if (owner !== undefined && owner !== candidate.id) {
      throw new HostUnavailable(new Date(now().getTime() + COOLDOWN_MILLISECONDS));
    }
    owners.set(target, candidate.id);
    const [next] = await database.select(circuitColumns).from(circuit).where(eq(circuit.domain, target));
    const time = now();
    if (owner !== candidate.id && !beginProbe(next, time)) {
      throw new HostUnavailable(new Date(Math.max(next.openedUntil?.getTime() ?? 0, next.nextAllowedAt?.getTime() ?? 0)));
    }
    await startProbe(next, time);
    domain = target;
    forwarded.delete(domain);
    limit = next;
  };

  try {
    const view = await readOriginal(candidate.url, async (url) => {
      if (downloadedPageHost) await reserveDestination(new URL(url));
      const page = await fetchPage(url, reserveDestination);
      downloadedPageHost = domain;
      return page;
    }, async (url) => {
      await reserveDestination(new URL(url));
      return fetchBytesWithTrace(url, reserveDestination);
    });
    return { domain, view };
  } catch (error) {
    if (!(error instanceof ReaderFailure || error instanceof HostUnavailable)) throw error;
    return { domain, limit, error };
  } finally {
    // 다른 호스트까지 성공적으로 연결한 경유지의 복구 확인을 마친다.
    // A → B → A처럼 다시 방문한 최종 호스트는 본문 추출 결과로만 판단한다.
    if (forwarded.size) {
      const reset = makeRecoveredCircuit(now());
      await database.insert(circuit).values([...forwarded].map((host) => ({ domain: host, ...reset })))
        .onConflictDoUpdate({ target: circuit.domain, set: reset });
    }
  }
}

// 사용자가 먼저 저장한 ready 행은 지연된 자동 수집 결과로 갱신하지 않는다.
const automaticUpdate = { target: entryContent.entryId, setWhere: eq(entryContent.status, 'deferred') };

async function prefetch(candidate: Candidate, owners: Map<string, number>, fetchPage: OriginalPageFetcher, now: () => Date) {
  return traceWork('entry.prefetch', { attributes: { 'feed.id': candidate.feedId, 'entry.id': candidate.id } },
    async (span) => {
      const start = performance.now();
      const result = await storeCandidate(candidate, owners, fetchPage, now);
      if (!result) return;
      const fields = { event: 'entry.prefetch', feedId: candidate.feedId, entryId: candidate.id, durationMs: performance.now() - start };
      if (result.error) {
        span.setStatus({ code: SpanStatusCode.ERROR });
        logger.error({ ...fields, outcome: 'failed', reason: result.error.reason }, '원문 수집 실패');
      } else {
        logger.info({ ...fields, outcome: 'success' }, '원문 수집 완료');
      }
    });
}

async function storeCandidate(candidate: Candidate, owners: Map<string, number>, fetchPage: OriginalPageFetcher, now: () => Date) {
  const attemptCount = (candidate.attemptCount ?? 0) + 1;
  const { domain, view, error, limit } = await fetchCandidate(candidate, owners, fetchPage, now);
  // 네트워크 요청 중 Feed가 삭제되면 늦은 응답을 버린다. 저장 중에는 삭제가 기다린다.
  return database.transaction(async (transaction) => {
    const [current] = await transaction.select({ id: feed.id }).from(feed).where(eq(feed.id, candidate.feedId)).for('key share');
    if (!current) return;
    if (error instanceof HostUnavailable) {
      const waiting = { status: 'deferred' as const, nextRetryAt: error.retryAt };
      await transaction.insert(entryContent).values({ entryId: candidate.id, ...waiting, fetchedAt: now() })
        .onConflictDoUpdate({ ...automaticUpdate, set: waiting });
      return;
    }
    const updatedAt = now();
    if (error) {
      await transaction.insert(collectionError).values({
        feedId: candidate.feedId, entryId: candidate.id, domain: domain || null,
        message: error.message, occurredAt: updatedAt,
      });
      const siteFailure = domain && isSiteFailure(error);
      if (siteFailure) {
        const current = limit ?? { consecutiveFailures: 0, openCount: 0 };
        const nextAllowedAt = parseRetryAfter(error.retryAfter, updatedAt);
        const change = { ...computeSiteFailureState(current, updatedAt, error.httpStatus, nextAllowedAt),
          updatedAt, lastError: error.message, nextAllowedAt };
        await transaction.insert(circuit).values({ domain, ...change })
          .onConflictDoUpdate({ target: circuit.domain, set: change });
      }
      const retry = siteFailure && attemptCount < 3;
      const failure = { status: retry ? 'deferred' as const : 'failed' as const, attemptCount,
        errorReason: error.reason, errorMessage: error.message, fetchedAt: updatedAt,
        nextRetryAt: retry ? new Date(updatedAt.getTime() + (attemptCount === 1 ? 5 : 15) * 60_000) : null };
      await transaction.insert(entryContent).values({ entryId: candidate.id, ...failure })
        .onConflictDoUpdate({ ...automaticUpdate, set: failure });
      return { error };
    }
    const { title, markdown, siteName, byline } = view;
    const reset = makeRecoveredCircuit(updatedAt);
    const content = { title, markdown, siteName, byline, fetchedAt: updatedAt, status: 'ready' as const,
      attemptCount, errorReason: null, errorMessage: null, nextRetryAt: null };
    await transaction.insert(entryContent).values({ entryId: candidate.id, ...content })
      .onConflictDoUpdate({ ...automaticUpdate, set: content });
    await transaction.insert(circuit).values({ domain, ...reset })
      .onConflictDoUpdate({ target: circuit.domain, set: reset });
    return { error: undefined };
  });
}

// 과거 글은 남은 자리에 한 턴 한 건만 채운다. 차단된 호스트가 한 페이지를 채워도 다음 후보를 찾는다.
async function selectCandidates(time: Date) {
  const cutoff = new Date(time.getTime() - 3 * 86_400_000);
  const selected = new Map<string, Candidate>();
  const selectedFeeds = new Set<string>();
  const blocked = new Set<string>();
  const queues = [
    { condition: and(isNull(entryContent.entryId), gte(entry.firstSeenAt, cutoff))!, backfill: false },
    { condition: and(eq(entryContent.status, 'deferred'), lt(entryContent.attemptCount, 3), lte(entryContent.nextRetryAt, time))!, backfill: false },
    { condition: and(isNull(entryContent.entryId), lt(entry.firstSeenAt, cutoff))!, backfill: true },
  ];
  for (const { condition, backfill } of queues) {
    let before: { seen: string; id: number } | undefined;
    while (true) {
      const rows = await loadCandidates(condition, selectedFeeds, blocked, before);
      if (!rows.length) break;
      const candidates = rows.map((row) => ({ ...row, domain: URL.parse(row.url)?.hostname ?? '' }));
      const domains = [...new Set(candidates.map(({ domain }) => domain))];
      const limits = await database.select(circuitColumns).from(circuit).where(inArray(circuit.domain, domains));
      const byDomain = new Map(limits.map((limit) => [limit.domain, limit]));
      for (const candidate of candidates) {
        const limit = byDomain.get(candidate.domain);
        if (!beginProbe(limit, time)) {
          blocked.add(candidate.domain);
          continue;
        }
        if (selected.has(candidate.domain) || selectedFeeds.has(candidate.feedId)) continue;
        selected.set(candidate.domain, { ...candidate, limit });
        selectedFeeds.add(candidate.feedId);
        if (selected.size === 3 || backfill) return selected;
      }
      if (rows.length < pageSize) break;
      before = rows.at(-1);
    }
  }
  return selected;
}

/** 최근 미수집 글, 재시도, 과거 미수집 글 순으로 최대 세 호스트에서 가져온다(ADR-0023). */
export async function runContentPrefetchTurn({ fetchOriginalPage: fetchPage = fetchPageWithTrace, now }: {
  fetchOriginalPage?: OriginalPageFetcher;
  now: () => Date;
}) {
  const selected = await selectCandidates(now());
  // 한 요청의 예외로 나머지 요청이 다음 턴과 겹치지 않게 모두 기다린다.
  const owners = new Map([...selected.values()].map(({ domain, id }) => [domain, id]));
  const results = await Promise.allSettled([...selected.values()].map((candidate) => prefetch(candidate, owners, fetchPage, now)));
  for (const result of results) if (result.status === 'rejected') throw result.reason;
}
