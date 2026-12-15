import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { makePreviousWeekMonday, parsePostListPage } from './indiehackers-handler.ts';

const POST_LIST_HTML = `
<div class="feed-item">
  <a class="feed-item__likes"><span class="feed-item__likes-count">68</span></a>
  <div class="feed-item__content">
    <a class="feed-item__title-link" href="/post/i-built-this-cedfbfd82e">I built this for myself</a>
    <div class="feed-item__metadata">
      <a class="user-link__link" href="/Saied71"><span class="user-link__name">Saied71</span></a>
      <a class="feed-item__date" title="Thursday, September 17th 2026 (7:09 am)">10 days ago</a>
      <a class="feed-item__reply-count">115</a>
    </div>
  </div>
</div>`;

describe('parsePostListPage', () => {
  it('글 제목·작성자·게시 시각·좋아요·댓글 수를 뽑는다', () => {
    const url = 'https://www.indiehackers.com/post/i-built-this-cedfbfd82e';
    expect(parsePostListPage(POST_LIST_HTML)).toEqual([
      expect.objectContaining({
        url,
        title: 'I built this for myself',
        author: 'Saied71',
        publishedAt: new Date('2026-09-17T07:09:00Z'),
        extra: { score: 68, commentCount: 115, commentsUrl: url },
      }),
    ]);
  });
});

describe('makePreviousWeekMonday', () => {
  it('지난주 월요일을 만든다', () => {
    expect(makePreviousWeekMonday(new Date('2026-09-28T00:00:00Z'))).toBe('2026-09-21'); // 월요일
    expect(makePreviousWeekMonday(new Date('2026-09-27T23:00:00Z'))).toBe('2026-09-14'); // 일요일
    expect(makePreviousWeekMonday(new Date('2026-01-01T00:00:00Z'))).toBe('2025-12-22');
  });
});

it('현재 story 구조의 실페이지에서 제목·작성자·추천수·댓글 수를 읽는다', () => {
  const html = readFileSync(new URL('./fixtures/indiehackers-week.html', import.meta.url), 'utf8');
  const drafts = parsePostListPage(html);
  expect(drafts).toHaveLength(1);
  expect(drafts[0]).toMatchObject({
    title: 'We just launched Cardboard for Mac (and you can edit videos on it for free)',
    author: 'sxm',
    extra: { score: 337, commentCount: 331 },
  });
  expect(drafts[0]?.url).toContain('https://www.indiehackers.com/post/');
  expect(drafts[0]?.publishedAt).toBeUndefined();
});

it('2026-12 sfp-post 구조의 실페이지에서 제목·작성자·게시 시각·추천수·댓글 수를 읽는다', () => {
  const html = readFileSync(new URL('./fixtures/indiehackers-week-sfp.html', import.meta.url), 'utf8');
  const url = 'https://www.indiehackers.com/post/launch-day-is-a-spike-whats-your-plan-for-day-30-sQJQGdj9RUk7wrQSqW62';
  expect(parsePostListPage(html)).toEqual([
    expect.objectContaining({
      url,
      title: "Launch day is a spike. What's your plan for day 30?",
      author: 'joyal',
      publishedAt: new Date('2026-12-08T05:37:46.991Z'),
      extra: { score: 38, commentCount: 426, commentsUrl: url },
    }),
  ]);
});

it('주간 글 목록 옆의 제품 홍보 story는 수집하지 않는다', () => {
  expect(parsePostListPage('<div class="story"><a class="story__text-link" href="/product/example?post=1"><h3>Product</h3></a></div>')).toEqual([]);
});
