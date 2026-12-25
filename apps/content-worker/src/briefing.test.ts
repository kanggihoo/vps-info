/** 브리핑 범위, 검증과 서버별 재전송을 실제 임시 SQLite에서 확인한다. */
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { run } from './cli.ts';

let directory: string;
let file: string;
let env: NodeJS.ProcessEnv;
const empty = () => Response.json({ entries: [], nextAfterId: null });
const daily = (windowEnd: string) => ({ kind: 'briefing.daily', windowEnd });
const link = { title: '기사', url: 'https://example.org/post', entryId: 1 };
const card = { title: '주제', summary: '요약', links: [link], extra: { highlights: ['하나'] } };
const push = () => ['briefing', 'push', file];
const flush = ['briefing', 'flush', '--apply'];
const pending = ['briefing', 'pending'];
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'briefing-'));
  file = join(directory, 'draft.json');
  env = { INGEST_URL: 'https://example.org', INGEST_TOKEN: 'fixture', VPS_INFO_ENV_FILE: join(directory, 'none'), VPS_INFO_STATE_DIR: directory };
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

it('일일 진행 위치는 재전송 순서와 무관하고 별도 범위는 제외한다. 31일씩 이어 받는다', async () => {
  const briefings = [{ ...daily('2025-12-31'), extra: { scope: 'custom' } }, daily('2025-01-01'), daily('2025-02-01')];
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ briefings })).mockResolvedValueOnce(empty());
  const result = JSON.parse((await run(['briefing', 'fetch'], env, request)).output);
  expect(result).toMatchObject({ total: 0, windowStart: '2025-02-01T00:00:00.000Z', windowEnd: '2025-03-04T00:00:00.000Z',
    draft: { payload: { items: [], extra: { scope: 'daily', status: 'empty' } } } });
  expect(request.mock.calls[0][0]).toContain('briefings?kind=briefing.daily');
  expect(request.mock.calls[1][0]).toContain('entries?from=2025-02-01');
  writeFileSync(file, JSON.stringify(result.draft));
  expect(JSON.parse((await run(push(), env, request)).output)).toMatchObject({ preview: true, itemCount: 0 });
  expect(request).toHaveBeenCalledTimes(2);
  for (const invalid of [{}, { briefings: [daily('bad')] }, { briefings: [{}] }, { briefings: Array(100).fill(briefings[0]) }]) {
    await expect(run(['briefing', 'fetch'], env, async () => Response.json(invalid))).rejects.toThrow();
  }
});

it('첫 실행은 24시간이고 페이지가 실패하면 빈 초안을 만들지 않는다', async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ briefings: [] })).mockResolvedValueOnce(empty());
  const result = JSON.parse((await run(['briefing', 'fetch'], env, request)).output);
  expect(Date.parse(result.windowEnd) - Date.parse(result.windowStart)).toBe(86400000);
  request.mockResolvedValueOnce(Response.json({ briefings: [] })).mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(run(['briefing', 'fetch'], env, request)).rejects.toThrow('503');
});

it('별도 기간 초안은 순서와 무관하게 Feed를 키에 포함하고 서버가 버리는 필드를 거절한다', async () => {
  const request = vi.fn<typeof fetch>(async () => Response.json({
    entries: [{ ...link, id: 1, feedId: 'geeknews' }], nextAfterId: null,
  }));
  const fetchDraft = async (feeds: string) => JSON.parse((await run(['briefing', 'fetch', '--feed', feeds, '--since', '24h', '--to', '2026-01-02'], env, request)).output).draft;
  const draft = await fetchDraft('geeknews,hn-best');
  expect(draft.idempotencyKey).toBe((await fetchDraft('hn-best,geeknews')).idempotencyKey);
  expect(draft.idempotencyKey).not.toBe((await fetchDraft('geeknews')).idempotencyKey);
  const payload = { ...draft.payload, title: '제목', summary: '요약', items: [card] };
  for (const patch of [{ title: '' }, { items: [] }, { items: [{ ...card, links: [] }] }, { topic: 'lost' },
    { windowStart: null }, { windowEnd: '2026-01-03' }, { items: [{ ...card, highlights: [] }] }]) {
    writeFileSync(file, JSON.stringify({ ...draft, payload: { ...payload, ...patch } }));
    await expect(run([...push(), '--apply'], env, request)).rejects.toThrow();
  }
  writeFileSync(file, JSON.stringify({ ...draft, payload }));
  const guest = { ...env, INGEST_TOKEN: undefined };
  expect(JSON.parse((await run([...push(), '--dry-run'], guest, request)).output)).toMatchObject({ preview: true, itemCount: 1 });
  await expect(run([...push(), '--apply'], guest, request)).rejects.toThrow('INGEST_TOKEN');
  expect(request).toHaveBeenCalledTimes(3);
  expect(existsSync(join(directory, 'content-worker.db'))).toBe(false);
});

it('오류 또는 불일치 응답은 보관하고 서버별로 격리된 원본만 재전송한다', async () => {
  const { draft } = JSON.parse((await run(['briefing', 'fetch', '--feed', 'geeknews'], env, async () => empty())).output);
  writeFileSync(file, JSON.stringify(draft));
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 401 }));
  const failed = await run([...push(), '--apply'], env, request);
  expect(failed.code).toBe(2);
  expect(JSON.parse(failed.output)).toMatchObject({ pending: 1, stopped: '전송 중단 (HTTP 401)' });
  expect(request.mock.calls[0][1]).toMatchObject({ method: 'POST', redirect: 'error', headers: { authorization: 'Bearer fixture' } });
  expect((await run(pending, env)).output).not.toContain(draft.payload.summary);
  expect((await run(pending, { ...env, INGEST_URL: 'https://other.org' })).output).toBe('[]');
  expect((await run(['outbox', 'list'], env)).output).toBe('[]');
  writeFileSync(file, JSON.stringify({ ...draft, payload: { ...draft.payload, title: '다른 제목' } }));
  await expect(run([...push(), '--apply'], env, request)).rejects.toThrow('같은 키');
  const ack = { kind: draft.kind, idempotencyKey: draft.idempotencyKey, status: 'duplicate', briefingId: 42 };
  for (const patch of [{ status: 'invalid' }, { kind: 'entry.content' }, { idempotencyKey: 'other' }, { briefingId: 0 }]) {
    const result = await run(flush, env, async () => Response.json({ ...ack, ...patch }));
    expect(JSON.parse(result.output)).toMatchObject({ pending: 1 });
  }
  request.mockResolvedValueOnce(Response.json(ack));
  const sent = await run(flush, env, request);
  expect(JSON.parse(sent.output)).toMatchObject({ pending: 0, results: [{ status: 'duplicate', briefingId: 42 }] });
  expect(request.mock.calls[1][1]?.body).toBe(request.mock.calls[0][1]?.body);
  expect((await run(pending, env)).output).toBe('[]');
});

it('기존 JSON은 파일 한 건만 명시적으로 전송하고 원본과 키, 부가 정보를 보존한다', async () => {
  const draft = { schemaVersion: 1, source: { workerId: 'host', generatedAt: '2025-02-01' }, kind: 'briefing.daily', idempotencyKey: 'legacy',
    payload: { title: '제목', summary: '요약', windowStart: '2025-01-01', windowEnd: '2025-01-02', status: 'ok',
      items: [{ ...card, signals: { count: 1 }, links: [{ ...link, source: 'geeknews' }] }] } };
  writeFileSync(file, JSON.stringify(draft));
  const args = ['briefing', 'retry-legacy', file];
  const request = vi.fn<typeof fetch>(async () => Response.json({ kind: draft.kind, idempotencyKey: 'legacy', status: 'accepted', briefingId: 1 }));
  expect(JSON.parse((await run(args, env, request)).output)).toMatchObject({ preview: true });
  expect(request).not.toHaveBeenCalled();
  expect((await run([...args, '--apply'], env, request)).code).toBe(0);
  expect(JSON.parse(request.mock.calls[0][1]?.body as string)).toMatchObject({ idempotencyKey: 'legacy',
    payload: { extra: { scope: 'custom', status: 'ok' }, items: [{ extra: { highlights: ['하나'], signals: { count: 1 }, sources: ['geeknews'] } }] } });
  expect(existsSync(file)).toBe(true);
});

it('같은 시각의 ISO 표기와 공백을 정규화해 같은 범위와 키로 발행을 검증한다', async () => {
  const get = async (from: string, to: string) => JSON.parse((await run(
    ['briefing', 'fetch', '--from', from, '--to', to], env, async () => empty())).output).draft;
  const first = await get(' 2026-01-01 ', '2026-01-02');
  const second = await get('2026-01-01T09:00:00+09:00', ' 2026-01-02T00:00:00.000Z ');
  expect(first.idempotencyKey).toBe(second.idempotencyKey);
  expect(first.payload.windowStart).toBe('2026-01-01T00:00:00.000Z');
  writeFileSync(file, JSON.stringify(first));
  expect((await run(push(), env)).code).toBe(0);
});

it('기존 JSON의 extra를 보존하고 출처 없는 링크는 sources에 추가하지 않는다', async () => {
  const extra = { topic: 'ai', status: 'ok' };
  const cardExtra = { highlights: ['유지'], signals: { count: 2 }, sources: ['기존'] };
  const draft = { schemaVersion: 1, source: { workerId: 'host', generatedAt: '2025-02-01' }, kind: 'briefing.daily', idempotencyKey: 'old',
    payload: { title: '제목', summary: '요약', windowStart: '2025-01-01', windowEnd: '2025-01-02', extra,
      items: [{ ...card, extra: cardExtra }, { ...card, links: [link, { ...link, source: '소식' }] }, card] } };
  const args = ['briefing', 'retry-legacy', file];
  const request = vi.fn<typeof fetch>(async () => Response.json({ kind: draft.kind, idempotencyKey: 'old', status: 'accepted', briefingId: 2 }));
  for (const invalid of [{}, { ...draft, kind: 'entry.content' }, { ...draft, payload: { ...draft.payload, extra: { scope: 'daily' } } },
    { ...draft, payload: { ...draft.payload, windowEnd: draft.payload.windowStart } }, { ...draft, payload: { ...draft.payload, title: '글'.repeat(700000) } }]) {
    writeFileSync(file, JSON.stringify(invalid));
    await expect(run(args, env, request)).rejects.toThrow();
  }
  writeFileSync(file, JSON.stringify(draft));
  await expect(run([...args, '--apply'], { ...env, INGEST_TOKEN: undefined }, request)).rejects.toThrow('INGEST_TOKEN');
  expect(request).not.toHaveBeenCalled();
  await run([...args, '--apply'], env, request);
  const { payload } = JSON.parse(request.mock.calls[0][1]?.body as string);
  expect(payload.extra).toEqual({ ...extra, scope: 'custom' });
  expect(payload.items[0].extra).toEqual(cardExtra);
  expect(payload.items[1].extra).toEqual({ ...card.extra, sources: ['소식'] });
  expect(payload.items[2].extra).toEqual(card.extra);
});
