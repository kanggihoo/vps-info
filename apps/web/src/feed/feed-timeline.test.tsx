// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EntryView, FeedSummary } from '@trendboda/api-types';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { apiClient } from '@/api-client';
import { EntryChangesProvider } from '@/entry/entry-changes';
import { FeedTimeline } from './feed-timeline.tsx';

/** 목록 끝의 LoadTrigger가 쓰는 observer. 테스트가 "화면에 들어왔다"를 직접 알린다. */
class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  disconnected = false;
  constructor(readonly callback: (observations: { isIntersecting: boolean }[]) => void) {
    FakeIntersectionObserver.instances.push(this);
  }
  observe() {}
  disconnect() {
    this.disconnected = true;
  }
}

/**
 * 지금 관찰 중인 표식이 화면에 들어오거나 나갔다고 알린다.
 * observer는 LoadTrigger의 effect가 목록을 그린 뒤에 만든다. 느린 환경(VPS, 병렬 suite)에서는 글이 보인 직후에도
 * 아직 없을 수 있으므로, 정확히 하나가 될 때까지 먼저 기다린다.
 */
async function reportVisibility(isIntersecting: boolean) {
  await waitFor(() => expect(FakeIntersectionObserver.instances.filter((observer) => !observer.disconnected)).toHaveLength(1));
  const active = FakeIntersectionObserver.instances.filter((observer) => !observer.disconnected);
  expect(active).toHaveLength(1);
  act(() => active[0].callback([{ isIntersecting }]));
}

const feed: FeedSummary = {
  id: 'hn-new',
  title: 'Hacker News New',
  kind: 'standard',
  group: null,
  unreadCount: 0,
  rankSnapshotNewCount: 0,
  readCursorEntryId: null,
  latestEntryId: null,
  consecutiveFailures: 0,
  nextRunAt: '2026-11-18T03:00:00.000Z',
};

function makeEntry(id: number): EntryView {
  return {
    id,
    feedId: feed.id,
    url: `https://example.com/${id}`,
    title: `글 ${id}`,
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
}

function makeEntries(firstId: number, count: number): EntryView[] {
  return Array.from({ length: count }, (_, index) => makeEntry(firstId + index));
}

/** 화면에 놓인 순서대로 Entry id와, 구분선·안 읽음 점이 붙은 Entry id. */
function readList() {
  const rows = [...document.querySelectorAll<HTMLElement>('[data-entry-id]')];
  const idsWhere = (matches: (row: HTMLElement) => boolean) => rows.filter(matches).map((row) => Number(row.dataset.entryId));
  return {
    entryIds: idsWhere(() => true),
    dividerIds: idsWhere((row) => row.querySelector('[data-unread-divider]') !== null),
    unreadIds: idsWhere((row) => within(row).queryByText('안 읽음') !== null),
  };
}

function renderTimeline(props: Partial<FeedSummary> = {}, onReadCursorSaved = vi.fn()) {
  return render(
    <TooltipProvider>
      <EntryChangesProvider>
        <FeedTimeline
          feed={{ ...feed, ...props }}
          onReadCursorSaved={onReadCursorSaved}
          selectedEntryId={undefined}
          makeEntryHref={(entryId) => `#${entryId}`}
          onSelectEntry={() => {}}
        />
      </EntryChangesProvider>
    </TooltipProvider>,
  );
}

beforeAll(() => {
  // jsdom에는 레이아웃이 없어서 scrollIntoView가 구현돼 있지 않다.
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  FakeIntersectionObserver.instances = [];
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('FeedTimeline 처음 불러오기', () => {
  it('Read Cursor가 없으면 처음부터 안 읽음을 받아 "여기부터 새 글" 구분선을 첫 Entry 위에 둔다', async () => {
    const listEntriesAfter = vi.spyOn(apiClient, 'listEntriesAfter').mockResolvedValue(makeEntries(1, 2));
    const listEntriesBefore = vi.spyOn(apiClient, 'listEntriesBefore');
    renderTimeline();

    await screen.findByText('글 1');
    expect(screen.getByText('여기부터 새 글')).toBeTruthy();
    expect(readList()).toEqual({ entryIds: [1, 2], dividerIds: [1], unreadIds: [1, 2] });
    expect(listEntriesAfter).toHaveBeenCalledExactlyOnceWith(feed.id, 0, 50);
    expect(listEntriesBefore).not.toHaveBeenCalled();
  });

  it('요청이 실패하면 오류와 다시 시도 버튼을 보이고, 다시 시도해서 성공하면 오류를 지우고 Entry를 보여 준다', async () => {
    let finishRetry: (entries: EntryView[]) => void = () => {};
    const retryRequest = new Promise<EntryView[]>((resolve) => { finishRetry = resolve; });
    const listEntriesAfter = vi
      .spyOn(apiClient, 'listEntriesAfter')
      .mockRejectedValueOnce(new Error('network down'))
      .mockReturnValueOnce(retryRequest);
    renderTimeline();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Entry를 불러오지 못했습니다.');

    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));

    // 재시도 요청이 끝나기 전에 이미 오류는 사라지고 불러오는 중 표시가 보인다.
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('불러오는 중')).toBeTruthy();

    await act(async () => finishRetry(makeEntries(1, 2)));

    await screen.findByText('글 1');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(listEntriesAfter).toHaveBeenCalledTimes(2);
  });

  it('다시 시도도 실패하면 오류를 계속 보여 준다', async () => {
    const listEntriesAfter = vi.spyOn(apiClient, 'listEntriesAfter').mockRejectedValue(new Error('still down'));
    renderTimeline();

    await screen.findByRole('alert');
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));

    await waitFor(() => expect(listEntriesAfter).toHaveBeenCalledTimes(2));
    expect((await screen.findByRole('alert')).textContent).toContain('Entry를 불러오지 못했습니다.');
  });
});

describe('FeedTimeline 위아래로 더 불러오기', () => {
  it('화면 위쪽 표식이 보이면 더 오래된 Entry를 불러와 목록 위에 붙인다', async () => {
    // 커서 위 맥락이 10개(= 더 있을 수 있음)라서 위쪽 표식이 생긴다.
    vi.spyOn(apiClient, 'listEntriesBefore')
      .mockResolvedValueOnce(makeEntries(11, 10))
      .mockResolvedValueOnce(makeEntries(1, 10));
    vi.spyOn(apiClient, 'listEntriesAfter').mockResolvedValue(makeEntries(21, 2));
    renderTimeline({ readCursorEntryId: 20 });
    await screen.findByText('글 21');

    await reportVisibility(true);

    await screen.findByText('글 1');
    expect(apiClient.listEntriesBefore).toHaveBeenLastCalledWith(feed.id, 11, 50);
    expect(readList()).toEqual({ entryIds: makeEntries(1, 22).map((entry) => entry.id), dividerIds: [21], unreadIds: [21, 22] });
  });

  it('표식이 화면 밖으로 나갔다는 알림에는 불러오지 않는다', async () => {
    const listEntriesBefore = vi.spyOn(apiClient, 'listEntriesBefore').mockResolvedValue(makeEntries(11, 10));
    vi.spyOn(apiClient, 'listEntriesAfter').mockResolvedValue(makeEntries(21, 2));
    renderTimeline({ readCursorEntryId: 20 });
    await screen.findByText('글 21');
    expect(listEntriesBefore).toHaveBeenCalledTimes(1);

    await reportVisibility(false);

    expect(listEntriesBefore).toHaveBeenCalledTimes(1);
  });

  it('더 오래된 Entry를 불러오지 못하면 오류를 보이고, 다시 시도하면 처음부터 다시 불러온다', async () => {
    const listEntriesBefore = vi
      .spyOn(apiClient, 'listEntriesBefore')
      .mockResolvedValueOnce(makeEntries(11, 10))
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(makeEntries(11, 10));
    vi.spyOn(apiClient, 'listEntriesAfter').mockResolvedValue(makeEntries(21, 2));
    renderTimeline({ readCursorEntryId: 20 });
    await screen.findByText('글 21');

    await reportVisibility(true);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Entry를 불러오지 못했습니다.');
    expect(console.error).toHaveBeenCalledWith(expect.objectContaining({ message: 'network down' }));

    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));

    await screen.findByText('글 21');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(listEntriesBefore).toHaveBeenCalledTimes(3);
  });

  it('화면 아래쪽 표식이 보이면 더 새로운 Entry를 불러와 목록 아래에 붙인다', async () => {
    // 첫 페이지가 가득 찼으므로(50개) 아래쪽 표식이 생긴다.
    vi.spyOn(apiClient, 'listEntriesAfter')
      .mockResolvedValueOnce(makeEntries(1, 50))
      .mockResolvedValueOnce(makeEntries(51, 2));
    renderTimeline();
    await screen.findByText('글 50');

    await reportVisibility(true);

    await screen.findByText('글 52');
    expect(apiClient.listEntriesAfter).toHaveBeenLastCalledWith(feed.id, 50, 50);
    expect(readList().entryIds).toEqual(makeEntries(1, 52).map((entry) => entry.id));
    expect(screen.getByText(/마지막 Entry입니다/)).toBeTruthy();
  });

  it('더 새로운 Entry를 불러오지 못하면 오류를 보이고, 다시 시도하면 처음부터 다시 불러온다', async () => {
    const listEntriesAfter = vi
      .spyOn(apiClient, 'listEntriesAfter')
      .mockResolvedValueOnce(makeEntries(1, 50))
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(makeEntries(1, 3));
    renderTimeline();
    await screen.findByText('글 50');

    await reportVisibility(true);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Entry를 불러오지 못했습니다.');

    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));

    await screen.findByText('글 3');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(listEntriesAfter).toHaveBeenCalledTimes(3);
  });
});

describe('FeedTimeline 모두 읽음 버튼', () => {
  const unreadFeed = { unreadCount: 3, latestEntryId: 9, readCursorEntryId: null };

  it('누르면 Read Cursor를 마지막 Entry로 옮기고 가장 최근 Entry들로 목록을 바꾼다', async () => {
    vi.spyOn(apiClient, 'listEntriesAfter').mockResolvedValue(makeEntries(1, 2));
    const listEntriesBefore = vi.spyOn(apiClient, 'listEntriesBefore').mockResolvedValue(makeEntries(7, 3));
    const moveReadCursor = vi.spyOn(apiClient, 'moveReadCursor').mockResolvedValue({ readCursorEntryId: 9 });
    const onReadCursorSaved = vi.fn();
    renderTimeline(unreadFeed, onReadCursorSaved);
    await screen.findByText('글 1');

    await userEvent.click(screen.getByRole('button', { name: '모두 읽음' }));

    await screen.findByText('글 9');
    expect(moveReadCursor).toHaveBeenCalledExactlyOnceWith(feed.id, 9);
    expect(listEntriesBefore).toHaveBeenCalledExactlyOnceWith(feed.id, 10, 50);
    expect(screen.queryByText('글 1')).toBeNull();
    expect(screen.queryByText('여기부터 새 글')).toBeNull();
    await waitFor(() => expect(onReadCursorSaved).toHaveBeenCalledTimes(1));
  });

  it('최근 Entry를 불러오지 못하면 오류를 보이고, 다시 시도하면 목록을 처음부터 다시 불러온다', async () => {
    const listEntriesAfter = vi.spyOn(apiClient, 'listEntriesAfter').mockResolvedValue(makeEntries(1, 2));
    vi.spyOn(apiClient, 'listEntriesBefore').mockRejectedValue(new Error('network down'));
    vi.spyOn(apiClient, 'moveReadCursor').mockResolvedValue({ readCursorEntryId: 9 });
    renderTimeline(unreadFeed);
    await screen.findByText('글 1');

    await userEvent.click(screen.getByRole('button', { name: '모두 읽음' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Entry를 불러오지 못했습니다.');

    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));

    await waitFor(() => expect(listEntriesAfter).toHaveBeenCalledTimes(2));
    await within(document.body).findByText('글 1');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('누르기 전에 보낸 다음 페이지 요청이 나중에 끝나도 바뀐 목록에 붙이지 않는다', async () => {
    let finishNewer: (entries: EntryView[]) => void = () => {};
    vi.spyOn(apiClient, 'listEntriesAfter')
      .mockResolvedValueOnce(makeEntries(1, 50))
      .mockReturnValueOnce(new Promise((resolve) => { finishNewer = resolve; }));
    vi.spyOn(apiClient, 'listEntriesBefore').mockResolvedValue(makeEntries(21, 50));
    vi.spyOn(apiClient, 'moveReadCursor').mockResolvedValue({ readCursorEntryId: 70 });
    renderTimeline({ unreadCount: 70, latestEntryId: 70 });
    await screen.findByText('글 50');
    await reportVisibility(true);

    await userEvent.click(screen.getByRole('button', { name: '모두 읽음' }));
    await screen.findByText('글 70');
    await act(async () => finishNewer(makeEntries(51, 20)));

    expect(readList().entryIds).toEqual(makeEntries(21, 50).map((entry) => entry.id));
  });

  it('안 읽음이 없으면 버튼을 보이지 않는다', async () => {
    vi.spyOn(apiClient, 'listEntriesAfter').mockResolvedValue(makeEntries(1, 2));
    renderTimeline({ unreadCount: 0, latestEntryId: 2 });

    await screen.findByText('글 1');
    expect(screen.queryByRole('button', { name: '모두 읽음' })).toBeNull();
  });
});

describe('FeedTimeline Read Cursor', () => {
  it('Entry를 펼치면 Read Cursor를 그 Entry로 옮긴다', async () => {
    vi.spyOn(apiClient, 'listEntriesAfter').mockResolvedValue(makeEntries(1, 3));
    const moveReadCursor = vi.spyOn(apiClient, 'moveReadCursor').mockResolvedValue({ readCursorEntryId: 2 });
    renderTimeline();

    await userEvent.click(await screen.findByRole('link', { name: '글 2' }));

    expect(moveReadCursor).toHaveBeenCalledExactlyOnceWith(feed.id, 2);
  });

  it('스크롤로 위쪽 밖으로 나간 Entry까지 Read Cursor를 옮기고, 화면을 떠날 때 저장한다', async () => {
    vi.spyOn(apiClient, 'listEntriesAfter').mockResolvedValue(makeEntries(1, 3));
    const moveReadCursor = vi.spyOn(apiClient, 'moveReadCursor').mockResolvedValue({ readCursorEntryId: 2 });
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { callback(0); return 1; });
    const { unmount } = renderTimeline();
    const firstRow = (await screen.findByText('글 1')).closest('[data-entry-id]')!;
    // 1과 2는 스크롤 영역의 위쪽 끝(0)보다 위로 지나갔고, 3은 아직 보인다.
    const bottoms: Record<string, number> = { 1: -80, 2: -10, 3: 60 };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return new DOMRect(0, 0, 0, bottoms[(this as HTMLElement).dataset.entryId ?? ''] ?? 0);
    });

    fireEvent.scroll(firstRow.parentElement!);
    unmount();

    expect(moveReadCursor).toHaveBeenCalledExactlyOnceWith(feed.id, 2);
  });
});

describe('FeedTimeline 지나간 Entry', () => {
  it('이미 지나간 Entry의 요약은 접어 두고 버튼으로 펼친다', async () => {
    vi.stubGlobal('ResizeObserver', class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn(); });
    vi.spyOn(apiClient, 'listEntriesBefore').mockResolvedValue([{ ...makeEntry(1), summary: '지나간 요약' }]);
    vi.spyOn(apiClient, 'listEntriesAfter').mockResolvedValue([{ ...makeEntry(2), summary: '새 요약' }]);
    renderTimeline({ readCursorEntryId: 1, unreadCount: 1 });
    await screen.findByText('글 2');
    expect(screen.queryByText('새 요약')).toBeNull();
    expect(screen.queryByText('지나간 요약')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: '요약 펼치기' }));

    expect(screen.getByText('새 요약')).toBeTruthy();
    expect(screen.getByText('지나간 요약')).toBeTruthy();
    expect(screen.getByRole('button', { name: '요약 접기' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('FeedTimeline 최신순', () => {
  it('가장 최신 페이지부터 역순으로 보여 주고 스크롤로 읽음 위치를 바꾸지 않는다', async () => {
    vi.spyOn(apiClient, 'listEntriesAfter').mockResolvedValue(makeEntries(1, 3));
    vi.spyOn(apiClient, 'listEntriesBefore').mockResolvedValue(makeEntries(98, 3));
    const moveReadCursor = vi.spyOn(apiClient, 'moveReadCursor').mockResolvedValue({ readCursorEntryId: 100 });
    const { unmount } = renderTimeline({ latestEntryId: 100 });
    await screen.findByText('글 1');
    await userEvent.click(screen.getByRole('button', { name: '오래된 순' }));
    const latest = await screen.findByText('글 100');
    expect(apiClient.listEntriesBefore).toHaveBeenCalledWith(feed.id, 101, 50);
    expect(readList().entryIds).toEqual([100, 99, 98]);
    fireEvent.scroll(latest.closest('[data-entry-id]')!.parentElement!);
    await userEvent.click(screen.getByRole('button', { name: '최신순' }));
    await screen.findByText('글 1');
    expect(readList().entryIds).toEqual([1, 2, 3]);
    unmount();
    expect(moveReadCursor).not.toHaveBeenCalled();
  });
});
