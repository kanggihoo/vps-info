/** 요즘것들 분야·광고 구분과 상세 API의 접수 기간을 검증한다. */
import { expect, it, vi } from 'vitest';
import type { HttpClient } from '../http-client.ts';
import { allforyoungHandler } from './allforyoung-handler.ts';

const post = {
  id: 91692, title: 'GenRank.com 개발·영상 공모전 2027', organization: '주식회사 어크로스',
  category: '공모전', tags: [{ id: 28, name: 'IT/AI/데이터' }], dday: 'D-20', is_expired: false,
};

function page(data: unknown[], hasNext = false) {
  return { success: true, data, meta: { pagination: { has_next: hasNext } } };
}

function fetchPosts(client: unknown) {
  return allforyoungHandler.fetchEntries({}, { httpClient: client as HttpClient });
}

vi.mock('node:timers/promises', () => ({ setTimeout: async () => undefined }));

it('IT/AI/데이터의 일반 공고만 상세 조회하고 D-N 대신 원본 날짜를 쓴다', async () => {
  const client = vi.fn()
    .mockResolvedValueOnce(page([
      { type: 'ad', data: post }, { type: 'post', data: { ...post, tags: [] } },
      { type: 'post', data: { ...post, is_expired: true } }, { type: 'post', data: post },
    ], true))
    .mockResolvedValueOnce({ success: true, data: { id: 91692, start_date: '2026-12-21', end_at: '2027-01-11', is_permanent: false } })
    .mockResolvedValueOnce(page([]));
  const result = await fetchPosts(client);
  const query = { category: '공모전', tags: 28, order: 'latest', page: 1, per_page: 24 };
  expect(client.mock.calls).toEqual([
    ['https://api.allforyoung.com/api/v2/feed/', { query }],
    ['https://api.allforyoung.com/api/v2/posts/91692/'],
    ['https://api.allforyoung.com/api/v2/feed/', { query: { ...query, page: 2 } }],
  ]);
  expect(result).toMatchObject([{
    externalId: '91692', title: post.title, author: post.organization, url: 'https://www.allforyoung.com/posts/91692',
    raw: post, extra: { startDate: '2026-12-21', deadline: '2027-01-11', tags: ['IT/AI/데이터'] },
  }]);
});

it('빈 목록과 잘못된 응답을 구분한다', async () => {
  await expect(fetchPosts(vi.fn().mockResolvedValue(page([])))).resolves.toEqual([]);
  await expect(fetchPosts(vi.fn().mockResolvedValue({ success: false }))).rejects.toThrow('목록');
  const client = vi.fn().mockResolvedValueOnce(page([{ type: 'post', data: post }])).mockResolvedValueOnce({ success: false });
  await expect(fetchPosts(client)).rejects.toThrow('접수 일정');
});
