/** 2026-12-14에 받은 목록 HTML의 구조로 제목·게시일·요약 추출과 요청 주소를 검사한다. */
import { expect, it } from 'vitest';
import type { HttpClient } from '../http-client.ts';
import { claudeChangelogHandler, parseChangelogPage } from './claude-changelog-handler.ts';

const CHANGELOG_HTML = `<section><div><span>2026년 12월 8일</span></div><div>
  <article data-post=""><div><span>2026년 12월 8일</span>
    <h2><a href="/ko/changelog/lock-effort-level">이제 관리자가 Claude Code에서 노력 수준을 잠글 수 있습니다</a></h2>
    <div><p>이제 관리자는 관리형 설정을 통해 노력 수준을 잠글 수 있습니다.</p></div>
    <div><a href="/ko/changelog?product=claude-code">Claude Code</a></div></div></article>
  <article data-post=""><h2><a href="/ko/changelog/undated">날짜 없는 글</a></h2></article>
  <article data-post=""><span>2026년 12월 7일</span><h2>링크 없는 글</h2></article>
</div></section>`;

it('제품 필터를 건 한국어 목록을 받아 EntryDraft로 바꾼다', async () => {
  const requestedUrls: string[] = [];
  const httpClient = (async (url: string) => {
    requestedUrls.push(url);
    return CHANGELOG_HTML;
  }) as unknown as HttpClient;

  const drafts = await claudeChangelogHandler.fetchEntries({}, { httpClient });

  expect(requestedUrls).toEqual(['https://claude.com/ko/changelog?product=claude-code&product=claude-developer-platform']);
  expect(drafts[0]).toEqual({
    url: 'https://claude.com/ko/changelog/lock-effort-level',
    title: '이제 관리자가 Claude Code에서 노력 수준을 잠글 수 있습니다',
    publishedAt: new Date('2026-12-08T00:00:00Z'),
    summary: '이제 관리자는 관리형 설정을 통해 노력 수준을 잠글 수 있습니다.',
    raw: { path: '/ko/changelog/lock-effort-level', dateText: '2026년 12월 8일' },
  });
});

it('링크 없는 글은 버리고 날짜 없는 글은 게시일을 비운다', () => {
  const drafts = parseChangelogPage(CHANGELOG_HTML);
  expect(drafts.map((draft) => draft.title)).toEqual(['이제 관리자가 Claude Code에서 노력 수준을 잠글 수 있습니다', '날짜 없는 글']);
  expect(drafts[1]?.publishedAt).toBeUndefined();
});
