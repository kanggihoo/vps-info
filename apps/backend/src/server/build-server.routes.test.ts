/** 실제 Fastify prefix부터 Drizzle까지 연결한다. PostgreSQL 응답만 대체하고 SQL 동작은 tests/의 DB 테스트로 검증한다. */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildServer } from './build-server.ts';
import { TranslationFailure, type TextTranslator } from './entry/deepl-translator.ts';

const query = vi.hoisted(() => vi.fn());
vi.mock('../db/database-client.ts', async () => {
  const { drizzle } = await import('drizzle-orm/node-postgres');
  const { default: pg } = await import('pg');
  const client = new pg.Client();
  client.query = query;
  return { database: drizzle(client) };
});

/** Drizzle이 요청한 컬럼 순서대로 다음 PostgreSQL 응답을 준비한다. */
function returnRows(...rows: unknown[][]) {
  query.mockResolvedValueOnce({ rows });
}

const translateTexts = vi.fn<TextTranslator>();
const server = await buildServer({ logger: false, translateTexts, requestLlm: null, readDeepLUsage: null });
beforeEach(() => {
  query.mockReset();
  translateTexts.mockReset();
});
afterAll(() => server.close());

describe('Feed 목록과 탐색 순서', () => {
  it('선언 순서로 정렬하고 Ranked Feed의 과거 미확인 수를 숨긴다', async () => {
    const nextRunAt = '2026-12-18T00:00:00.000Z';
    returnRows(['geeknews', 3, 0, nextRunAt, 2, 5, 0], ['hn-best', 1, 0, nextRunAt, 4, 8, 3]);
    const response = await server.inject('/api/feeds');
    expect(response.json()).toMatchObject([
      { id: 'hn-best', kind: 'ranked', unreadCount: 0, rankSnapshotNewCount: 3 },
      { id: 'geeknews', kind: 'standard', unreadCount: 2, nextRunAt },
    ]);
  });

  const geeknews = { kind: 'feed', id: 'geeknews' };
  const hackerNews = { kind: 'group', id: 'hacker-news' };
  const trendshift = { kind: 'group', id: 'trendshift' };
  const url = '/api/feed-navigation-order';

  it('저장된 순서를 유지하며 없어진 줄과 중복을 빼고 새 Feed를 끝에 붙인다', async () => {
    returnRows(['hn-best'], ['hn-show'], ['trendshift-weekly'], ['geeknews'], ['removed']);
    returnRows([[{ kind: 'feed', id: 'removed' }], [trendshift, trendshift]]);
    const response = await server.inject(url);
    expect(response.json()).toEqual({ standard: [geeknews], ranked: [trendshift, hackerNews] });
  });

  it('구역별 줄이 정확해야 순서를 저장하고 중복된 요청은 409로 거절한다', async () => {
    const payload = { standard: [geeknews], ranked: [trendshift, hackerNews] };
    returnRows(['hn-best'], ['trendshift-weekly'], ['geeknews']);
    returnRows();
    const saved = await server.inject({ method: 'PUT', url, payload });
    expect(saved.json()).toEqual(payload);
    expect(query).toHaveBeenCalledTimes(2);

    returnRows(['hn-best'], ['trendshift-weekly'], ['geeknews']);
    const duplicate = await server.inject({ method: 'PUT', url, payload: { ...payload, ranked: [hackerNews, hackerNews] } });
    expect(duplicate.statusCode).toBe(409);
    expect(query).toHaveBeenCalledTimes(3);
  });

  it('Ranked Feed에 Read Cursor를 쓰거나 Standard Feed에 순위표를 요청하면 DB를 건드리지 않는다', async () => {
    const cursor = await server.inject({ method: 'PUT', url: '/api/feeds/hn-best/read-cursor', payload: { entryId: 3 } });
    expect(cursor.statusCode).toBe(409);
    expect((await server.inject('/api/feeds/geeknews/rank-snapshot')).statusCode).toBe(404);
    expect(query).not.toHaveBeenCalled();
  });

  it('대상 Feed에 속하는 Entry만 Read Cursor로 인정하고 DB가 반환한 최신 커서를 돌려준다', async () => {
    const url = '/api/feeds/geeknews/read-cursor';
    returnRows();
    expect((await server.inject({ method: 'PUT', url, payload: { entryId: 4 } })).statusCode).toBe(404);
    returnRows([8]);
    expect((await server.inject({ method: 'PUT', url, payload: { entryId: 3 } })).json()).toEqual({ readCursorEntryId: 8 });
  });

  it('순위표를 찾지 못하면 404, 기록하면 본문 없는 204를 돌려준다', async () => {
    const url = '/api/feeds/hn-best/rank-view';
    returnRows(); // BEGIN
    returnRows(); // 사라진 Snapshot
    returnRows(); // COMMIT
    expect((await server.inject({ method: 'PUT', url, payload: { snapshotId: 5 } })).statusCode).toBe(404);
    returnRows(); // BEGIN
    returnRows([6]); // Feed 잠금 및 Snapshot 확인
    returnRows(); // rank_view 기록
    returnRows(); // COMMIT
    const saved = await server.inject({ method: 'PUT', url, payload: { snapshotId: 6 } });
    expect(saved.statusCode).toBe(204);
    expect(saved.body).toBe('');
    expect(query.mock.calls[4][0].text).toContain('for key share of');
  });
});

describe('Entry 조회와 변경', () => {
  it('저장본만 요청하면 원문 요청이나 읽음 기록 없이 캐시 금지 헤더를 붙인다', async () => {
    returnRows(['본문']);
    const response = await server.inject('/api/entries/42/stored-body');
    expect(response.json()).toEqual({ markdown: '본문' });
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(query).toHaveBeenCalledTimes(1);
  });

  it.each([
    { method: 'POST', action: 'open' },
    { method: 'PUT', action: 'bookmark' },
    { method: 'DELETE', action: 'bookmark' },
  ] as const)('$method $action 요청의 변경 행 수에 따라 204와 404를 구분한다', async ({ method, action }) => {
    const url = `/api/entries/42/${action}`;
    returnRows([42]);
    expect((await server.inject({ method, url })).statusCode).toBe(204);
    returnRows();
    const missing = await server.inject({ method, url });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ message: 'Entry가 없습니다' });
  });

  const url = '/api/entries/42/translation';
  it('저장한 번역을 우선하고 원문 요약이 없으면 제목만 번역한다', async () => {
    returnRows(['Title', null, '기존 제목', null]);
    const saved = await server.inject({ method: 'POST', url });
    expect(saved.json()).toEqual({ translatedTitle: '기존 제목', translatedSummary: null });
    expect(translateTexts).not.toHaveBeenCalled();

    returnRows(['Title', null, null, null]);
    returnRows(); // BEGIN
    returnRows([42]); // 번역이 끝난 시점에도 Entry가 남아 있다.
    returnRows(); // entry_translation 기록
    returnRows(); // COMMIT
    translateTexts.mockResolvedValueOnce(['제목']);
    const translated = await server.inject({ method: 'POST', url });
    expect(translateTexts).toHaveBeenCalledWith(['Title']);
    expect(translated.json()).toEqual({ translatedTitle: '제목', translatedSummary: null });
    expect(query).toHaveBeenCalledTimes(6);
    expect(query.mock.calls[3][0].text).toContain('for key share');
  });

  it('하위 라우트의 번역 오류는 전역 처리기가 502로 응답하고 실패한 번역을 저장하지 않는다', async () => {
    returnRows(['Title', 'Summary', null, null]);
    translateTexts.mockRejectedValueOnce(new TranslationFailure('translation-failed', '번역 실패'));
    const response = await server.inject({ method: 'POST', url });
    expect(response.statusCode).toBe(502);
    expect(response.json()).toEqual({ message: '번역 실패', reason: 'translation-failed' });
    expect(query).toHaveBeenCalledTimes(1);
  });
});

describe('관리자 수집 요청', () => {
  const url = '/api/admin/feeds/geeknews/fetch';

  it('외부 또는 해석할 수 없는 Origin의 쓰기 요청을 조회 전에 거절한다', async () => {
    for (const origin of ['https://other.example', 'invalid']) {
      const response = await server.inject({ method: 'POST', url, headers: { origin } });
      expect(response.statusCode).toBe(403);
    }
    expect(query).not.toHaveBeenCalled();
  });

  it('이미 대기 중인 수집과 새 수집 요청을 구분한다', async () => {
    let pending: string | null = '2026-12-18T00:00:00.000Z';
    const writes: string[] = [];
    query.mockImplementation(async ({ text }: { text: string }) => {
      if (text.startsWith('select') && text.includes('from "feed"')) return { rows: [[pending]] };
      if (text.startsWith('update')) writes.push(text);
      return { rows: [] };
    });
    expect((await server.inject({ method: 'POST', url })).statusCode).toBe(409);
    expect(writes).toHaveLength(0);

    pending = null;
    const accepted = await server.inject({ method: 'POST', url });
    expect(accepted.statusCode).toBe(202);
    expect(accepted.json()).toEqual({ message: '수집을 요청했습니다.' });
    expect(writes).toHaveLength(1);
    expect(writes[0]).toContain('manual_requested_at');
  });
});
