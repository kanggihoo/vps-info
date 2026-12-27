// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EntryView } from '@trendboda/api-types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/api-client';
import { EntryRow } from './entry-row.tsx';
import { EntryChangesProvider } from './entry-changes.tsx';
import { getFeedPresentation } from '@/feed/feed-presentation';

const entry: EntryView = {
  id: 7,
  feedId: 'hn-best',
  url: 'https://example.com/7',
  title: '줄 제목',
  publishedAt: null,
  author: null,
  summary: null,
  extra: null,
  firstSeenAt: '2026-11-18T00:00:00.000Z',
  openedAt: null,
  contentStatus: null,
  bookmarkedAt: null,
  translatedTitle: null,
  translatedSummary: null,
};

function renderRow(props: Partial<Parameters<typeof EntryRow>[0]> = {}) {
  return render(
    <EntryChangesProvider>
      <EntryRow entry={entry} presentation={getFeedPresentation(entry.feedId)} href="#/feeds/hn-best/entries/7" selected={false} {...props} />
    </EntryChangesProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('모집 Entry 날짜', () => {
  it.each(['aifactory-contests', 'allforyoung-contests'])('%s는 등록일이 없어 접수 기간을 표시한다', feedId => {
    const extra = { startDate: '2026-12-11', deadline: '2027-01-07', eventEndDate: '2027-02-22' };
    renderRow({ entry: { ...entry, feedId, extra }, presentation: getFeedPresentation(feedId) });
    expect(screen.getByText('접수 2026.12.11 ~ 2027.01.07')).toBeTruthy();
  });

  it.each([
    [{ startDate: '2026-05-04', deadline: '2026-06-01' }, '2026.05.04 ~ 2026.06.01'],
    [{ startDate: '2026-05-04' }, '2026.05.04 시작'],
    [{ startDate: '2026-02-30', deadline: '2026-06-01' }, '2026.06.01 종료'],
    [null, '대회 기간 미정'],
  ] as const)('DACON은 첫 수집일 대신 대회 일정 %j을 표시한다', (extra, expected) => {
    const feedId = 'dacon-competitions';
    renderRow({ entry: { ...entry, feedId, extra }, presentation: getFeedPresentation(feedId) });
    expect(screen.getByText(expected)).toBeTruthy();
    expect(screen.queryByText('2026년 11월 18일')).toBeNull();
  });

  it('다른 공모전은 시작일이 있어도 기존 날짜 표시를 유지한다', () => {
    const feedId = 'wevity-contests';
    const extra = { startDate: '2026-05-04', deadline: '2026-06-01' };
    renderRow({ entry: { ...entry, feedId, extra }, presentation: getFeedPresentation(feedId) });
    expect(screen.getByText('2026년 11월 18일')).toBeTruthy();
  });
});

describe('EntryRow Bookmark', () => {
  it('Bookmark를 누르면 저장하고 눌린 상태로 바꾼다', async () => {
    const setBookmarked = vi.spyOn(apiClient, 'setBookmarked').mockResolvedValue(undefined);
    renderRow();

    await userEvent.click(screen.getByRole('button', { name: 'Bookmark' }));

    const pressedButton = await screen.findByRole('button', { name: 'Bookmark 해제' });
    expect(pressedButton.getAttribute('aria-pressed')).toBe('true');
    expect(setBookmarked).toHaveBeenCalledWith(entry.id, true);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('저장에 실패하면 안내를 보이고 Bookmark 상태는 그대로 둔다', async () => {
    vi.spyOn(apiClient, 'setBookmarked').mockRejectedValue(new Error('network down'));
    renderRow();

    await userEvent.click(screen.getByRole('button', { name: 'Bookmark' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Bookmark를 변경하지 못했습니다. 다시 시도하세요.');
    expect(screen.getByRole('button', { name: 'Bookmark' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('실패 안내가 떠 있을 때 다시 누르면 안내를 지우고, 성공하면 Bookmark가 된다', async () => {
    vi.spyOn(apiClient, 'setBookmarked').mockRejectedValueOnce(new Error('network down')).mockResolvedValueOnce(undefined);
    renderRow();

    await userEvent.click(screen.getByRole('button', { name: 'Bookmark' }));
    await screen.findByRole('alert');

    await userEvent.click(screen.getByRole('button', { name: 'Bookmark' }));

    await screen.findByRole('button', { name: 'Bookmark 해제' });
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(apiClient.setBookmarked).toHaveBeenCalledTimes(2);
  });

  it('다시 눌렀을 때도 실패하면 안내를 계속 보여 준다', async () => {
    vi.spyOn(apiClient, 'setBookmarked').mockRejectedValue(new Error('still down'));
    renderRow();

    await userEvent.click(screen.getByRole('button', { name: 'Bookmark' }));
    await screen.findByRole('alert');
    await userEvent.click(screen.getByRole('button', { name: 'Bookmark' }));

    await waitFor(() => expect(apiClient.setBookmarked).toHaveBeenCalledTimes(2));
    expect((await screen.findByRole('alert')).textContent).toContain('Bookmark를 변경하지 못했습니다');
  });

  it('Bookmark한 줄을 누르면 해제를 요청한다', async () => {
    const setBookmarked = vi.spyOn(apiClient, 'setBookmarked').mockResolvedValue(undefined);
    renderRow({ entry: { ...entry, bookmarkedAt: '2026-11-18T01:00:00.000Z' } });

    await userEvent.click(screen.getByRole('button', { name: 'Bookmark 해제' }));

    await screen.findByRole('button', { name: 'Bookmark' });
    expect(setBookmarked).toHaveBeenCalledWith(entry.id, false);
  });
});

describe('EntryRow 선택', () => {
  it('제목 링크를 누르면 그 Entry로 알린다', async () => {
    const onSelect = vi.fn();
    renderRow({ onSelect });

    await userEvent.click(screen.getByRole('link', { name: '줄 제목' }));

    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: entry.id }));
  });
});

describe('EntryRow 지나간 Entry', () => {
  it('요약을 펼치면 안 읽은 줄에 점과 요약을, 기본 목록에는 제목과 날짜를 보인다', () => {
    const { unmount } = renderRow({ entry: { ...entry, summary: '요약 문장' }, unread: true, expanded: true });
    expect(screen.getByText('안 읽음')).toBeTruthy();
    expect(screen.getByText('요약 문장')).toBeTruthy();
    unmount();

    renderRow({ entry: { ...entry, summary: '요약 문장' }, passed: true });
    expect(screen.queryByText('안 읽음')).toBeNull();
    expect(screen.queryByText('요약 문장')).toBeNull();
  });

  it('릴리스는 요약이 변경 사항이라 지나간 뒤에도 남긴다', () => {
    renderRow({ entry: { ...entry, summary: '변경 사항' }, presentation: { ...getFeedPresentation('geeknews'), cardKind: 'release' }, passed: true });
    expect(screen.getByText('변경 사항')).toBeTruthy();
  });
});

it('자동 수집 실패 여부와 관계없이 목록 줄은 똑같이 표시한다', () => {
  const normal = renderRow();
  const text = normal.container.textContent;
  normal.unmount();
  const failed = renderRow({ entry: { ...entry, contentStatus: 'failed' } });
  expect(failed.container.textContent).toEqual(text);
  expect(screen.queryByText('원문 가져오기 실패')).toBeNull();
});

it('기존 Codex Reset 목록과 펼친 요약에서 원본의 UI 텍스트를 제거한다', () => {
  const summary = 'Day 28/ Banked 2/2 [1.8K](https://x.com/compose/post?in_reply_to=123)65310K1.5M';
  renderRow({ entry: { ...entry, title: summary, summary, feedId: 'codex-reset', extra: { kind: 'banked', state: 'available' } },
    presentation: getFeedPresentation('codex-reset'), expanded: true });
  expect(screen.getByRole('link', { name: '초기화권 지급 · Banked 2/2' })).toBeTruthy();
  expect(screen.getByText('Day 28/ Banked 2/2')).toBeTruthy();
  expect(screen.queryByText(/compose\/post/)).toBeNull();
});
