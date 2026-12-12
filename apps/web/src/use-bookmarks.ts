/** Bookmark 목록을 받아 둔다. 전환 줄과 사이드바의 개수, 가운데 목록이 같은 값을 쓴다. Bookmark를 저장할 때마다 다시 받는다. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { BookmarkedEntryView } from '@trendboda/api-types';
import { apiClient } from './api-client.ts';
import { useEntryChanges } from './entry-changes.tsx';

/** `useBookmarks`의 반환값. `bookmarks`는 받기 전이면 `undefined`다. */
export type Bookmarks = { bookmarks: BookmarkedEntryView[] | undefined; loadFailed: boolean; retry: () => void };

export function useBookmarks(): Bookmarks {
  const { withChanges, bookmarkRevision } = useEntryChanges();
  const [loadedBookmarks, setLoadedBookmarks] = useState<BookmarkedEntryView[] | undefined>();
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(() => {
    apiClient
      .listBookmarks()
      .then((result) => { setLoadedBookmarks(result); setLoadFailed(false); })
      .catch((error: unknown) => {
        console.error(error);
        setLoadFailed(true);
      });
  }, []);
  useEffect(load, [load, bookmarkRevision]);

  // Bookmark를 해제한 Entry는 어디서 해제했든(목록, 펼친 화면, 단축키) 다시 받기 전에도 화면에서 바뀐 값으로 걸러 낸다.
  const bookmarks = useMemo(() => loadedBookmarks?.map(withChanges).filter((bookmark) => bookmark.bookmarkedAt), [loadedBookmarks, withChanges]);
  return { bookmarks, loadFailed, retry: () => { setLoadFailed(false); load(); } };
}
