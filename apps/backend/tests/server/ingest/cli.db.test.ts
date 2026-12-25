/** 실제 CLI 프로세스 → Fastify → PostgreSQL을 연결해 저장본 조회와 일일 발행을 검증한다. */
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, expect, it } from 'vitest';
import { connectionPool, database } from '../../../src/db/database-client.ts';
import { briefing, entry, entryContent, feed } from '../../../src/db/schema.ts';
import { buildServer } from '../../../src/server/build-server.ts';
import { resetDatabase } from '../../../src/test-support/reset-database.ts';

afterAll(async () => { await connectionPool.end(); });

it('저장본을 열람 기록 없이 조회하고 브리핑을 미리보기, 발행, 중복 확인한 뒤 다음 범위를 이어 받는다', async () => {
  await resetDatabase();
  await database.insert(feed).values({ id: 'geeknews', intervalMinutes: 60 });
  const url = 'https://example.org/story';
  await database.insert(entry).values({ feedId: 'geeknews', dedupKey: 'one', title: '글', url, publishedAt: new Date('2024-10-01T15:00:00Z'), raw: {} });
  await database.insert(entryContent).values({ entryId: 1, markdown: '본문' });
  const token = 'tbi_' + crypto.randomUUID();
  const server = await buildServer({ logger: false, ingestToken: token });
  const dir = mkdtempSync(join(tmpdir(), 'cli-db-'));
  try {
    const address = await server.listen({ host: '127.0.0.1', port: 0 });
    const cli = resolve(import.meta.dirname, '../../../../content-worker/bin/vps-info');
    async function run(...args: string[]) {
      const { stdout } = await promisify(execFile)(process.execPath, [cli, ...args, '--json'], {
        env: { VPS_INFO_STATE_DIR: dir, VPS_INFO_ENV_FILE: join(dir, 'missing'), INGEST_URL: address, INGEST_TOKEN: token },
      });
      return JSON.parse(stdout);
    }
    expect(await run('entries', 'body', '1')).toEqual({ markdown: '본문' });
    expect(await run('entries', 'list', '--feed', 'geeknews', '--from', '2024-10-02', '--to', '2024-10-03'))
      .toMatchObject({ total: 1, entries: [{ id: 1 }] });
    expect(await run('entries', 'list', '--feed', 'geeknews', '--since', '24h')).toMatchObject({ total: 0 });
    const { draft, entries, windowEnd } = await run('briefing', 'fetch');
    expect(entries).toMatchObject([{ id: 1, feedId: 'geeknews' }]);
    const file = join(dir, 'draft.json');
    draft.payload.title = '소식';
    draft.payload.summary = '요약';
    draft.payload.items = [{ title: '글', summary: '요약', links: [{ entryId: 1, title: '출처', url }], extra: { signals: { count: 1 } } }];
    writeFileSync(file, JSON.stringify(draft));
    expect(await run('briefing', 'push', file)).toMatchObject({ preview: true });
    expect(await database.select({ id: briefing.id }).from(briefing)).toHaveLength(0);
    for (const status of ['accepted', 'duplicate']) {
      expect(await run('briefing', 'push', file, '--apply')).toMatchObject({ results: [{ status, briefingId: 1 }], pending: 0 });
    }
    expect(await run('briefing', 'list')).toMatchObject({ briefings: [{ items: draft.payload.items, extra: draft.payload.extra }] });
    expect(await run('briefing', 'fetch')).toMatchObject({ windowStart: windowEnd, total: 0, draft: { payload: { extra: { status: 'empty' } } } });
    expect(await database.select({ opened: entry.openedAt, fetched: entry.readerFetchedAt }).from(entry)).toEqual([{ opened: null, fetched: null }]);
    expect(await database.select({ cursor: feed.readCursorEntryId }).from(feed)).toEqual([{ cursor: null }]);
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);
