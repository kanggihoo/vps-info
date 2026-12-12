// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FeedSummary, FeedTitledEntryView, RankedEntryView, RankSnapshotView } from '@trendboda/api-types';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './app.tsx';
import { apiClient } from './api-client.ts';
import { TooltipProvider } from '@/components/ui/tooltip';
import { EntryChangesProvider } from './entry-changes.tsx';
import { makeEntry, makeFeed, makeRankedEntry as makeComparedEntry, makeSnapshot, trendshiftFeeds, trendshiftGroup } from './test-fixtures.ts';

const WIDE_DETAIL_QUERY = '(min-width: 1024px)';

/** 화면 너비를 테스트가 바꿀 수 있는 matchMedia. 1024px 이상(`lg`)과 그보다 좁은 기준만 구분한다. */
function stubViewportWidth(initialWide: boolean) {
  let wide = initialWide;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query === WIDE_DETAIL_QUERY ? wide : true;
    },
    media: query,
    addEventListener: (_type: string, listener: () => void) => { if (query === WIDE_DETAIL_QUERY) listeners.add(listener); },
    removeEventListener: (_type: string, listener: () => void) => { listeners.delete(listener); },
  }));
  return (nextWide: boolean) => {
    wide = nextWide;
    act(() => listeners.forEach((listener) => listener()));
  };
}

const feed: FeedSummary = {
  id: 'hn-best',
  title: 'Hacker News Best',
  kind: 'ranked',
  group: null,
  unreadCount: 0,
  rankSnapshotNewCount: 0,
  readCursorEntryId: null,
  latestEntryId: 2,
  consecutiveFailures: 0,
  nextRunAt: '2026-11-18T03:00:00.000Z',
};

function makeRankedEntry(id: number, rank: number): RankedEntryView {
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
    bookmarkedAt: null,
    translatedTitle: null,
    translatedSummary: null,
    rank,
    metrics: null,
    previousRank: null,
    previousMetrics: null,
    movement: 'new',
  };
}

const snapshot: RankSnapshotView = {
  snapshotId: 1,
  takenAt: '2026-11-18T01:00:00.000Z',
  previousTakenAt: null,
  previousViewedAt: null,
  entries: [makeRankedEntry(1, 1), makeRankedEntry(2, 2)],
  droppedEntries: [],
};

function stubApi() {
  vi.spyOn(apiClient, 'listFeeds').mockResolvedValue([feed]);
  vi.spyOn(apiClient, 'listFeedGroups').mockResolvedValue([]);
  vi.spyOn(apiClient, 'getFeedNavigationOrder').mockResolvedValue({ stream: [], ranked: [{ kind: 'feed', id: feed.id }] });
  vi.spyOn(apiClient, 'listLlmModels').mockResolvedValue({ engines: [] });
  vi.spyOn(apiClient, 'listBookmarks').mockResolvedValue([]);
  vi.spyOn(apiClient, 'recordRankView').mockResolvedValue(undefined);
  vi.spyOn(apiClient, 'getRankSnapshot').mockResolvedValue(snapshot);
  vi.spyOn(apiClient, 'markOpened').mockResolvedValue(undefined);
  vi.spyOn(apiClient, 'setBookmarked').mockResolvedValue(undefined);
  vi.spyOn(apiClient, 'getEntry').mockImplementation(async (entryId) => ({
    ...makeRankedEntry(entryId, entryId),
    feedTitle: feed.title,
  }) satisfies FeedTitledEntryView);
}

function renderApp() {
  return render(
    <TooltipProvider>
      <EntryChangesProvider>
        <App />
      </EntryChangesProvider>
    </TooltipProvider>,
  );
}

/** 목록에 카드가 뜰 때까지 기다린다. */
async function renderLoadedApp() {
  const view = renderApp();
  await screen.findByRole('link', { name: '글 1' });
  return view;
}

function getPanel(name: 'feeds' | 'entries' | 'detail'): HTMLElement {
  const panel = document.querySelector<HTMLElement>(`[data-reading-panel="${name}"]`);
  if (!panel) throw new Error(`${name} 패널이 없습니다.`);
  return panel;
}

async function openEntry(title: string) {
  await userEvent.click(screen.getByRole('link', { name: title }));
  await waitFor(() => expect(document.querySelector('[data-reading-panel="detail"]')).not.toBeNull());
}

beforeAll(() => {
  // jsdom에는 레이아웃이 없다. 이 두 메서드는 구현돼 있지 않거나 항상 비어 있다.
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  window.location.hash = '#/feeds/hn-best';
  stubApi();
  // 레이아웃이 없으면 모든 요소가 "안 보이는" 것으로 계산돼 포커스 이동 대상이 사라진다.
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.location.hash = '';
  localStorage.clear();
});

describe('App Entry 선택', () => {
  it('카드를 누르면 주소 해시가 그 Entry로 바뀌고 펼친 Entry로 포커스가 옮겨 간다', async () => {
    stubViewportWidth(true);
    await renderLoadedApp();
    expect(document.querySelector('[data-reading-panel="detail"]')).toBeNull();

    await openEntry('글 2');

    expect(window.location.hash).toBe('#/feeds/hn-best/entries/2');
    await waitFor(() => expect(document.activeElement).toBe(getPanel('detail')));
    // 목록에서 고른 Entry를 다시 조회하지 않고 그대로 쓴다.
    expect(apiClient.getEntry).not.toHaveBeenCalled();
    expect(apiClient.markOpened).toHaveBeenCalledWith(2);
  });

  it('카드 링크는 Feed 화면에서는 Entry 해시를 가리킨다', async () => {
    stubViewportWidth(true);
    await renderLoadedApp();

    expect(screen.getByRole('link', { name: '글 1' }).getAttribute('href')).toBe('#/feeds/hn-best/entries/1');
    expect(screen.getByRole('link', { name: '글 2' }).getAttribute('href')).toBe('#/feeds/hn-best/entries/2');
  });
});

describe('App 좁은 화면의 펼친 Entry 숨김', () => {
  it('2번 키로 목록으로, 3번 키로 펼친 Entry로 돌아간다', async () => {
    stubViewportWidth(false);
    await renderLoadedApp();
    await openEntry('글 1');
    await waitFor(() => expect(document.activeElement).toBe(getPanel('detail')));
    expect(getPanel('detail').hidden).toBe(false);

    await userEvent.keyboard('2');

    await waitFor(() => expect(getPanel('detail').hidden).toBe(true));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('link', { name: '글 1' })));

    await userEvent.keyboard('3');

    await waitFor(() => expect(getPanel('detail').hidden).toBe(false));
    await waitFor(() => expect(document.activeElement).toBe(getPanel('detail')));
  });

  it('목록에서 다른 카드를 고르면 숨겨 둔 펼친 Entry가 다시 보인다', async () => {
    stubViewportWidth(false);
    await renderLoadedApp();
    await openEntry('글 1');
    await userEvent.keyboard('2');
    await waitFor(() => expect(getPanel('detail').hidden).toBe(true));

    await userEvent.click(screen.getByRole('link', { name: '글 2' }));

    await waitFor(() => expect(window.location.hash).toBe('#/feeds/hn-best/entries/2'));
    await waitFor(() => expect(getPanel('detail').hidden).toBe(false));
  });

  it('주소의 Entry가 바뀌면(뒤로 가기 등) 숨겨 둔 펼친 Entry가 다시 보인다', async () => {
    stubViewportWidth(false);
    await renderLoadedApp();
    await openEntry('글 1');
    await userEvent.keyboard('2');
    await waitFor(() => expect(getPanel('detail').hidden).toBe(true));

    act(() => {
      window.location.hash = '#/feeds/hn-best/entries/2';
    });

    await waitFor(() => expect(getPanel('detail').hidden).toBe(false));
    // 주소로 바로 연 Entry는 목록이 가진 값이 없어 서버에서 받는다.
    await waitFor(() => expect(apiClient.getEntry).toHaveBeenCalledWith(2));
  });

  it('화면을 넓혔다가 다시 좁히면 예전에 숨겨 둔 상태를 기억하지 않는다', async () => {
    const setWide = stubViewportWidth(false);
    await renderLoadedApp();
    await openEntry('글 1');
    await userEvent.keyboard('2');
    await waitFor(() => expect(getPanel('detail').hidden).toBe(true));

    setWide(true);
    await waitFor(() => expect(getPanel('detail').hidden).toBe(false));
    setWide(false);

    await waitFor(() => expect(getPanel('entries').hasAttribute('inert')).toBe(true));
    expect(getPanel('detail').hidden).toBe(false);
  });
});

describe('App 키보드 단축키', () => {
  it('넓은 화면에서 1·2·3번 키로 Feed 목록, Entry 목록, 펼친 Entry로 포커스를 옮긴다', async () => {
    stubViewportWidth(true);
    await renderLoadedApp();
    await openEntry('글 1');
    await waitFor(() => expect(document.activeElement).toBe(getPanel('detail')));

    await userEvent.keyboard('2');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('link', { name: '글 1' })));

    await userEvent.keyboard('1');
    await waitFor(() => expect(getPanel('feeds').contains(document.activeElement)).toBe(true));

    await userEvent.keyboard('3');
    await waitFor(() => expect(document.activeElement).toBe(getPanel('detail')));
    // 넓은 화면은 두 패널이 함께 보이므로 숨기지 않는다.
    expect(getPanel('detail').hidden).toBe(false);
  });

  it('Entry 목록에서 위·아래 화살표 키로 카드 사이를 옮긴다', async () => {
    stubViewportWidth(true);
    await renderLoadedApp();
    screen.getByRole('link', { name: '글 1' }).focus();

    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(screen.getByRole('link', { name: '글 2' }));

    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(screen.getByRole('link', { name: '글 2' }));

    await userEvent.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(screen.getByRole('link', { name: '글 1' }));
  });

  it('펼친 Entry가 있을 때 B 키는 도구줄의 Bookmark 버튼을 눌러 Bookmark를 저장한다', async () => {
    stubViewportWidth(true);
    await renderLoadedApp();
    await openEntry('글 1');
    await waitFor(() => expect(document.activeElement).toBe(getPanel('detail')));

    await userEvent.keyboard('b');

    await waitFor(() => expect(apiClient.setBookmarked).toHaveBeenCalledExactlyOnceWith(1, true));
  });

  it('펼친 Entry가 없으면 도구 단축키를 무시한다', async () => {
    stubViewportWidth(true);
    await renderLoadedApp();
    screen.getByRole('link', { name: '글 1' }).focus();

    await userEvent.keyboard('b');

    expect(apiClient.setBookmarked).not.toHaveBeenCalled();
  });

  it('앱 바깥에서 일어난 키 입력은 처리하지 않는다', async () => {
    stubViewportWidth(false);
    await renderLoadedApp();
    await openEntry('글 1');
    await waitFor(() => expect(document.activeElement).toBe(getPanel('detail')));
    // App 밖에 붙은 요소가 읽기 패널 표시(data-reading-panel)를 달고 있어도 App의 단축키가 가로채면 안 된다.
    const outsidePanel = document.body.appendChild(document.createElement('div'));
    outsidePanel.dataset.readingPanel = 'entries';
    const outside = outsidePanel.appendChild(document.createElement('button'));
    outside.focus();
    expect(document.activeElement).toBe(outside);

    await userEvent.keyboard('2');

    expect(getPanel('detail').hidden).toBe(false);
    outsidePanel.remove();
  });

  it('입력창에 글을 쓰는 중에는 단축키로 처리하지 않는다', async () => {
    stubViewportWidth(false);
    await renderLoadedApp();
    await openEntry('글 1');
    await waitFor(() => expect(document.activeElement).toBe(getPanel('detail')));
    const input = getPanel('detail').appendChild(document.createElement('input'));
    input.focus();

    await userEvent.keyboard('2');

    expect(getPanel('detail').hidden).toBe(false);
    expect(input.value).toBe('2');
  });

  it('화면을 닫으면 window의 keydown 처리를 제거한다', async () => {
    stubViewportWidth(true);
    const addEventListener = vi.spyOn(window, 'addEventListener');
    const removeEventListener = vi.spyOn(window, 'removeEventListener');
    const { unmount } = await renderLoadedApp();
    const keydownRegistration = addEventListener.mock.calls.find(([type]) => type === 'keydown');
    expect(keydownRegistration).toBeDefined();

    unmount();

    expect(removeEventListener).toHaveBeenCalledWith('keydown', keydownRegistration?.[1]);
  });
});

describe('App Feed View', () => {
  const streamFeeds = [
    makeFeed({ id: 'geeknews', title: 'GeekNews', unreadCount: 2, latestEntryId: 102 }),
    makeFeed({ id: 'openai-news', title: 'OpenAI News', unreadCount: 3, consecutiveFailures: 1 }),
    makeFeed({ id: 'jumpit-backend', title: '점핏', unreadCount: 4, consecutiveFailures: 2 }),
  ];

  beforeEach(() => {
    window.location.hash = '';
    vi.stubGlobal('IntersectionObserver', class { observe = vi.fn(); disconnect = vi.fn(); });
    vi.stubGlobal('ResizeObserver', class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn(); });
    vi.spyOn(apiClient, 'listFeeds').mockResolvedValue([...trendshiftFeeds, ...streamFeeds]);
    vi.spyOn(apiClient, 'listFeedGroups').mockResolvedValue([trendshiftGroup]);
    vi.spyOn(apiClient, 'getFeedNavigationOrder').mockResolvedValue({ stream: [], ranked: [] });
    vi.spyOn(apiClient, 'moveReadCursor').mockResolvedValue({ readCursorEntryId: 101 });
    vi.spyOn(apiClient, 'listEntriesAfter').mockImplementation(async (feedId) => (feedId === 'geeknews' ? [makeEntry(101), makeEntry(102)] : []));
    vi.spyOn(apiClient, 'listBookmarks').mockResolvedValue([{ ...makeEntry(300, { title: '저장한 글', bookmarkedAt: '2026-12-12T00:00:00.000Z' }), feedTitle: 'GeekNews' }]);
    vi.spyOn(apiClient, 'getRankSnapshot').mockImplementation(async (feedId) => {
      const firstId = trendshiftFeeds.findIndex((candidate) => candidate.id === feedId) * 10 + 1;
      const entries = [0, 1].map((index) => makeComparedEntry(firstId + index, index + 1, { title: `${feedId} ${index + 1}위 저장소`, url: `https://github.com/repository-${index + 1}`, metrics: { starsGained: 100 } }));
      return makeSnapshot(entries, { snapshotId: firstId });
    });
  });

  const switcher = () => screen.getByRole('group', { name: '화면 전환' });
  const tab = (name: string) => [...switcher().querySelectorAll('a')].find((link) => link.textContent?.startsWith(name))!;

  it('주소가 없으면 읽을거리의 첫 줄을 열고, 고른 Feed View의 줄과 안 읽음 합계만 보인다', async () => {
    stubViewportWidth(true);
    renderApp();
    await screen.findByRole('link', { name: '글 101' });

    expect(tab('읽을거리').getAttribute('aria-current')).toBe('true');
    expect(tab('읽을거리').textContent).toContain('5개 안 읽음');
    expect(tab('모집').textContent).toContain('4개 안 읽음');
    expect(tab('순위').textContent).toContain('새로 진입 있음');
    expect(tab('Bookmark').textContent).toContain('1개');
    expect(screen.getByRole('link', { name: /OpenAI News/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /점핏/ })).toBeNull();
    // 다른 Feed View의 실패까지 합친 수를 관리 줄에서 알린다.
    expect(screen.getByRole('link', { name: /^관리/ }).textContent).toContain('2곳');
  });

  it('다른 Feed View에 다녀오면 보던 목록과 펼친 Entry로 돌아오고 목록을 다시 받지 않는다', async () => {
    stubViewportWidth(true);
    renderApp();
    await screen.findByRole('link', { name: '글 101' });
    await openEntry('글 101');

    await userEvent.click(tab('순위'));
    expect(await screen.findByRole('heading', { name: '모아 보기' })).toBeTruthy();
    expect(window.location.hash).toBe('#/rankings');
    expect(document.querySelector('[data-reading-panel="detail"]')).toBeNull();
    // 순위에서 Feed를 골라도 숨겨 둔 읽을거리 목록은 새로 열리지 않는다.
    await userEvent.click(document.querySelector('[data-navigation-item="group:trendshift"]')!);
    await screen.findByRole('link', { name: 'trendshift-weekly 1위 저장소' });

    await userEvent.click(tab('읽을거리'));
    await waitFor(() => expect(window.location.hash).toBe('#/feeds/geeknews/entries/101'));
    expect(await screen.findByRole('heading', { name: '글 101' })).toBeTruthy();
    expect(apiClient.listEntriesAfter).toHaveBeenCalledTimes(1);
    expect(apiClient.markOpened).toHaveBeenCalledExactlyOnceWith(101);
  });

  it('이미 보고 있는 Feed를 사이드바에서 다시 고르면 목록을 새로 연다', async () => {
    stubViewportWidth(true);
    renderApp();
    await screen.findByRole('link', { name: '글 101' });

    await userEvent.click(screen.getByRole('link', { name: /^GeekNews/ }));

    await waitFor(() => expect(apiClient.listEntriesAfter).toHaveBeenCalledTimes(2));
    expect(window.location.hash).toBe('#/feeds/geeknews');
  });

  it('Shift+숫자로 전환하면 그 Feed View의 고른 줄에 포커스한다', async () => {
    stubViewportWidth(true);
    renderApp();
    (await screen.findByRole('link', { name: '글 101' })).focus();

    fireEvent.keyDown(document.activeElement!, { code: 'Digit2', key: '@', shiftKey: true });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('link', { name: '모아 보기' })));

    fireEvent.keyDown(document.activeElement!, { code: 'Digit4', key: '$', shiftKey: true });
    await waitFor(() => expect(document.activeElement?.textContent).toBe('전체1'));
    expect(screen.getByRole('link', { name: '저장한 글' }).getAttribute('href')).toBe('#/bookmarks/entries/300');
  });

  it('모아 보기는 본 것으로 기록하지 않고, 카드에서 고른 변형을 사이드바와 함께 기억한다', async () => {
    stubViewportWidth(true);
    window.location.hash = '#/rankings';
    renderApp();
    await screen.findByRole('link', { name: 'trendshift-weekly 1위 저장소' });
    expect(apiClient.recordRankView).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: /월간/ }));

    expect(await screen.findByRole('link', { name: 'trendshift-monthly 1위 저장소' })).toBeTruthy();
    const links = screen.getAllByRole('link', { name: /^Trendshift/ });
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['#/feeds/trendshift-monthly', '#/feeds/trendshift-monthly']);
  });

  it('모아 보기에서 Entry를 골라도 보던 화면에 머물고 순위 정보를 함께 펼친다', async () => {
    stubViewportWidth(true);
    window.location.hash = '#/rankings';
    renderApp();
    await userEvent.click(await screen.findByRole('link', { name: 'trendshift-weekly 2위 저장소' }));

    await waitFor(() => expect(window.location.hash).toBe('#/rankings/entries/2'));
    expect(await screen.findByRole('table')).toBeTruthy();
    expect(screen.getByText('2 / 2')).toBeTruthy();

    await userEvent.keyboard('k');
    await waitFor(() => expect(window.location.hash).toBe('#/rankings/entries/1'));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(window.location.hash).toBe('#/rankings'));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('link', { name: 'trendshift-weekly 1위 저장소' })));
  });

  it('축을 고르면 값마다 칸을 나란히 놓고, Entry를 펼치면 그 칸만 남긴다', async () => {
    stubViewportWidth(true);
    window.location.hash = '#/feeds/trendshift-weekly';
    renderApp();
    await screen.findByRole('link', { name: 'trendshift-weekly 1위 저장소' });
    await waitFor(() => expect(apiClient.recordRankView).toHaveBeenCalledWith('trendshift-weekly', 1));

    await userEvent.click(screen.getByRole('link', { name: '기간 나란히' }));
    const monthlyLink = await screen.findByRole('link', { name: 'trendshift-monthly 1위 저장소' });
    expect(window.location.hash).toBe('#/feeds/trendshift-weekly?view=period');
    expect(screen.queryByRole('group', { name: '기간' })).toBeNull();

    // 한 칸의 항목을 가리키면 다른 칸의 같은 항목도 표시한다.
    const weeklyRow = screen.getByRole('link', { name: 'trendshift-weekly 1위 저장소' }).closest('li')!;
    expect(weeklyRow.classList.contains('bg-accent')).toBe(false);
    await userEvent.hover(monthlyLink);
    expect(weeklyRow.classList.contains('bg-accent')).toBe(true);

    await userEvent.click(monthlyLink);
    await waitFor(() => expect(window.location.hash).toBe('#/feeds/trendshift-monthly/entries/11?view=period'));
    expect(screen.queryByRole('link', { name: 'trendshift-weekly 1위 저장소' })).toBeNull();
    expect(screen.getByRole('link', { name: 'trendshift-monthly 1위 저장소' })).toBeTruthy();
  });

  it('? 키로 단축키 목록을 열고, 닫으면 보던 줄로 포커스가 돌아온다', async () => {
    stubViewportWidth(true);
    renderApp();
    const firstLink = await screen.findByRole('link', { name: '글 101' });
    firstLink.focus();

    fireEvent.keyDown(firstLink, { code: 'Slash', key: '?', shiftKey: true });
    expect((await screen.findByRole('dialog')).textContent).toContain('다음·이전 Entry 열기');

    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(firstLink);
  });

  it('없는 Feed면 안내하고 마지막으로 보던 Feed View의 목록을 지킨다', async () => {
    stubViewportWidth(true);
    window.location.hash = '#/feeds/removed-feed';
    renderApp();

    expect(await screen.findByText(/없는 Feed입니다/)).toBeTruthy();
    expect(tab('읽을거리').getAttribute('href')).toBe('#/feeds/geeknews');
  });

  it('768px 미만에서는 Feed 목록을 버튼으로 열고, 줄을 고르면 닫는다', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    renderApp();
    await screen.findByRole('link', { name: '글 101' });
    expect(screen.queryByRole('link', { name: /^OpenAI News/ })).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Feed 목록 열기' }));
    await userEvent.click(screen.getByRole('link', { name: /^OpenAI News/ }));

    expect(screen.getByRole('button', { name: 'Feed 목록 열기' })).toBeTruthy();
    await waitFor(() => expect(window.location.hash).toBe('#/feeds/openai-news'));
    expect(await screen.findByText(/아직 수집된 Entry가 없습니다/)).toBeTruthy();
  });
});
