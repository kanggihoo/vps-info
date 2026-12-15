/**
 * 가운데 목록 하나. 화면(주소)에 맞춰 타임라인, 순위표, 축 나란히, 모아 보기, Bookmark 목록 가운데 하나를 그린다(ADR-0021).
 * 전환 줄의 칸마다 하나씩 만들어 두고, 다른 칸을 보는 동안에는 `App`이 숨겨 스크롤 위치와 목록을 지킨다.
 */
import type { FeedSummary } from '@trendboda/api-types';
import { JobsCalendar } from '@/jobs/jobs-calendar';
import { AllEntries } from './all-entries.tsx';
import { BookmarkList } from './bookmark-list.tsx';
import type { EntrySelection } from '@/entry/entry-selection';
import { FeedGroupBar } from './feed-group-bar.tsx';
import type { SidebarRow } from './feed-group.ts';
import { FeedTimeline } from './feed-timeline.tsx';
import { RankAxisBar } from '@/rank/rank-axis-bar';
import { RankAxisColumns } from '@/rank/rank-axis-columns';
import { RankBoard } from '@/rank/rank-board';
import { RankTable } from '@/rank/rank-table';
import { makeScreenHash, type Screen } from '@/screen-route';
import type { Bookmarks } from './use-bookmarks.ts';

/** 목록이 있는 화면. 관리와 아직 정해지지 않은 화면은 목록이 없다. */
export type ListScreen = Exclude<Screen, { kind: 'admin' | 'none' }>;

type FeedViewListProps = {
  screen: ListScreen;
  feeds: FeedSummary[];
  /** 순위의 사이드바 줄. 모아 보기의 카드가 된다. */
  rankRows: SidebarRow[];
  /** 화면의 Feed가 든 Feed Group 줄. */
  groupRow: Extract<SidebarRow, { kind: 'group' }> | undefined;
  bookmarks: Bookmarks;
  /** 축의 값들을 칸으로 나란히 놓을 만큼 목록이 넓은지. */
  canCompareColumns: boolean;
  /** 목록이 펼친 Entry에 완전히 덮이지 않고 보이는지. */
  visible: boolean;
  /** 사이드바에서 Feed를 고를 때마다 커지는 값. 같은 Feed를 다시 골라도 목록을 새로 연다. */
  openCount: number;
  onSelectEntry: (selection: EntrySelection) => void;
  onResolveSelection: (selection: EntrySelection) => void;
  /** 모아 보기 카드에서 다른 변형을 골랐을 때. */
  onPickVariant: (feed: FeedSummary) => void;
  /** Feed 목록의 안 읽음 수와 새것 점이 바뀌었을 수 있을 때. */
  onFeedsChanged: () => void;
};

export function FeedViewList({ screen, feeds, rankRows, groupRow, bookmarks, canCompareColumns, visible, openCount, onSelectEntry, onResolveSelection, onPickVariant, onFeedsChanged }: FeedViewListProps) {
  const selectionProps = {
    selectedEntryId: screen.entryId,
    makeEntryHref: (entryId: number) => makeScreenHash({ ...screen, entryId }),
    onSelectEntry,
  };
  if (screen.kind === 'jobs') return <JobsCalendar feeds={feeds} {...selectionProps} />;
  if (screen.kind === 'all') return <AllEntries feeds={feeds} query={screen.query} {...selectionProps} />;
  if (screen.kind === 'bookmarks') return <BookmarkList feeds={feeds} feedView={screen.feedView} {...bookmarks} {...selectionProps} />;
  if (screen.kind === 'rankings') return <RankBoard rows={rankRows} onPickVariant={onPickVariant} onResolveSelection={onResolveSelection} {...selectionProps} />;

  const feed = feeds.find((candidate) => candidate.id === screen.feedId);
  if (!feed) return null;
  const title = groupRow?.group.title ?? feed.title;
  const key = `${feed.id}:${openCount}`;
  if (feed.kind === 'standard')
    return (
      <FeedTimeline
        key={key}
        feed={feed}
        title={title}
        groupBar={groupRow && <FeedGroupBar group={groupRow.group} feeds={groupRow.feeds} selectedFeed={feed} />}
        onResolveSelection={onResolveSelection}
        onReadCursorSaved={onFeedsChanged}
        {...selectionProps}
      />
    );

  const axis = canCompareColumns ? groupRow?.group.axes.find((candidate) => candidate.key === screen.view) : undefined;
  const axisBar = groupRow && <RankAxisBar group={groupRow.group} feeds={groupRow.feeds} selectedFeed={feed} view={axis?.key} canCompareColumns={canCompareColumns} />;
  if (groupRow && axis)
    return (
      <RankAxisColumns
        key={`${groupRow.group.id}:${axis.key}:${openCount}`}
        title={title}
        axis={axis}
        axisBar={axisBar}
        feeds={groupRow.feeds}
        selectedFeed={feed}
        visible={visible}
        onViewRecorded={onFeedsChanged}
        onResolveSelection={onResolveSelection}
        {...selectionProps}
        makeEntryHref={(feedId, entryId) => makeScreenHash({ ...screen, feedId, entryId })}
      />
    );
  return (
    <RankTable
      key={key}
      feed={feed}
      title={title}
      axisBar={axisBar}
      options={{ view: screen.view, show: screen.show, sort: screen.sort }}
      makeOptionsHref={(options) => makeScreenHash({ kind: 'feed', feedId: feed.id, entryId: screen.entryId, ...options })}
      visible={visible}
      onViewRecorded={onFeedsChanged}
      onResolveSelection={onResolveSelection}
      {...selectionProps}
    />
  );
}
