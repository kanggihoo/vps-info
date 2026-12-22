/**
 * 화면 전체 틀: 왼쪽 사이드바(전환 줄과 Feed 목록), 가운데 목록, 오른쪽 펼친 Entry(ADR-0011, ADR-0021).
 * 어떤 화면과 Entry를 보는지는 URL 해시(`screen-route.ts`)에 두어 새로고침해도 유지한다.
 * 전환 줄의 칸마다 마지막으로 보던 화면을 기억하고, 보지 않는 칸의 목록은 React `Activity`로 숨겨 두었다가 그대로 되살린다.
 *
 * 넓은 화면(`lg`)에서 읽을거리·모집·Bookmark는 늘 3열이고, 순위는 Entry를 골랐을 때만 3열이 된다.
 * 좁은 화면에서는 펼친 Entry가 가운데 목록을 덮는다. 목록은 그 아래에 그대로 있어 스크롤 위치를 잃지 않는다.
 */
import { Activity, useCallback, useEffect, useMemo, useState } from 'react';
import type { FeedGroupView, FeedSummary } from '@trendboda/api-types';
import { cn } from 'cn';
import { AdminPanel } from '@/admin/admin-panel';
import { apiClient } from './api-client.ts';
import { PreviewOutlet } from '@/entry/entry-preview';
import { EntryPanel, EntryPanelPlaceholder } from '@/entry/entry-panel';
import type { EntrySelection } from '@/entry/entry-selection';
import { buildSidebarSections, hasNewRank, pickRowFeed, rowFeeds, saveLastFeedId, sumUnread, type SidebarRow } from '@/feed/feed-group';
import { firstReadingRow } from '@/feed/reading-folders';
import { FeedSidebar } from '@/feed/feed-sidebar';
import { type FeedView, feedViewOf, feedViewOfId, rowFeedView, VIEW_TABS, type ViewTab } from '@/feed/feed-view';
import type { ViewSummary } from '@/feed/feed-view-switcher';
import { FeedViewList, type ListScreen } from '@/feed/feed-view-list';
import { KeyboardHelp } from './keyboard-help.tsx';
import { EmptyMessage, LoadError } from './load-states.tsx';
import { makeScreenHash, readScreenFromHash, type Screen } from './screen-route.ts';
import { useBookmarks } from '@/feed/use-bookmarks';
import { useFeedNavigationOrder } from '@/feed/use-feed-navigation-order';
import { describeLlmChoice, useLlmChoice } from '@/hooks/use-llm-choice';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useReadingPanels } from '@/hooks/use-reading-panels';

/** 사이드바가 늘 보이는 화면 너비. CSS의 `md` 기준과 같다. 이보다 좁으면 Feed 목록을 버튼으로 연다. */
const SIDEBAR_QUERY = '(min-width: 768px)';
/** 사이드바(240px)를 뺀 목록이 640px을 넘는 화면 너비. 이보다 좁으면 축의 칸을 나란히 놓지 않는다(DESIGN.md의 축 나란히). */
const COMPARE_COLUMNS_QUERY = '(min-width: 881px)';

/** 새 Entry가 들어왔는지 Feed 목록을 다시 받아오는 간격. */
const FEED_LIST_REFRESH_INTERVAL_MILLISECONDS = 60_000;

export function App() {
  const navigation = useFeedNavigationOrder();
  const [preview, setPreview] = useState<HTMLElement | null>(null);
  const [feeds, setFeeds] = useState<FeedSummary[]>([]);
  const [feedGroups, setFeedGroups] = useState<FeedGroupView[]>([]);
  const [groupsReady, setGroupsReady] = useState(false);
  const [groupListFailed, setGroupListFailed] = useState(false);
  const [feedListFailed, setFeedListFailed] = useState(false);
  const [screen, setScreen] = useState<Screen>(() => readScreenFromHash(window.location.hash));
  /** 전환 줄의 칸마다 마지막으로 보던 화면. 앱이 열려 있는 동안만 기억한다. */
  const [memory, setMemory] = useState<{ tab: ViewTab; screens: Partial<Record<ViewTab, ListScreen>> }>({ tab: 'reading', screens: {} });
  /** 칸마다 목록에서 마지막으로 고른 Entry. 펼친 화면이 목록이 가진 값을 다시 조회하지 않고 쓴다. */
  const [selections, setSelections] = useState<Partial<Record<ViewTab, EntrySelection>>>({});
  /** 칸마다 사이드바에서 Feed를 고른 횟수. 한 칸에서 골라도 숨겨 둔 다른 칸의 목록은 그대로 둔다. */
  const [openCounts, setOpenCounts] = useState<Partial<Record<ViewTab, number>>>({});
  const [feedListOpen, setFeedListOpen] = useState(false);
  const [keyboardHelpOpen, setKeyboardHelpOpen] = useState(false);
  const sidebarVisible = useMediaQuery(SIDEBAR_QUERY);
  const canCompareColumns = useMediaQuery(COMPARE_COLUMNS_QUERY);
  const bookmarks = useBookmarks();
  const { llmModels, llmChoice, chooseLlm } = useLlmChoice();

  const refreshFeeds = useCallback(() => {
    apiClient
      .listFeeds()
      .then((loadedFeeds) => {
        setFeeds(loadedFeeds);
        setFeedListFailed(false);
      })
      .catch((error: unknown) => {
        console.error(error);
        setFeedListFailed(true);
      });
  }, []);

  const refreshGroups = useCallback(() => {
    apiClient.listFeedGroups().then((loaded) => {
      setFeedGroups(loaded);
      setGroupsReady(true);
      setGroupListFailed(false);
    }).catch(() => setGroupListFailed(true));
  }, []);

  useEffect(() => {
    refreshFeeds();
    // Group 목록까지 받은 뒤 정렬을 허용해, 묶인 Feed가 개별 줄로 저장되지 않게 한다.
    refreshGroups();
    const timer = window.setInterval(refreshFeeds, FEED_LIST_REFRESH_INTERVAL_MILLISECONDS);
    const onHashChange = () => setScreen(readScreenFromHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [refreshFeeds, refreshGroups]);

  /** 주소와 화면을 함께 바꾼다. `hashchange`를 기다리지 않아야 바뀐 화면에 바로 포커스를 줄 수 있다. */
  const navigate = (hash: string) => {
    window.location.hash = hash;
    setScreen(readScreenFromHash(hash));
  };

  const sidebarSections = useMemo(() => groupsReady ? buildSidebarSections(feeds, feedGroups, navigation.order) : [], [feeds, feedGroups, navigation.order, groupsReady]);
  const rowsByView = useMemo(() => {
    const rows: Record<FeedView, SidebarRow[]> = { reading: [], rankings: [], jobs: [] };
    for (const row of sidebarSections.flatMap((section) => section.rows)) rows[rowFeedView(row)].push(row);
    return rows;
  }, [sidebarSections]);
  // 처음 열었을 때 해시가 없으면 읽을거리의 첫 줄을 보여 준다. 읽을거리가 없으면 다른 Feed View의 첫 줄이다.
  const firstReading = firstReadingRow(rowsByView.reading);
  const firstRow = navigation.order ? (firstReading ?? sidebarSections[0]?.rows[0]) : undefined;
  const effectiveScreen: Screen = screen.kind === 'none' && firstRow ? { kind: 'feed', feedId: pickRowFeed(firstRow).id } : screen;
  const selectedFeed = effectiveScreen.kind === 'feed' ? feeds.find((feed) => feed.id === effectiveScreen.feedId) : undefined;
  const selectedEntryId = effectiveScreen.kind === 'none' || effectiveScreen.kind === 'admin' ? undefined : effectiveScreen.entryId;

  // Feed 목록을 받기 전이거나 없는 Feed면 어느 칸인지 모른다. 그동안과 관리 화면에서는 마지막으로 보던 칸을 고른 것으로 둔다.
  let screenTab: ViewTab | undefined;
  if (effectiveScreen.kind === 'rankings' || effectiveScreen.kind === 'jobs' || effectiveScreen.kind === 'bookmarks') screenTab = effectiveScreen.kind;
  else if (effectiveScreen.kind === 'all') screenTab = 'reading';
  else if (selectedFeed) screenTab = feedViewOf(selectedFeed);
  const listScreen = screenTab && effectiveScreen.kind !== 'none' && effectiveScreen.kind !== 'admin' ? effectiveScreen : undefined;
  const rememberedScreen = screenTab && memory.screens[screenTab];
  if (screenTab && listScreen && (memory.tab !== screenTab || !rememberedScreen || makeScreenHash(rememberedScreen) !== makeScreenHash(listScreen)))
    setMemory({ tab: screenTab, screens: { ...memory.screens, [screenTab]: listScreen } });
  const activeTab = screenTab ?? memory.tab;

  const defaultHref = (tab: ViewTab): string | undefined => {
    if (tab === 'rankings' || tab === 'bookmarks' || tab === 'jobs') return makeScreenHash({ kind: tab });
    return firstReading && makeScreenHash({ kind: 'feed', feedId: pickRowFeed(firstReading).id });
  };
  const hrefOf = (tab: ViewTab) => {
    const remembered = memory.screens[tab];
    return remembered && remembered.kind !== 'all' ? makeScreenHash(remembered) : defaultHref(tab);
  };
  const views: Record<ViewTab, ViewSummary> = {
    reading: { href: hrefOf('reading'), count: sumUnread(rowsByView.reading.flatMap(rowFeeds)) },
    rankings: { href: hrefOf('rankings'), hasNew: hasNewRank(rowsByView.rankings.flatMap(rowFeeds)) },
    jobs: { href: hrefOf('jobs'), count: sumUnread(rowsByView.jobs.flatMap(rowFeeds)) },
    bookmarks: { href: hrefOf('bookmarks'), count: bookmarks.bookmarks?.length },
  };
  const bookmarkCounts: Record<FeedView, number> = { reading: 0, rankings: 0, jobs: 0 };
  for (const bookmark of bookmarks.bookmarks ?? []) bookmarkCounts[feedViewOfId(bookmark.feedId, feeds)] += 1;

  const feedList = sidebarVisible ? undefined : { open: feedListOpen, setOpen: setFeedListOpen };
  const closeEntry = () => {
    if (!listScreen) return;
    returnToEntries();
    navigate(makeScreenHash({ ...listScreen, entryId: undefined }));
  };
  const { rootRef, onFocusCapture, detailHidden, entriesInert, revealDetail, returnToEntries, openAdjacentEntry } = useReadingPanels({
    selectedEntryId,
    selectedFeedId: selectedFeed?.id,
    feedList,
    onSwitchView: (index) => {
      const href = views[VIEW_TABS[index]].href;
      setFeedListOpen(false);
      if (href) navigate(href);
    },
    onCloseDetail: closeEntry,
    onShowHelp: () => setKeyboardHelpOpen(true),
  });
  const selection = selections[activeTab]?.entry.id === selectedEntryId ? selections[activeTab] : undefined;
  // 이미 받은 목록이 있으면 갱신 실패는 조용히 넘기고 다음 주기에 다시 받는다.
  const showFeedListError = feedListFailed && feeds.length === 0;

  // Group 줄을 다시 누르면 마지막으로 본 변형이 열리도록 기억한다.
  const selectedGroupId = selectedFeed?.group?.id;
  const selectedFeedId = selectedFeed?.id;
  useEffect(() => {
    if (selectedGroupId && selectedFeedId) saveLastFeedId(selectedGroupId, selectedFeedId);
  }, [selectedGroupId, selectedFeedId]);
  /** 모아 보기 카드에서 고른 변형은 `localStorage`에 있으므로, 사이드바 링크까지 다시 그리게 한다. */
  const [, setPickedVariantId] = useState<string | undefined>();

  const findGroupRow = (listed: ListScreen) => {
    const groupId = listed.kind === 'feed' ? feeds.find((feed) => feed.id === listed.feedId)?.group?.id : undefined;
    return sidebarSections.flatMap((section) => section.rows).find((row) => row.kind === 'group' && row.group.id === groupId) as Extract<SidebarRow, { kind: 'group' }> | undefined;
  };
  // 순위는 고르기 전까지 남은 폭을 모두 쓴다. 다른 칸은 오른쪽 자리를 늘 비워 둔다.
  const showDetailColumn = activeTab !== 'rankings' || selectedEntryId !== undefined;

  return (
    <div ref={rootRef} onFocusCapture={onFocusCapture} className="library-shell grid h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[clamp(213px,17vw,265px)_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]">
      <FeedSidebar
        sections={sidebarSections}
        views={views}
        activeTab={activeTab}
        bookmarkCounts={bookmarkCounts}
        feedList={feedList}
        orderReady={Boolean(navigation.order) && groupsReady}
        saving={navigation.saving}
        failed={navigation.failed || groupListFailed}
        statusMessage={groupListFailed ? 'Feed Group 목록을 불러오지 못했습니다.' : navigation.message}
        onRetryOrder={() => { refreshFeeds(); refreshGroups(); navigation.retry(); }}
        onSaveOrder={(order) => {
          // 순서를 바꿔 첫 줄이 달라져도 보던 화면을 지킨다.
          if (screen.kind === 'none' && effectiveScreen.kind !== 'none') navigate(makeScreenHash(effectiveScreen));
          void navigation.save(order);
        }}
        screen={effectiveScreen}
        llmModels={llmModels}
        llmChoice={llmChoice}
        onChooseLlm={chooseLlm}
        onShowKeyboardHelp={() => setKeyboardHelpOpen(true)}
        onOpenFeed={(href) => {
          setOpenCounts((current) => ({ ...current, [activeTab]: (current[activeTab] ?? 0) + 1 }));
          navigate(href);
        }}
      />
      {effectiveScreen.kind === 'admin' && <AdminPanel onDeleted={(id) => {
        setFeeds((current) => current.filter((item) => item.id !== id));
        // 숨겨 둔 목록과 Bookmark가 삭제한 Entry를 다시 표시하지 않도록 비운다.
        setMemory({ tab: activeTab, screens: {} });
        setSelections({});
        void navigation.reload();
        bookmarks.retry();
      }} />}
      <Activity mode={effectiveScreen.kind === 'admin' ? 'hidden' : 'visible'}>
        <main data-view={activeTab} className={cn('relative min-h-0 overflow-hidden', showDetailColumn && 'lg:grid lg:grid-cols-[clamp(314px,26vw,408px)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]')}>
          <section className={cn('relative h-full min-h-0 min-w-0 overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', showDetailColumn && 'lg:border-r')} aria-label="Entry 목록" data-reading-panel="entries" tabIndex={-1} inert={entriesInert}>
            {showFeedListError && <LoadError message="Feed 목록을 불러오지 못했습니다." onRetry={refreshFeeds} />}
            {effectiveScreen.kind === 'feed' && !selectedFeed && feeds.length > 0 && (
              <EmptyMessage>없는 Feed입니다. 왼쪽 목록에서 Feed를 고르세요.</EmptyMessage>
            )}
            {VIEW_TABS.map((tab) => {
              const listed = memory.screens[tab];
              if (!listed) return null;
              return (
                <Activity key={tab} mode={tab === screenTab ? 'visible' : 'hidden'}>
                  <PreviewOutlet value={tab === screenTab ? preview : null}>
                    <div className="h-full">
                      <FeedViewList
                        screen={listed}
                        feeds={feeds}
                        rankRows={rowsByView.rankings}
                        groupRow={findGroupRow(listed)}
                        bookmarks={bookmarks}
                        canCompareColumns={canCompareColumns}
                        visible={!entriesInert}
                        openCount={openCounts[tab] ?? 0}
                        onSelectEntry={(next) => {
                          setSelections((current) => ({ ...current, [tab]: next }));
                          revealDetail();
                        }}
                        onResolveSelection={(next) => setSelections((current) => ({ ...current, [tab]: next }))}
                        onPickVariant={(feed) => {
                          if (feed.group) saveLastFeedId(feed.group.id, feed.id);
                          setPickedVariantId(feed.id);
                        }}
                        onFeedsChanged={refreshFeeds}
                      />
                    </div>
                  </PreviewOutlet>
                </Activity>
              );
            })}
          </section>
          {selectedEntryId !== undefined ? (
            <section className="absolute inset-0 z-20 min-h-0 min-w-0 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:static lg:z-auto" aria-label="펼친 Entry" data-reading-panel="detail" tabIndex={-1} hidden={detailHidden} inert={detailHidden}>
              <EntryPanel
                key={`${activeTab}:${selectedEntryId}`}
                entryId={selectedEntryId}
                selection={selection}
                feeds={feeds}
                onClose={closeEntry}
                onStep={openAdjacentEntry}
                llmChoice={llmChoice}
                llmChoiceTitle={describeLlmChoice(llmModels, llmChoice)}
              />
            </section>
          ) : showDetailColumn && (
            <section className="hidden min-h-0 min-w-0 lg:block" aria-label="미리보기">
              <div ref={setPreview} className="preview-outlet h-full empty:hidden" />
              <EntryPanelPlaceholder feedId={selectedFeedId} />
            </section>
          )}
        </main>
      </Activity>
      <KeyboardHelp open={keyboardHelpOpen} onOpenChange={setKeyboardHelpOpen} />
    </div>
  );
}
