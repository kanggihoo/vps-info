/** 상주·단발 실행과 종료 신호를 실제 목록 스케줄과 본문 저장으로 확인한다. */
import { EventEmitter } from 'node:events';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { connectionPool, database } from '../../src/db/database-client.ts';
import { collectorHeartbeat, entry, entryContent, feed, fetchAttempt } from '../../src/db/schema.ts';
import { feedDefinitions } from '../../src/feed-definitions.ts';
import { resetDatabase } from '../../src/test-support/reset-database.ts';
import { insertMissingFeeds } from '../../src/collector/feed-scheduler.ts';
import { runCollector } from '../../src/collector/collector-runner.ts';

const article = { url: 'https://example.org/1', title: '글', raw: {} };
const fetchEntries = async () => [article];
beforeEach(async () => {
  await resetDatabase();
  await insertMissingFeeds(feedDefinitions);
  await database.update(feed).set({ nextRunAt: new Date(Date.now() + 60_000) });
  await database.insert(entry).values({ feedId: 'geeknews', dedupKey: '1', ...article });
});
afterAll(() => connectionPool.end());

it('--once는 목록만 한 번 수집한다', async () => {
  const fetchOriginalPage = vi.fn();
  await runCollector(['--once', 'geeknews'], { fetchEntries, fetchOriginalPage });
  expect(fetchOriginalPage).not.toHaveBeenCalled();
  expect(await database.select({ status: fetchAttempt.status }).from(fetchAttempt)).toEqual([{ status: 'success' }]);
  expect(await database.select({ id: collectorHeartbeat.id }).from(collectorHeartbeat)).toEqual([]);
});

it.each(['SIGTERM', 'SIGINT'])('%s를 받으면 진행 중인 본문 저장까지 기다린 뒤 종료한다', async (signal) => {
  const signals = new EventEmitter();
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => { finish = resolve; });
  const fetchOriginalPage = vi.fn(async (finalUrl: string) => {
    await pending;
    return { finalUrl, status: 200, contentType: 'text/html', html: '<html><body><p>본문</p></body></html>' };
  });
  const running = runCollector([], { signals, fetchOriginalPage, fetchEntries });
  await vi.waitFor(() => expect(fetchOriginalPage).toHaveBeenCalledTimes(1));
  signals.emit(signal);
  const readHeartbeats = () => database.select({ stopped: collectorHeartbeat.stoppedAt }).from(collectorHeartbeat);
  expect(await readHeartbeats()).toEqual([{ stopped: null }]);
  finish();
  await running;
  expect(await readHeartbeats()).toEqual([{ stopped: expect.any(Date) }]);
  expect(await database.select({ status: entryContent.status }).from(entryContent)).toEqual([{ status: 'ready' }]);
});

it('본문 요청이 대기하다 예외로 끝나도 목록 실패의 재시도 시각과 Fetch Attempt를 보존한다', async () => {
  const signals = new EventEmitter();
  await database.update(feed).set({ nextRunAt: new Date(0), consecutiveFailures: 1 }).where(eq(feed.id, 'geeknews'));
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const fetchOriginalPage = vi.fn(async () => {
    await pending;
    throw new Error('원문 처리 예외');
  });
  const running = runCollector([], { signals, fetchOriginalPage, fetchEntries: async () => { throw new Error('목록 장애'); } });
  const readAttempts = () => database.select({ status: fetchAttempt.status, finished: fetchAttempt.finishedAt,
    message: fetchAttempt.errorMessage }).from(fetchAttempt);
  await vi.waitFor(() => expect(fetchOriginalPage).toHaveBeenCalledTimes(1));
  await vi.waitFor(async () => expect(await readAttempts()).toEqual([{ status: 'failed', finished: expect.any(Date), message: 'Error: 목록 장애' }]));
  const before = await readAttempts();
  release();
  signals.emit('SIGTERM');
  await running;
  expect(await readAttempts()).toEqual(before);
  expect(await database.select({ failures: feed.consecutiveFailures, next: feed.nextRunAt }).from(feed).where(eq(feed.id, 'geeknews')))
    .toEqual([{ failures: 2, next: new Date(before[0].finished!.getTime() + 15 * 60_000) }]);
});
