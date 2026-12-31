import { setTimeout as sleep } from 'node:timers/promises';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { BookmarkedEntryView, EntryView, FeedGroupView, FeedSummary, RankSnapshotView } from '@trendboda/api-types';
import { runFetchAttempt } from '../../src/shared/fetch-attempt.ts';
import type { EntryDraft } from '../../src/shared/entry-draft.ts';
import { connectionPool, database } from '../../src/db/database-client.ts';
import { entry, feed } from '../../src/db/schema.ts';
import { feedDefinitions } from '../../src/feed-definitions.ts';
import { resetDatabase } from '../../src/test-support/reset-database.ts';
import { buildServer } from '../../src/server/build-server.ts';

// 라우트는 코드의 Feed 선언을 기준으로 동작하므로, 실제로 선언된 Feed id를 쓴다.
// Standard Feed는 geeknews·openai-news, Ranked Feed는 hn-best다.
let server: FastifyInstance;

/** Feed에 Entry를 count개 넣는다. id는 넣은 순서대로 커진다. */
async function insertEntries(feedId: string, count: number) {
  await database.insert(entry).values(
    Array.from({ length: count }, (_, index) => ({
      feedId,
      dedupKey: `ext:${feedId}-${index}`,
      url: `https://example.com/${feedId}/${index}`,
      title: `${feedId} ${index}`,
      raw: { secret: '원본' },
    })),
  );
}

const moveCursor = (feedId: string, entryId: unknown) =>
  server.inject({ method: 'PUT', url: `/api/feeds/${feedId}/read-cursor`, payload: { entryId } });

beforeAll(async () => {
  server = await buildServer({ logger: false });
});
beforeEach(async () => {
  await resetDatabase();
  await database.insert(feed).values([
    { id: 'geeknews', intervalMinutes: 60 },
    { id: 'openai-news', intervalMinutes: 60 },
    { id: 'hn-best', intervalMinutes: 360, rankLimit: 100 },
    { id: 'removed-feed', intervalMinutes: 60 }, // 선언에서 빠진 Feed
  ]);
  await insertEntries('geeknews', 5); // id 1~5
  await insertEntries('openai-news', 2); // id 6~7
});
afterAll(async () => {
  await server.close();
  await connectionPool.end();
});

describe('GET /api/feeds', () => {
  it('선언된 Feed만 선언 순서대로, 종류·안 읽음 수·마지막 Entry id를 함께 준다', async () => {
    await moveCursor('geeknews', 2);
    const feeds = (await server.inject('/api/feeds')).json<FeedSummary[]>();
    expect(feeds.map((summary) => [summary.id, summary.kind, summary.unreadCount, summary.readCursorEntryId, summary.latestEntryId])).toEqual([
      ['hn-best', 'ranked', 0, null, null],
      ['geeknews', 'standard', 3, 2, 5],
      ['openai-news', 'standard', 2, null, 7],
    ]);
  });

  it('Ranked Feed는 Entry가 쌓여도 안 읽음으로 세지 않는다 (ADR-0009)', async () => {
    await insertEntries('hn-best', 3);
    const feeds = (await server.inject('/api/feeds')).json<FeedSummary[]>();
    expect(feeds.find((summary) => summary.id === 'hn-best')).toMatchObject({ unreadCount: 0, latestEntryId: 10 });
  });

  it('Feed Group에 든 Feed는 Group과 축 위의 값을 함께 준다 (ADR-0010)', async () => {
    const feeds = (await server.inject('/api/feeds')).json<FeedSummary[]>();
    expect(feeds.find((summary) => summary.id === 'hn-best')?.group).toEqual({ id: 'hacker-news', variant: { section: 'best' } });
    expect(feeds.find((summary) => summary.id === 'geeknews')?.group).toBeNull();
  });
});

describe('GET /api/feed-groups', () => {
  it('Group과 축을 선언 순서대로 준다', async () => {
    const groups = (await server.inject('/api/feed-groups')).json<FeedGroupView[]>();
    expect(groups.map((group) => [group.id, group.axes.map((axis) => axis.key)])).toEqual([
      ['hacker-news', ['section']],
      ['producthunt-top', ['period']],
      ['trendshift', ['period', 'language']],
      ['hellogithub-ranking', ['period', 'language']],
      ['wanted', ['role']],
    ]);
  });
});

describe('GET /api/feeds/:feedId/entries', () => {
  it('after는 그보다 새로운 Entry를, before는 그보다 오래된 가장 가까운 Entry를 오름차순으로 준다', async () => {
    const after = (await server.inject('/api/feeds/geeknews/entries?after=2&limit=2')).json<EntryView[]>();
    expect(after.map((item) => item.id)).toEqual([3, 4]);
    const before = (await server.inject('/api/feeds/geeknews/entries?before=5&limit=2')).json<EntryView[]>();
    expect(before.map((item) => item.id)).toEqual([3, 4]);
  });

  it('다른 Feed의 Entry는 섞이지 않고, 정보원 원본(raw)은 응답에 없다 (ADR-0003)', async () => {
    const response = await server.inject('/api/feeds/openai-news/entries');
    expect(response.json<EntryView[]>().map((item) => item.id)).toEqual([6, 7]);
    expect(response.body).not.toContain('raw');
    expect(response.body).not.toContain('원본');
  });

  it('잘못된 쿼리는 400이다', async () => {
    expect((await server.inject('/api/feeds/geeknews/entries?limit=0')).statusCode).toBe(400);
    expect((await server.inject('/api/feeds/geeknews/entries?after=abc')).statusCode).toBe(400);
  });
});

describe('PUT /api/feeds/:feedId/read-cursor', () => {
  it('최신 쪽으로만 움직인다', async () => {
    expect((await moveCursor('geeknews', 4)).json()).toEqual({ readCursorEntryId: 4 });
    expect((await moveCursor('geeknews', 2)).json()).toEqual({ readCursorEntryId: 4 });
  });

  it('다른 Feed의 Entry id는 404, 형식이 틀리면 400이다', async () => {
    expect((await moveCursor('geeknews', 6)).statusCode).toBe(404);
    expect((await moveCursor('geeknews', 'x')).statusCode).toBe(400);
  });

  it('Ranked Feed에는 Read Cursor가 없어서 409다 (ADR-0009)', async () => {
    expect((await moveCursor('hn-best', 1)).statusCode).toBe(409);
  });
});

describe('Entry 상태 API', () => {
  it('Opened At은 처음 연 시각만 남긴다', async () => {
    expect((await server.inject({ method: 'POST', url: '/api/entries/1/open' })).statusCode).toBe(204);
    const [first] = (await server.inject('/api/feeds/geeknews/entries?limit=1')).json<EntryView[]>();
    await server.inject({ method: 'POST', url: '/api/entries/1/open' });
    const [second] = (await server.inject('/api/feeds/geeknews/entries?limit=1')).json<EntryView[]>();
    expect(first.openedAt).not.toBeNull();
    expect(second.openedAt).toBe(first.openedAt);
  });

  it('Bookmark 목록은 여러 Feed를 최근 Bookmark 순으로 모으고, 해제하면 빠진다 (Q46)', async () => {
    await server.inject({ method: 'PUT', url: '/api/entries/1/bookmark' });
    await server.inject({ method: 'PUT', url: '/api/entries/6/bookmark' });
    await server.inject({ method: 'PUT', url: '/api/entries/1/bookmark' }); // 이미 한 Bookmark는 처음 시각을 지킨다
    const bookmarks = (await server.inject('/api/bookmarks')).json<BookmarkedEntryView[]>();
    expect(bookmarks.map((item) => [item.id, item.feedTitle])).toEqual([
      [6, 'OpenAI News'],
      [1, 'GeekNews'],
    ]);

    await server.inject({ method: 'DELETE', url: '/api/entries/6/bookmark' });
    expect((await server.inject('/api/bookmarks')).json<BookmarkedEntryView[]>().map((item) => item.id)).toEqual([1]);
  });

  it('선언에서 빠진 Feed의 Bookmark와 Entry는 유지하고 이름 대신 Feed ID를 표시한다', async () => {
    const feedId = 'removed-feed';
    const [saved] = await database.insert(entry).values({
      feedId, dedupKey: 'old', title: '보관한 글', url: 'https://example.org/old', raw: {}, bookmarkedAt: new Date(),
    }).returning({ id: entry.id });
    const expected = { id: saved.id, title: '보관한 글', feedId, feedTitle: feedId };
    expect((await server.inject('/api/feeds')).json<FeedSummary[]>().some((item) => item.id === feedId)).toBe(false);
    expect((await server.inject('/api/bookmarks')).json()).toMatchObject([expected]);
    expect((await server.inject('/api/entries/' + saved.id)).json()).toMatchObject(expected);
  });

  it('없는 Entry는 404다', async () => {
    expect((await server.inject({ method: 'POST', url: '/api/entries/999/open' })).statusCode).toBe(404);
    expect((await server.inject({ method: 'PUT', url: '/api/entries/999/bookmark' })).statusCode).toBe(404);
  });
});

describe('GET /api/feeds/:feedId/rank-snapshot (ADR-0009)', () => {
  const hnBest = feedDefinitions.find((definition) => definition.id === 'hn-best')!;
  const story = (id: string, score: number): EntryDraft => ({
    url: `https://example.com/${id}`,
    title: `글 ${id}`,
    externalId: id,
    metrics: { score },
    raw: {},
  });
  /** hn-best를 실제 수집 경로로 한 번 수집한다. 목록 순서가 Rank다. */
  const collect = (stories: EntryDraft[]) =>
    runFetchAttempt(hnBest, async () => stories);
  const readSnapshot = async () => (await server.inject('/api/feeds/hn-best/rank-snapshot')).json<RankSnapshotView>();

  it('Snapshot이 아직 없으면 빈 순위표를 준다', async () => {
    expect(await readSnapshot()).toEqual({ snapshotId: null, takenAt: null, previousTakenAt: null, previousViewedAt: null, entries: [], droppedEntries: [] });
  });

  it('첫 Snapshot은 비교할 것이 없어 변동을 표시하지 않는다 (ADR-0022)', async () => {
    await collect([story('a', 300), story('b', 250)]);
    const snapshot = await readSnapshot();
    expect(snapshot.previousTakenAt).toBeNull();
    expect(snapshot.entries.map((item) => [item.title, item.rank, item.movement, item.previousRank])).toEqual([
      ['글 a', 1, null, null],
      ['글 b', 2, null, null],
    ]);
  });

  it('본 적이 없으면 직전 Snapshot과 비교해 순위 변동, NEW, 재진입, 빠짐을 준다', async () => {
    await collect([story('a', 300), story('b', 250), story('c', 200)]);
    await collect([story('c', 500), story('a', 400), story('d', 150)]);
    const second = await readSnapshot();
    expect(second.entries.map((item) => [item.title, item.rank, item.previousRank, item.movement])).toEqual([
      ['글 c', 1, 3, 'stayed'],
      ['글 a', 2, 1, 'stayed'],
      ['글 d', 3, null, 'new'],
    ]);
    expect(second.entries[0]).toMatchObject({ metrics: { score: 500 }, previousMetrics: { score: 200 } });
    expect(second.droppedEntries.map((item) => [item.title, item.previousRank])).toEqual([['글 b', 2]]);
    expect(second.previousViewedAt).toBeNull();

    await collect([story('b', 260), story('c', 520)]);
    const third = await readSnapshot();
    expect(third.entries.map((item) => [item.title, item.movement])).toEqual([
      ['글 b', 'reentered'],
      ['글 c', 'stayed'],
    ]);
  });

  const recordView = (snapshotId: number | null, feedId = 'hn-best') =>
    server.inject({ method: 'PUT', url: `/api/feeds/${feedId}/rank-view`, payload: { snapshotId } });
  /** 지금 순위표를 열어 본다. 화면처럼 받은 Snapshot을 본 것으로 기록한다. */
  const viewLatest = async () => {
    const snapshot = await readSnapshot();
    expect((await recordView(snapshot.snapshotId)).statusCode).toBe(204);
    return snapshot;
  };
  const readNewCount = async () => (await server.inject('/api/feeds')).json<FeedSummary[]>().find((summary) => summary.id === 'hn-best')?.rankSnapshotNewCount;
  const countNewInTable = async () => (await readSnapshot()).entries.filter((item) => item.movement === 'new').length;

  it('Feed 목록의 NEW 수는 다시 볼 순위표에서 NEW로 표시할 Entry 수와 같고, 보면 0이 된다 (ADR-0022)', async () => {
    await collect([story('a', 300), story('b', 250)]);
    expect(await readNewCount()).toBe(0); // 한 번도 보지 않은 순위표
    await viewLatest();

    await collect([story('a', 310), story('b', 240), story('c', 100)]);
    await collect([story('c', 120), story('a', 320), story('d', 90)]); // 보지 않은 사이에 c와 d가 들어왔다
    expect([await readNewCount(), await countNewInTable()]).toEqual([2, 2]);

    await viewLatest();
    expect(await readNewCount()).toBe(0);
    await collect([story('b', 260), story('c', 130)]); // b는 전에 발견한 적이 있어 재진입이다
    expect([await readNewCount(), await countNewInTable()]).toEqual([0, 0]);
  });

  it('사이에 여러 번 수집해도 지난번에 본 순위표와 비교한다 (ADR-0022)', async () => {
    await collect([story('a', 300), story('b', 250), story('c', 200)]);
    const firstView = await viewLatest();
    await collect([story('b', 310), story('a', 305), story('c', 210)]);
    await collect([story('c', 500), story('b', 320), story('a', 310)]);

    const snapshot = await readSnapshot();
    expect(snapshot.previousTakenAt).toBe(firstView.takenAt);
    expect(snapshot.previousViewedAt).not.toBeNull();
    expect(snapshot.entries.map((item) => [item.title, item.rank, item.previousRank])).toEqual([
      ['글 c', 1, 3],
      ['글 b', 2, 2],
      ['글 a', 3, 1],
    ]);
  });

  it('본 것을 기록하기 전과 후, 같은 순위표를 다시 봤을 때의 결과가 같다 (ADR-0022)', async () => {
    await collect([story('a', 300), story('b', 250)]);
    const beforeFirstView = await viewLatest();
    expect(await readSnapshot()).toEqual(beforeFirstView);

    await collect([story('b', 310), story('a', 305)]);
    const beforeView = await viewLatest();
    expect(beforeView.entries.map((item) => item.previousRank)).toEqual([2, 1]);
    expect(await readSnapshot()).toEqual(beforeView);
    await viewLatest();
    expect(await readSnapshot()).toEqual(beforeView);
  });

  it('같은 순위표를 다시 보면 마지막으로 본 시각이 비교 기준의 시각이 된다 (ADR-0022)', async () => {
    await collect([story('a', 300)]);
    await viewLatest();
    const betweenViews = new Date();
    await sleep(5); // 두 번 본 시각이 같은 밀리초가 되지 않게 한다
    await viewLatest();
    await collect([story('a', 310)]);

    expect(new Date((await readSnapshot()).previousViewedAt!).getTime()).toBeGreaterThan(betweenViews.getTime());
  });

  it('수집이 실패해도 마지막으로 성공한 순위표, 비교 기준, NEW 수를 지킨다', async () => {
    const failToCollect = () => runFetchAttempt(hnBest, async () => { throw new Error('수집 실패'); });
    await collect([story('a', 300)]);
    await failToCollect();
    const afterFailure = await readSnapshot();
    expect(afterFailure.snapshotId).toBe(1);
    expect(afterFailure.entries.map((item) => item.title)).toEqual(['글 a']);

    await collect([story('b', 400), story('a', 310)]);
    const compared = await readSnapshot();
    expect(compared.previousTakenAt).toBe(afterFailure.takenAt);
    expect(compared.entries.map((item) => [item.title, item.movement])).toEqual([['글 b', 'new'], ['글 a', 'stayed']]);

    await viewLatest();
    await collect([story('c', 500), story('b', 410), story('a', 320)]);
    await failToCollect();
    expect([await readNewCount(), await countNewInTable()]).toEqual([1, 1]);
  });

  it('이미 본 것보다 오래된 순위표를 봤다고 하면 무시한다 (ADR-0022)', async () => {
    await collect([story('a', 300), story('b', 250)]);
    const first = await viewLatest();
    await collect([story('b', 310), story('a', 305)]);
    const second = await viewLatest();

    expect((await recordView(first.snapshotId)).statusCode).toBe(204);

    expect(await readSnapshot()).toEqual(second);
  });

  it('그 Feed의 순위표가 아닌 것은 기록하지 않는다 (ADR-0022)', async () => {
    await runFetchAttempt(hnBest, async () => { throw new Error('수집 실패'); });
    expect((await recordView(1)).statusCode).toBe(404); // 실패한 수집은 Snapshot이 없다
    await collect([story('a', 300)]);
    expect((await recordView(2, 'geeknews')).statusCode).toBe(404);
    expect((await recordView(99)).statusCode).toBe(404);
    expect((await recordView(null)).statusCode).toBe(400);
    expect((await recordView(2)).statusCode).toBe(204);
  });

  it('Standard Feed와 선언되지 않은 Feed는 404다', async () => {
    expect((await server.inject('/api/feeds/geeknews/rank-snapshot')).statusCode).toBe(404);
    expect((await server.inject('/api/feeds/removed-feed/rank-snapshot')).statusCode).toBe(404);
  });
});
