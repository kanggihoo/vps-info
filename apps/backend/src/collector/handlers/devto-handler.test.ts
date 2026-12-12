import { expect, it, vi } from 'vitest';
import type { HttpClient } from '../http-client.ts';
import { devtoHandler } from './devto-handler.ts';

it('최근 N일의 글을 rankLimit개 받아, 글 id를 고유 식별자로 하는 EntryDraft로 바꾼다', async () => {
  const article = { id: 42, title: '글', url: 'https://dev.to/a/post', description: '설명', published_at: '2026-12-01T00:00:00Z', public_reactions_count: 30, comments_count: 4, tag_list: ['ai'], user: { name: '작성자' } };
  const httpClient = vi.fn(async () => [article]);

  const drafts = await devtoHandler.fetchEntries({ topDays: 7 }, { httpClient: httpClient as unknown as HttpClient, rankLimit: 12 });

  expect(httpClient).toHaveBeenCalledWith('https://dev.to/api/articles', { query: { top: 7, per_page: 12 } });
  expect(drafts).toEqual([{
    url: 'https://dev.to/a/post',
    title: '글',
    externalId: '42',
    publishedAt: new Date('2026-12-01T00:00:00Z'),
    author: '작성자',
    summary: '설명',
    extra: { commentsUrl: 'https://dev.to/a/post#comments', tags: ['ai'] },
    metrics: { score: 30, commentCount: 4 },
    raw: article,
  }]);
});
