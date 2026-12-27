/** 과거 공지의 X 화면 조각과 사용자에게 필요한 메타데이터를 구별한다. */
import { expect, it } from 'vitest';
import { makeEntry } from '@/test-fixtures';
import { entryText } from './entry-text.ts';

const reset = makeEntry(3, {
  feedId: 'codex-reset', url: 'https://x.com/thsottiaux/status/2117035794678546764',
  title: 'Codex 초기화권 지급 공지 · Day 28/ Banked 2/2 [1.8K](https://x.com/compose/post?in_reply_to=211703',
  summary: 'Day 28/ Banked 2/2 [1.8K](https://x.com/compose/post?in_reply_to=2117035794678546764)65310K1.5M ## Log in or sign up for X',
  extra: { kind: 'banked', state: 'available', timingText: 'Day 28' },
});

it('반응 수와 로그인 문구가 섞인 예전 제목을 쓰지 않고 차수와 원문을 유지한다', () => {
  expect(entryText(reset)).toMatchObject({
    title: '초기화권 지급 · Banked 2/2', summary: 'Day 28/ Banked 2/2', source: { url: reset.url, links: [] },
  });
  expect(entryText({ ...reset, summary: 'Banked 1/2' }).title).toBe('초기화권 지급 · Banked 1/2');
  expect(reset.title).toContain('in_reply_to');
});

it.each([
  ['28 Dec 2026, 00:00 UTC', '초기화 예고 · 12월 28일 오전 9시까지'],
  ['3 Dec 2026, 08:05 UTC', '초기화 예고 · 12월 3일 오후 5시 5분까지'],
  ['31 Dec 2026, 16:00 UTC', '초기화 예고 · 1월 1일 오전 1시까지'],
  ['tomorrow', '초기화 예고'],
  ['31 Feb 2026, 00:00 UTC', '초기화 예고'],
])('명확한 시각만 한국 시각으로 표시한다 (%s)', (timingText, title) => {
  expect(entryText({ ...reset, extra: { state: 'announced', timingText }, summary: 'Soon' }).title).toBe(title);
});

it('본문의 미디어 도구, 숫자 링크, 잘린 꼬리를 제거하고 실제 첨부는 중복 없이 남긴다', () => {
  const summary = 'Day 26/ Update![](https://pbs.twimg.com/media/xyz) [View media](https://x.com/thsottiaux/status/3/photo/1) ' +
    '[Help center | 미리보기 설명](https://t.co/article) [2.1K2.1K](https://x.com/thsottiaux/status/3)47147116K';
  expect(entryText({ ...reset, extra: { state: 'signal' }, summary })).toMatchObject({
    title: '한도 관련 소식 · Day 26', summary: 'Day 26/ Update',
    source: { links: [{ label: 'Help center', href: 'https://t.co/article' }] },
  });
  const links = 'Docs https://example.org/info https://example.org/info https://name:pass@example.org/ https://%';
  expect(entryText({ ...reset, summary: links }).source?.links).toEqual([{ href: 'https://example.org/info', label: 'example.org' }]);
  expect(entryText({ ...reset, summary: 'More to come Show more ## Log in or sign up for X' }).summary).toBe('More to come…');
  expect(entryText({ ...reset, summary: 'A'.repeat(500) }).summary?.endsWith('…')).toBe(true);
});

it('번역 상태를 바꿔도 Codex 제목과 원문 링크는 유지하며 다른 Feed의 글은 건드리지 않는다', () => {
  const translated = { ...reset, translatedTitle: '이전 번역', translatedSummary: '초기화권 [1.8K](https://x.com/compose/post?in_reply_to=3)' };
  expect(entryText(translated)).toMatchObject({ title: '초기화권 지급 · Banked 2/2', summary: '초기화권' });
  expect(entryText(translated, false).summary).toBe('Day 28/ Banked 2/2');
  expect(entryText({ ...translated, feedId: 'geeknews' })).toEqual({
    title: translated.translatedTitle, originalTitle: reset.title, summary: translated.translatedSummary, source: undefined,
  });
});

it('진행, 완료, 미확정 소식을 구별한다', () => {
  const news = { ...reset, summary: null };
  expect(entryText({ ...news, extra: { state: 'rollout' } }).title).toBe('초기화 진행 중');
  expect(entryText({ ...news, extra: { state: 'completed' } }).title).toBe('초기화 완료');
  expect(entryText({ ...news, extra: { kind: 'banked', state: 'compensation' } }).title).toBe('초기화권 소식');
  expect(entryText({ ...news, extra: null }).title).toBe('한도 관련 소식');
});
