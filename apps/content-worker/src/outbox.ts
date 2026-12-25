/** 응답을 확인할 때까지 본문을 로컬 SQLite에 보관한다. 전송 대상이 다른 환경과 섞지 않는다. */
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** 저장소의 전송 단위. 인증 정보는 저장하지 않는다. */
export type Pending = { entryId: number; feedId: string; body: string };

/** 서버별로 미전송 본문을 관리한다. 재시작 시에도 최초 저장한 요청을 재사용한다. */
export function openOutbox(path: string, server: string) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const database = new DatabaseSync(path);
  chmodSync(path, 0o600);
  database.exec(`PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS outbox (
      server TEXT NOT NULL, entryId INTEGER NOT NULL, feedId TEXT NOT NULL,
      body TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, error TEXT,
      createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (server, entryId)
    )`);
  database.exec(`CREATE TABLE IF NOT EXISTS briefing_outbox (
    server TEXT NOT NULL, idempotencyKey TEXT NOT NULL, body TEXT NOT NULL,
    createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (server, idempotencyKey)
  )`);
  const drafts = database.prepare('SELECT idempotencyKey, createdAt FROM briefing_outbox WHERE server = ? ORDER BY rowid');
  const draft = database.prepare('SELECT body FROM briefing_outbox WHERE server = ? AND idempotencyKey = ?');
  const enqueue = database.prepare('INSERT INTO briefing_outbox(server, idempotencyKey, body) VALUES (?, ?, ?) ON CONFLICT DO NOTHING');
  const confirm = database.prepare('DELETE FROM briefing_outbox WHERE server = ? AND idempotencyKey = ? AND body = ?');
  const get = database.prepare('SELECT entryId, feedId, body FROM outbox WHERE server = ? AND entryId = ?');
  const list = database.prepare(`SELECT entryId, feedId, attempts, error, createdAt FROM outbox
    WHERE server = ? AND (? IS NULL OR feedId = ?) ORDER BY rowid`);
  const put = database.prepare('INSERT INTO outbox(server, entryId, feedId, body) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING');
  const fail = database.prepare('UPDATE outbox SET attempts = attempts + 1, error = ? WHERE server = ? AND entryId = ?');
  const remove = database.prepare('DELETE FROM outbox WHERE server = ? AND entryId = ?');
  return {
    list: (feedId?: string) => list.all(server, feedId ?? null, feedId ?? null),
    get: (entryId: number) => get.get(server, entryId) as Pending | undefined,
    put: (item: Pending) => put.run(server, item.entryId, item.feedId, item.body),
    fail: (entryId: number, error: string) => fail.run(error, server, entryId),
    remove: (entryId: number) => remove.run(server, entryId),
    briefings: () => drafts.all(server) as { idempotencyKey: string; createdAt: string }[],
    briefing: (key: string) => draft.get(server, key)?.body as string | undefined,
    enqueue: (key: string, body: string) => enqueue.run(server, key, body),
    confirm: (key: string, body: string) => confirm.run(server, key, body),
    close: () => database.close(),
  };
}

/** 단일 실행에서 사용하는 전송 대기열. */
export type Outbox = ReturnType<typeof openOutbox>;
