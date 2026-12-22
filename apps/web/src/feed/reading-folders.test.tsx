// @vitest-environment jsdom
/** 읽을거리 구역은 Feed 순서를 보존하며, 접힌 Feed로 이동해도 현재 위치가 드러난다. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { makeFeed } from '@/test-fixtures.ts';
import type { SidebarRow } from './feed-group.ts';
import { ReadingFolders } from './reading-folders.tsx';

const row = (id: string, unreadCount = 0): SidebarRow => ({ kind: 'feed', feed: makeFeed({ id, unreadCount }) });
const rows = [row('toss-tech', 2), row('geeknews'), row('stripe-blog'), row('naver-d2', 5), row('new-source'), row('google-ai-blog')];
const renderLinks = (items: SidebarRow[]) => items.map((item) => item.kind === 'feed' && <a href={'#' + item.feed.id} key={item.feed.id}>{item.feed.id}</a>);
const tree = (selectedFeedId?: string) => <ReadingFolders rows={rows} selectedFeedId={selectedFeedId}>{renderLinks}</ReadingFolders>;
const domestic = () => screen.getByRole('button', { name: /국내 기술 블로그/ });
const links = () => screen.getAllByRole('link').map((link) => link.textContent);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

it('새 출처는 소식에 두고 접힌 구역에만 안 읽음 합계를 표시한다', () => {
  render(tree('geeknews'));
  expect(links()).toEqual(['geeknews', 'new-source']);
  expect(domestic().getAttribute('aria-expanded')).toBe('false');
  expect(domestic().textContent).toContain('7개 안 읽음');
  fireEvent.click(domestic());
  expect(domestic().textContent).not.toContain('안 읽음');
  expect(links()).toEqual(['geeknews', 'new-source', 'toss-tech', 'naver-d2']);
});

it('펼친 구역을 기억하고 다른 Feed로 이동하면 접혀 있던 구역을 연다', () => {
  const first = render(tree());
  fireEvent.click(domestic());
  first.unmount();
  const next = render(tree());
  expect(domestic().getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(domestic());
  next.rerender(tree('naver-d2'));
  expect(links()).toContain('naver-d2');
  fireEvent.click(domestic());
  expect(links()).not.toContain('naver-d2');
  next.rerender(tree('toss-tech'));
  expect(links()).toContain('toss-tech');
});

it('저장소가 차단돼도 선택한 구역을 보여 주고 나머지 구역도 열 수 있다', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
  render(tree('stripe-blog'));
  expect(links()).toContain('stripe-blog');
  fireEvent.click(domestic());
  expect(links()).toContain('naver-d2');
});

it('빈 구역은 표시하지 않는다', () => {
  render(<ReadingFolders rows={[row('geeknews')]}>{renderLinks}</ReadingFolders>);
  expect(screen.getAllByRole('button')).toHaveLength(1);
});

it('기술 블로그를 선택한 뒤 다른 탭에서 돌아와도 기본으로 열린 소식 구역을 유지한다', () => {
  const first = render(tree('geeknews'));
  fireEvent.click(domestic());
  first.rerender(tree('toss-tech'));
  expect(links()).toContain('geeknews');
  first.unmount();
  render(tree('toss-tech'));
  expect(links()).toContain('geeknews');
  expect(links()).toContain('toss-tech');
});
