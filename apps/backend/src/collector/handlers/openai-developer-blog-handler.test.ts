/** 홈과 목록의 날짜를 결합하고 하한 이전 글을 저장 대상에서 빼는지 확인한다. */
import { expect, it } from 'vitest';
import { findFeedDefinition } from '../../feed-definitions.ts';
import { planFetchResult } from '../../shared/fetch-result-plan.ts';
import type { HttpClient } from '../http-client.ts';
import { openaiDeveloperBlogHandler, parseOpenaiDeveloperBlogPage } from './openai-developer-blog-handler.ts';

const home = '<main><a href="/ko-KR/blog/new"><span>2027년 1월 2일</span><span>Codex</span></a></main>';
const card = (slug: string, date: string, title = '개발 일지') =>
  `<a href="/ko-KR/blog/${slug}"><div class="text-secondary">${date}</div>
  <div><div class="line-clamp-2">${title}</div></div><p>짧은   요약</p><div class="text-secondary">Codex</div></a>`;

it('연도가 바뀌어도 2026년 12월 1일부터 등록하고 개별 글은 요청하지 않는다', async () => {
  const html = `<main>${card('new', 'Jan 2')}${card('first', 'Dec 1')}${card('later', 'Dec 4')}
    ${card('before', 'Nov 30')}${card('january', 'Jan 11')}${card('previous-year', 'Dec 30')}</main>`;
  const requests: string[] = [];
  const httpClient = (async (url: string) => {
    requests.push(url);
    return url.endsWith('/blog') ? html : home;
  }) as unknown as HttpClient;
  const drafts = await openaiDeveloperBlogHandler.fetchEntries({}, { httpClient });
  expect(requests).toEqual(['https://developers.openai.com/ko-KR/blog', 'https://developers.openai.com/ko-KR']);
  expect(drafts.at(-1)?.publishedAt).toEqual(new Date('2025-12-30'));
  const definition = findFeedDefinition('openai-developer-blog')!;
  const { entries } = planFetchResult(drafts, { rankLimit: undefined, allowEmpty: undefined, publishedSince: definition.publishedSince });
  expect(entries.map((entry) => entry.dedupKey)).toEqual(['ext:first', 'ext:later', 'ext:new']);
  expect(entries[0]).toMatchObject({
    title: '개발 일지', summary: '짧은 요약', url: 'https://developers.openai.com/ko-KR/blog/first',
    publishedAt: new Date('2026-12-01T00:00:00Z'),
  });
});

it('주제·빈 제목·탐색 메뉴를 제외하고 요약이 없는 글은 남긴다', () => {
  const html = `${card('menu', 'Feb 3')}<main>${card('topic/api', '')}${card('new', 'Jan 2').replace('짧은   요약', '')}
    ${card('untitled', 'Jan 1', '')}</main>`;
  const drafts = parseOpenaiDeveloperBlogPage(html, home);
  expect(drafts.map(({ externalId, summary }) => [externalId, summary])).toEqual([['new', undefined]]);
});

it('홈과 목록이 불일치하거나 날짜를 읽지 못하면 연도를 추정해서 저장하지 않는다', () => {
  const html = `<main>${card('new', 'Jan 2')}</main>`;
  expect(() => parseOpenaiDeveloperBlogPage(html, '')).toThrow('최신 게시일');
  expect(() => parseOpenaiDeveloperBlogPage(html, home.replace('2일', '1일'))).toThrow('최신 게시일');
  for (const invalid of ['Feb 30', 'unknown']) {
    expect(() => parseOpenaiDeveloperBlogPage(`<main>${card('new', 'Jan 2')}${card('old', invalid)}</main>`, home))
      .toThrow('게시일을 확인할 수 없습니다');
  }
});
