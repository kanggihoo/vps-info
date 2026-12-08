/** 여러 Feed의 Bookmark를 최근에 Bookmark한 순서로 모아 보여 준다. 카드 모양은 Entry가 온 Feed를 따른다. */
import { useCallback, useEffect, useState } from 'react';
import type { BookmarkedEntryView, FeedSummary } from '@trendboda/api-types';
import { apiClient } from './api-client.ts';
import { EntryCard } from './entry-card.tsx';
import type { EntrySelectionProps } from './entry-selection.ts';
import { useEntryChanges } from './entry-changes.tsx';
import { getFeedPresentation } from './feed-presentation.ts';
import { EmptyMessage, EntryListSkeleton, LoadError } from './load-states.tsx';

/** @param feeds - 카드 모양을 정하려고 Entry가 온 Feed의 Feed Group을 찾는 데 쓴다. */
export function BookmarkList({ feeds, selectedEntryId, makeEntryHref, onSelectEntry }: EntrySelectionProps & { feeds: FeedSummary[] }) {
  const [bookmarks, setBookmarks] = useState<BookmarkedEntryView[] | undefined>();
  const [loadFailed, setLoadFailed] = useState(false);
  const { withChanges } = useEntryChanges();

  const loadBookmarks = useCallback(() => {
    apiClient
      .listBookmarks()
      .then((result) => { setBookmarks(result); setLoadFailed(false); })
      .catch((error: unknown) => {
        console.error(error);
        setLoadFailed(true);
      });
  }, []);

  useEffect(loadBookmarks, [loadBookmarks]);

  if (loadFailed) return <LoadError message="Bookmark를 불러오지 못했습니다." onRetry={() => { setLoadFailed(false); loadBookmarks(); }} />;
  if (!bookmarks) return <EntryListSkeleton />;
  // Bookmark를 해제한 Entry는 어디서 해제했든(카드, 펼친 화면, 단축키) 화면에서 바뀐 값으로 걸러 낸다.
  const visibleBookmarks = bookmarks.map(withChanges).filter((bookmark) => bookmark.bookmarkedAt);
  if (visibleBookmarks.length === 0) return <EmptyMessage>Entry의 별을 누르면 여기에 모입니다.</EmptyMessage>;
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[760px] flex-col gap-2 p-4">
        {visibleBookmarks.map((bookmark) => (
          <EntryCard
            key={bookmark.id}
            entry={bookmark}
            presentation={getFeedPresentation(bookmark.feedId, feeds.find((feed) => feed.id === bookmark.feedId)?.group)}
            feedTitle={bookmark.feedTitle}
            href={makeEntryHref(bookmark.id)}
            selected={bookmark.id === selectedEntryId}
            onSelect={(selectedEntry) => onSelectEntry({ entry: selectedEntry })}
          />
        ))}
      </div>
    </div>
  );
}
