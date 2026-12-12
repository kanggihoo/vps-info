/** 여러 Feed의 Bookmark를 Feed View별로 묶고, 묶음 안에서는 최근에 Bookmark한 순서로 보여 준다. 줄 모양은 Entry가 온 Feed를 따른다(ADR-0021). */
import type { FeedSummary } from '@trendboda/api-types';
import { EntryRow } from './entry-row.tsx';
import type { EntrySelectionProps } from './entry-selection.ts';
import { getFeedPresentation } from './feed-presentation.ts';
import { feedViewOfId, type FeedView, VIEW_TITLES } from './feed-view.ts';
import { VIEW_ICONS } from './feed-view-switcher.tsx';
import { ListHeader } from './list-header.tsx';
import { EmptyMessage, EntryListSkeleton, LoadError } from './load-states.tsx';
import type { Bookmarks } from './use-bookmarks.ts';

type BookmarkListProps = EntrySelectionProps & Bookmarks & {
  /** 줄 모양과 Feed View를 정하려고 Entry가 온 Feed를 찾는 데 쓴다. */
  feeds: FeedSummary[];
  /** 하나의 Feed View만 볼 때. 비우면 전체다. */
  feedView?: FeedView;
};

const GROUP_ORDER: readonly FeedView[] = ['reading', 'rankings', 'jobs'];

export function BookmarkList({ bookmarks, loadFailed, retry, feeds, feedView, selectedEntryId, makeEntryHref, onSelectEntry }: BookmarkListProps) {
  const groups = GROUP_ORDER
    .filter((view) => !feedView || view === feedView)
    .map((view) => ({ view, entries: (bookmarks ?? []).filter((bookmark) => feedViewOfId(bookmark.feedId, feeds) === view) }))
    .filter((group) => group.entries.length > 0);
  const count = groups.reduce((sum, group) => sum + group.entries.length, 0);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ListHeader title="Bookmark" status={bookmarks && <><span className="font-mono tabular-nums">{count}</span>개{feedView && ` · ${VIEW_TITLES[feedView]}`}</>} />
      {loadFailed ? (
        <LoadError message="Bookmark를 불러오지 못했습니다." onRetry={retry} />
      ) : !bookmarks ? (
        <EntryListSkeleton />
      ) : groups.length === 0 ? (
        <EmptyMessage>Entry의 별을 누르면 여기에 모입니다.</EmptyMessage>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {groups.map(({ view, entries }) => {
            const Icon = VIEW_ICONS[view];
            return (
              <section key={view} aria-labelledby={`bookmark-group-${view}`}>
                <h3 id={`bookmark-group-${view}`} className="sticky top-0 z-20 flex h-9 items-center gap-2 border-b bg-background pr-4 pl-5 text-caption-bold text-foreground">
                  <Icon className="size-4 text-muted-foreground" strokeWidth={1.5} aria-hidden />
                  {VIEW_TITLES[view]}
                  <span className="font-mono text-numeric-sm tabular-nums text-muted-foreground">{entries.length}</span>
                </h3>
                {entries.map((bookmark) => (
                  <EntryRow
                    key={bookmark.id}
                    entry={bookmark}
                    presentation={getFeedPresentation(bookmark.feedId, feeds.find((feed) => feed.id === bookmark.feedId)?.group)}
                    feedTitle={bookmark.feedTitle}
                    href={makeEntryHref(bookmark.id)}
                    selected={bookmark.id === selectedEntryId}
                    onSelect={(selectedEntry) => onSelectEntry({ entry: selectedEntry })}
                  />
                ))}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
