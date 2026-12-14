/**
 * 왼쪽 사이드바(ADR-0021). 맨 위 전환 줄에서 읽을거리·순위·모집·Bookmark를 고르고, 그 아래에는 고른 화면의 줄만 보인다.
 * Feed 줄에는 안 읽음 수(순위는 새것 점)를 보이고, 연속 실패는 경고로 알린다. Feed Group은 한 줄이다(ADR-0010).
 * 아래쪽에 대화 엔진·모델 드롭다운(ADR-0015)과 관리 링크를 둔다. 768px 미만에서는 목록 버튼과 전환 줄만 화면 위에 남고, 목록은 버튼을 누르면 화면을 덮으며 열린다(DESIGN.md).
 */
import { CalendarDays, GripVertical, Keyboard, Layers, LayoutGrid, Menu, Moon, Search, Settings, Sun, TriangleAlert, X } from 'lucide-react';
import { type MouseEvent, type ReactNode, useState } from 'react';
import { closestCenter, DndContext, DragOverlay, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import type { LlmModelsView, FeedNavigationOrder } from '@trendboda/api-types';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from 'cn';
import { NewDot, UnreadBadge } from './feed-count-badge.tsx';
import { LlmChoiceSelect } from '@/llm-choice-select';
import { hasNewRank, pickRowFeed, rowFeeds, rowTitle, sidebarRowItem, sidebarRowKey, sumUnread, type SidebarRow, type SidebarSection } from './feed-group.ts';
import { type FeedView, mergeViewOrder, rowFeedView, VIEW_TABS, VIEW_TITLES, type ViewTab } from './feed-view.ts';
import { FeedViewSwitcher, VIEW_ICONS, type ViewSummary } from './feed-view-switcher.tsx';
import { makeScreenHash, type Screen } from '@/screen-route';
import { RainButton } from '@/library/rain-button';
import { FeedMark } from '@/library/feed-mark';
import { Input } from '@/components/ui/input';
import { useColorTheme } from '@/hooks/use-color-theme';
import type { FeedListToggle } from '@/hooks/use-reading-panels';
import type { LlmChoice } from '@/hooks/use-llm-choice';

const nextRunFormatter = new Intl.DateTimeFormat('ko', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** 사이드바의 링크를 눌렀을 때 할 일. */
type FollowLink = (event: MouseEvent<HTMLAnchorElement>) => void;

type FeedSidebarProps = {
  /** Feed 종류별 줄 전부. 이 가운데 고른 화면의 줄만 보인다. */
  sections: SidebarSection[];
  views: Record<ViewTab, ViewSummary>;
  activeTab: ViewTab;
  /** Feed View마다 Bookmark 수. */
  bookmarkCounts: Record<FeedView, number>;
  /** 좁은 화면에서 여닫는 목록. 넓은 화면이면 늘 보이므로 비운다. */
  feedList: FeedListToggle | undefined;
  orderReady: boolean;
  saving: boolean;
  failed: boolean;
  statusMessage: string;
  onRetryOrder: () => void;
  onSaveOrder: (order: FeedNavigationOrder) => void;
  screen: Screen;
  llmModels: LlmModelsView | undefined;
  llmChoice: LlmChoice | undefined;
  onChooseLlm: (choice: LlmChoice) => void;
  onShowKeyboardHelp: () => void;
  /** Feed 줄을 눌렀을 때. 이미 보고 있는 Feed여도 새로 연다(ADR-0021). */
  onOpenFeed: (href: string) => void;
};

export function FeedSidebar({ sections, views, activeTab, bookmarkCounts, feedList, orderReady, saving, failed, statusMessage, onRetryOrder, onSaveOrder, screen, llmModels, llmChoice, onChooseLlm, onShowKeyboardHelp, onOpenFeed }: FeedSidebarProps) {
  const canSort = !feedList && orderReady && !saving;
  const selectedFeedId = screen.kind === 'feed' ? screen.feedId : undefined;
  const allRows = sections.flatMap((section) => section.rows);
  const rows = allRows.filter((row) => rowFeedView(row) === activeTab);
  const failingFeedCount = allRows.flatMap(rowFeeds).filter((feed) => feed.consecutiveFailures > 0).length;

  /** 좁은 화면에서는 줄이나 전환 칸을 고르면 목록을 닫는다. 이미 보고 있는 화면을 다시 골라도 닫는다. 새 탭으로 여는 클릭은 그대로 둔다. */
  const followLink = (event: MouseEvent<HTMLAnchorElement>) => {
    const link = event.currentTarget;
    if (!link.hash || event.metaKey || event.ctrlKey || event.shiftKey) return;
    feedList?.setOpen(false);
    if (link.matches('[data-navigation-item^="feed:"], [data-navigation-item^="group:"]')) onOpenFeed(link.hash);
  };

  return (
    <nav
      data-reading-panel="feeds"
      tabIndex={-1}
      aria-label="Feed 목록"
      className={cn(
        // relative: sr-only(absolute) 글자와 좁은 화면에서 덮는 목록이 이 줄을 기준으로 놓이게 한다.
        'relative z-30 flex min-w-0 items-center border-b border-sidebar-border bg-sidebar p-1 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        'md:min-h-0 md:flex-col md:items-stretch md:border-r md:border-b-0 md:p-0',
      )}
    >
      {feedList ? (
        <Button variant="ghost" size="icon" className="size-11 shrink-0 rounded-md text-sidebar-foreground" aria-label={feedList.open ? 'Feed 목록 닫기' : 'Feed 목록 열기'} aria-expanded={feedList.open} onClick={() => feedList.setOpen(!feedList.open)}>
          {feedList.open ? <X strokeWidth={1.5} /> : <Menu strokeWidth={1.5} />}
        </Button>
      ) : (
        <div className="flex min-h-16 items-center justify-between pr-3 pl-5">
          <h1 className="flex items-center gap-2 text-app-title tracking-tight text-foreground">
            <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden className="text-sun">
              <path fill="currentColor" d="M2 17a14 14 0 1 1 28 0z" />
              <path stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" d="M2 21h28M6 25h20M11 29h10" />
            </svg>
            Trendboda
          </h1>
          <ColorThemeToggle />
        </div>
      )}
      {!feedList && <LibrarySearch screen={screen} />}
      <FeedViewSwitcher views={views} activeTab={activeTab} onFollow={followLink} />
      <div
        hidden={feedList && !feedList.open}
        className={cn(
          feedList ? 'absolute inset-x-0 top-full h-[calc(100dvh-100%)] animate-in border-t border-sidebar-border bg-sidebar duration-200 fade-in motion-reduce:animate-none' : 'min-h-0 flex-1',
          feedList && !feedList.open ? 'hidden' : 'flex flex-col',
        )}
      >
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {feedList && <LibrarySearch screen={screen} onSearch={() => feedList.setOpen(false)} />}
          {activeTab === 'bookmarks' ? (
            <BookmarkRows screen={screen} counts={bookmarkCounts} onFollow={followLink} />
          ) : (
            <>
              {activeTab === 'jobs' && <SidebarLink data-navigation-item="jobs" href="#/jobs" selected={screen.kind === 'jobs'} onClick={followLink}>
                <CalendarDays className="size-4" aria-hidden />모집 달력
              </SidebarLink>}
              {activeTab === 'rankings' && (
                <>
                  <SidebarLink data-navigation-item="rankings" href={makeScreenHash({ kind: 'rankings' })} selected={screen.kind === 'rankings'} onClick={followLink}>
                    <LayoutGrid className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                    <span className="flex-1 truncate">모아 보기</span>
                  </SidebarLink>
                  <h2 className="px-3 pt-3 pb-1 text-micro-uppercase text-muted-foreground">정보원</h2>
                </>
              )}
              <SortableRows key={`${activeTab}:${Boolean(feedList)}`} rows={rows} selectedFeedId={selectedFeedId} enabled={canSort} onFollow={followLink}
                onMove={(movedRows) => {
                  const order: FeedNavigationOrder = { stream: [], ranked: [] };
                  const movedKeys = new Set(movedRows.map(sidebarRowKey));
                  for (const section of sections) order[section.kind] = section.rows.some((row) => movedKeys.has(sidebarRowKey(row))) ? mergeViewOrder(section.rows, movedRows) : section.rows.map(sidebarRowItem);
                  onSaveOrder(order);
                }} />
            </>
          )}
          <div className="px-3 py-1 text-caption" aria-live="polite" aria-atomic="true">
            <span className={cn(failed ? 'text-destructive' : 'text-muted-foreground', !failed && !saving && 'sr-only')}>{statusMessage}</span>
            {failed && <Button variant="outline" size="sm" className="ml-1" onClick={onRetryOrder}>다시 시도</Button>}
          </div>
        </div>
        <div className="flex shrink-0 flex-col gap-1 border-t border-sidebar-border p-2">
          <RainButton />
          <LlmChoiceSelect models={llmModels} choice={llmChoice} onChoose={onChooseLlm} />
          <SidebarLink href={makeScreenHash({ kind: 'admin' })} selected={screen.kind === 'admin'} onClick={followLink}>
            <Settings className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
            <span className="flex-1 truncate">관리</span>
            {/* 다른 Feed View의 실패는 목록에 보이지 않으므로 여기서 전체 수를 알린다(ADR-0021). */}
            {failingFeedCount > 0 && <FailureMark label={`${failingFeedCount}곳`} description=" 수집 실패 중" />}
          </SidebarLink>
          {feedList ? (
            <div className="flex items-center justify-between px-3 text-body-sm text-sidebar-foreground">화면 밝기 <ColorThemeToggle /></div>
          ) : (
            <Button variant="ghost" className="justify-start gap-2 rounded-sm px-3 text-body-sm text-sidebar-foreground" aria-keyshortcuts="?" onClick={onShowKeyboardHelp}>
              <Keyboard className="size-4" strokeWidth={1.5} aria-hidden />
              <span className="flex-1 text-left">키보드</span>
              <Kbd>?</Kbd>
            </Button>
          )}
        </div>
      </div>
    </nav>
  );
}

function ColorThemeToggle() {
  const { colorTheme, toggleColorTheme } = useColorTheme();
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="shrink-0 rounded-md text-sidebar-foreground max-md:size-11"
      onClick={toggleColorTheme}
      aria-label={colorTheme === 'dark' ? '라이트 모드로 바꾸기' : '다크 모드로 바꾸기'}
    >
      {colorTheme === 'dark' ? <Sun strokeWidth={1.5} /> : <Moon strokeWidth={1.5} />}
    </Button>
  );
}

/** Bookmark 화면의 사이드바 줄: 전체와 Feed View 셋. */
function BookmarkRows({ screen, counts, onFollow }: { screen: Screen; counts: Record<FeedView, number>; onFollow: FollowLink }) {
  const feedView = screen.kind === 'bookmarks' ? screen.feedView : undefined;
  const rows = [undefined, ...VIEW_TABS.filter((tab): tab is FeedView => tab !== 'bookmarks')];
  return (
    <ul className="flex flex-col">
      {rows.map((view) => {
        const Icon = view ? VIEW_ICONS[view] : Layers;
        return (
          <li key={view ?? 'all'} className="flex">
            <SidebarLink data-navigation-item={`bookmarks:${view ?? 'all'}`} href={makeScreenHash({ kind: 'bookmarks', feedView: view })} selected={screen.kind === 'bookmarks' && feedView === view} onClick={onFollow}>
              <Icon className="size-4 shrink-0" strokeWidth={1.5} aria-hidden />
              <span className="flex-1 truncate">{view ? VIEW_TITLES[view] : '전체'}</span>
              <span className="font-mono text-numeric-badge tabular-nums text-muted-foreground">{view ? counts[view] : counts.reading + counts.rankings + counts.jobs}</span>
            </SidebarLink>
          </li>
        );
      })}
    </ul>
  );
}

/** 고른 Feed View의 줄만 정렬 컨텍스트에 넣어 마우스·키보드 모두 다른 Feed View로 이동하지 않는다. */
function SortableRows({ rows, selectedFeedId, enabled, onMove, onFollow }: {
  rows: SidebarRow[]; selectedFeedId: string | undefined; enabled: boolean; onMove: (rows: SidebarRow[]) => void; onFollow: FollowLink;
}) {
  const [activeKey, setActiveKey] = useState<string>();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates, keyboardCodes: {
      start: ['Space', 'Enter'], cancel: ['Escape'], end: ['Space', 'Enter'],
    } }));
  const activeRow = rows.find((row) => sidebarRowKey(row) === activeKey);
  const name = (key: string | number) => {
    const row = rows.find((candidate) => sidebarRowKey(candidate) === key);
    return row ? rowTitle(row) : '항목';
  };
  const finish = ({ active, over }: DragEndEvent) => {
    setActiveKey(undefined);
    if (!enabled || !over || active.id === over.id) return;
    const from = rows.findIndex((row) => sidebarRowKey(row) === active.id);
    const to = rows.findIndex((row) => sidebarRowKey(row) === over.id);
    if (from >= 0 && to >= 0) onMove(arrayMove(rows, from, to));
  };
  return <div data-sorting={Boolean(activeKey)}>
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={({ active }) => setActiveKey(String(active.id))}
      onDragCancel={() => setActiveKey(undefined)} onDragEnd={finish}
      accessibility={{ screenReaderInstructions: { draggable: 'Space 또는 Enter로 이동을 시작합니다. 위·아래 방향키로 이동하고 Space 또는 Enter로 저장합니다. Escape로 취소합니다.' },
        announcements: {
          onDragStart: ({ active }) => `${name(active.id)} 이동을 시작합니다.`,
          onDragOver: ({ active, over }) => over ? `${name(active.id)}을 ${name(over.id)} 위치로 이동합니다.` : undefined,
          onDragEnd: ({ active, over }) => over && active.id !== over.id ? `${name(active.id)} 위치를 저장합니다.` : '순서가 바뀌지 않았습니다.',
          onDragCancel: () => '이동을 취소했습니다.',
        } }}>
      <SortableContext items={rows.map(sidebarRowKey)} strategy={verticalListSortingStrategy}>
        <ul className="flex flex-col">
          {rows.map((row) => <SortableRow key={sidebarRowKey(row)} row={row} selectedFeedId={selectedFeedId} enabled={enabled} onFollow={onFollow} />)}
        </ul>
      </SortableContext>
      <DragOverlay dropAnimation={null}>{activeRow && <div className="rounded-sm border bg-sidebar px-3 py-2 text-body-sm text-foreground">{name(sidebarRowKey(activeRow))}</div>}</DragOverlay>
    </DndContext>
  </div>;
}

/** 이름 링크와 이동 손잡이를 나눠, 클릭이 드래그로 바뀌지 않게 한다. */
function SortableRow({ row, selectedFeedId, enabled, onFollow }: { row: SidebarRow; selectedFeedId: string | undefined; enabled: boolean; onFollow: FollowLink }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } = useSortable({ id: sidebarRowKey(row), disabled: !enabled, transition: null });
  const title = rowTitle(row);
  return <li ref={setNodeRef} className={cn('flex min-w-0 items-center', isDragging && 'opacity-40')}
    style={transform ? { transform: `translate3d(0, ${transform.y}px, 0)` } : undefined}>
    <Button ref={setActivatorNodeRef} variant="ghost" size="icon-sm" className="hidden shrink-0 cursor-grab touch-none rounded-sm aria-disabled:opacity-50 md:inline-flex active:cursor-grabbing"
      {...attributes} {...listeners} data-sort-handle aria-label={`${title} 순서 이동`} aria-disabled={!enabled}>
      <GripVertical className="size-4" strokeWidth={1.5} aria-hidden />
    </Button>
    <SidebarRowLink row={row} selectedFeedId={selectedFeedId} onFollow={onFollow} />
  </li>;
}

/** Feed 한 줄 또는 Group 한 줄. 연속 실패가 있으면 줄 전체에 실패한 Feed와 다음 시도 시각 툴팁을 단다. */
function SidebarRowLink({ row, selectedFeedId, onFollow }: { row: SidebarRow; selectedFeedId: string | undefined; onFollow: FollowLink }) {
  const feeds = rowFeeds(row);
  const failingFeeds = feeds.filter((feed) => feed.consecutiveFailures > 0);
  const link = (
    <SidebarLink
      data-navigation-item={sidebarRowKey(row)}
      href={makeScreenHash({ kind: 'feed', feedId: pickRowFeed(row).id })}
      selected={feeds.some((feed) => feed.id === selectedFeedId)}
      onClick={onFollow}
    >
      <FeedMark id={feeds[0].id} title={rowTitle(row)} />
      <span className="flex-1 truncate">{rowTitle(row)}</span>
      {failingFeeds.length > 0 && <FailureMark label={Math.max(...failingFeeds.map((feed) => feed.consecutiveFailures))} description="회 연속 실패" />}
      {/* 안 읽음은 합쳐도 뜻이 있지만, 순위의 NEW는 기간이 바뀌면 한꺼번에 늘어 점만 찍는다(ADR-0010, ADR-0021). */}
      {hasNewRank(feeds) ? <NewDot /> : <UnreadBadge count={sumUnread(feeds)} />}
    </SidebarLink>
  );
  if (failingFeeds.length === 0) return link;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right" className="flex flex-col gap-0.5 text-caption">
        {failingFeeds.map((feed) => (
          <span key={feed.id}>
            {row.kind === 'group' && `${feed.title} · `}연속 {feed.consecutiveFailures}회 실패 · 다음 시도 {nextRunFormatter.format(new Date(feed.nextRunAt))}
          </span>
        ))}
      </TooltipContent>
    </Tooltip>
  );
}

/** 연속 실패 경고. 바탕 없이 아이콘과 횟수만 둔다. `description`은 스크린 리더에만 읽힌다. */
function FailureMark({ label, description }: { label: string | number; description: string }) {
  return (
    <span className="flex shrink-0 items-center gap-0.5">
      <TriangleAlert className="size-3.5 text-warn" strokeWidth={1.5} aria-hidden />
      <span className="font-mono text-numeric-badge tabular-nums text-warn-ink">{label}</span>
      <span className="sr-only">{description}</span>
    </span>
  );
}

type SidebarLinkProps = { href: string; selected: boolean; children: ReactNode } & React.ComponentProps<'a'>;

/** 사이드바의 링크 한 줄. 선택 상태는 테마별 강조 바탕으로 표시한다. */
function SidebarLink({ href, selected, children, className, ...props }: SidebarLinkProps) {
  return (
    <a
      href={href}
      aria-current={selected ? 'page' : undefined}
      className={cn(
        'flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-2 text-body-sm whitespace-nowrap text-sidebar-foreground',
        'transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-accent hover:text-accent-foreground',
        'outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
        'max-md:min-h-11 md:min-w-0',
        selected && 'bg-sidebar-accent text-body-sm-medium text-sidebar-accent-foreground hover:bg-sidebar-accent',
        className,
      )}
      {...props}
    >
      {children}
    </a>
  );
}

/** 여러 Feed를 함께 살펴보는 최근 글과 검색은 개별 Feed의 Read Cursor를 옮기지 않는다. */
function LibrarySearch({ screen, onSearch }: { screen: Screen; onSearch?: () => void }) {
  const query = screen.kind === 'all' ? screen.query : undefined;
  return <div className="px-3">
    <form className="relative mb-2" onSubmit={(event) => {
      event.preventDefault();
      const term = event.currentTarget.querySelector('input')?.value.trim();
      window.location.hash = makeScreenHash({ kind: 'all', query: term });
      onSearch?.();
    }}>
      <Search aria-hidden className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
      <Input key={query ?? ''} name="query" aria-label="글 검색" type="search" defaultValue={query} placeholder="글 검색" className="h-9 rounded-md pl-9" />
    </form>
    <SidebarLink selected={screen.kind === 'all'} href="#/all" onClick={onSearch}><Layers className="size-4" aria-hidden />전체 글</SidebarLink>
  </div>;
}
