/** 로컬 전송 전과 Ingest의 공통 검증 규칙을 확인한다. */
import { expect, it } from 'vitest';
import { contentError, matchesExcerpt, visibleText } from './content-policy.ts';

it('발췌문 비교에는 보이는 링크 텍스트와 코드만 쓴다', () => {
  expect(visibleText('제목 [링크](https://example.org) `코드`')).toBe('제목 링크 코드');
  expect(matchesExcerpt('FooBar는 개발자를 위한 도구입니다', '[FooBar](https://example.org)는 개발자를 위한 도구입니다')).toBe(true);
  expect(matchesExcerpt(null, '본문')).toBe(false);
});

it('본문과 메타데이터가 유효할 때만 전송한다', () => {
  const valid = { entryId: 1, feedId: 'geeknews', url: 'https://example.org', title: null, byline: null, siteName: null, markdown: '정상' };
  expect(contentError(valid)).toBeUndefined();
  for (const patch of [{ markdown: '' }, { markdown: 'example.org\n\nVerify you are human' }, { title: 'Just a moment...' },
    { markdown: '본문\0' }, { byline: 'x'.repeat(2001) }, { siteName: ' ' }]) {
    expect(contentError({ ...valid, ...patch })).toBeTruthy();
  }
});
