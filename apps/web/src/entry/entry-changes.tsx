/**
 * 화면 여러 곳에 동시에 보이는 Entry의 읽기 상태를 바꾸고 맞춘다.
 *
 * 같은 Entry가 가운데 목록의 줄, Bookmark 목록, 오른쪽 펼친 화면에 함께 보인다. 한쪽에서 Opened At·Bookmark·번역·마감일(`extra.deadline`)이
 * 바뀌면 다른 쪽도 바로 바뀌어야 한다. 그래서 "서버에 저장하고, 성공하면 화면에 반영한다"는 짝을 이 모듈이 동작 단위로 소유하고
 * (`toggleBookmark`, `markOpened`, `translate`, `applyDeadline`), 화면은 그 동작만 부른다. 목록마다 자기 Entry 상태를 들고 있으므로
 * 바뀐 값만 여기에 모아 두고 그릴 때 `withChanges`로 덮어쓴다. 서버에 저장한 뒤의 값이라 새로고침하면 서버 응답이 같은 값을 준다.
 *
 * 저장이 진행 중인 Bookmark·번역은 같은 Entry에 다시 요청하지 않는다(`false`로 끝난다). 진행 여부는 `isPending`으로 읽는다.
 * 원문 읽기(`apiClient.readOriginal`)의 상태는 펼친 화면이 소유한다. 마감일만 `applyDeadline`으로 알린다.
 */
import { createContext, type ReactNode, useCallback, useContext, useMemo, useRef, useState } from 'react';
import type { EntryView } from '@trendboda/api-types';
import { apiClient } from '@/api-client';

/** 화면에서 바뀔 수 있는 Entry 필드. */
type EntryChange = Pick<EntryView, 'openedAt' | 'bookmarkedAt' | 'translatedTitle' | 'translatedSummary' | 'extra'>;

/** 저장 중인지 물을 수 있는 동작. */
type PendingKind = 'bookmark' | 'translation';

/** `useEntryChanges`가 돌려주는 동작 모음. */
type EntryChanges = {
  /** 목록에서는 펼쳐 본 글의 예상 시간만 재사용한다. 본문은 공유하지 않는다. */
  minutes: ReadonlyMap<number, number>;
  rememberMinutes: (id: number, value: number) => void;
  /** Entry에 화면에서 바뀐 값을 덮어 돌려준다. */
  withChanges: <Entry extends EntryView>(entry: Entry) => Entry;
  /**
   * Bookmark를 저장하고 뒤집는다.
   * @returns 저장했으면 `true`, 같은 Entry의 저장이 이미 진행 중이라 건너뛰었으면 `false`. 저장에 실패하면 던진다(화면은 바뀌지 않는다).
   */
  toggleBookmark: (entry: EntryView) => Promise<boolean>;
  /** 이 Entry를 연 것으로 친다(Opened At). 화면에는 바로 반영하고, 이미 열린 Entry는 서버에 다시 보내지 않는다. 서버 실패는 로그만 남긴다. */
  markOpened: (entry: EntryView) => void;
  /**
   * 제목·요약을 번역해 저장하고 반영한다. 서버는 번역이 있으면 DeepL을 다시 부르지 않는다.
   * @returns 번역했으면 `true`, 진행 중이라 건너뛰었으면 `false`. 실패하면 던진다(`ApiError.reason`에 이유).
   */
  translate: (entry: EntryView) => Promise<boolean>;
  /** 원문 읽기로 알게 된 마감일을 반영한다. 서버가 이미 `extra.deadline`에 저장했으므로 화면 반영만 한다(ADR-0013). */
  applyDeadline: (entry: EntryView, deadline: string) => void;
  /** Bookmark를 저장할 때마다 커지는 값. Bookmark 목록을 다시 받을 때를 안다. */
  bookmarkRevision: number;
  /** 이 Entry의 해당 동작이 저장 중인지. */
  isPending: (entryId: number, kind: PendingKind) => boolean;
};

const EntryChangesContext = createContext<EntryChanges | undefined>(undefined);

/** 앱 전체를 감싼다. */
export function EntryChangesProvider({ children }: { children: ReactNode }) {
  const [minutes, setMinutes] = useState<ReadonlyMap<number, number>>(new Map());
  const rememberMinutes = useCallback((id: number, value: number) => {
    setMinutes(current => current.get(id) === value ? current : new Map(current).set(id, value));
  }, []);
  const [changesById, setChangesById] = useState<ReadonlyMap<number, Partial<EntryChange>>>(new Map());
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(new Set());
  // 진행 중 guard는 클릭이 연달아 올 때 state 갱신을 기다리지 않고 바로 막아야 해서 ref로도 든다.
  const pendingKeysRef = useRef(new Set<string>());
  const openedEntryIdsRef = useRef(new Set<number>());
  const [bookmarkRevision, setBookmarkRevision] = useState(0);

  const withChanges = useCallback(
    <Entry extends EntryView>(entry: Entry): Entry => {
      const change = changesById.get(entry.id);
      return change ? { ...entry, ...change } : entry;
    },
    [changesById],
  );

  // 바뀐 필드만 모은다. 나머지 필드까지 담으면 나중에 서버가 준 새 값(자동 번역 등)을 예전 값으로 가린다.
  const applyChange = useCallback((entry: EntryView, change: Partial<EntryChange>) => {
    setChangesById((current) => new Map(current).set(entry.id, { ...current.get(entry.id), ...change }));
  }, []);

  const runExclusive = useCallback(async (kind: PendingKind, entryId: number, save: () => Promise<void>): Promise<boolean> => {
    const key = `${kind}:${entryId}`;
    if (pendingKeysRef.current.has(key)) return false;
    pendingKeysRef.current.add(key);
    setPendingKeys(new Set(pendingKeysRef.current));
    try {
      await save();
      return true;
    } finally {
      pendingKeysRef.current.delete(key);
      setPendingKeys(new Set(pendingKeysRef.current));
    }
  }, []);

  const toggleBookmark = useCallback(
    (entry: EntryView) =>
      runExclusive('bookmark', entry.id, async () => {
        const bookmarked = Boolean(withChanges(entry).bookmarkedAt);
        await apiClient.setBookmarked(entry.id, !bookmarked);
        applyChange(entry, { bookmarkedAt: bookmarked ? null : new Date().toISOString() });
        setBookmarkRevision((revision) => revision + 1);
      }),
    [runExclusive, withChanges, applyChange],
  );

  const markOpened = useCallback(
    (entry: EntryView) => {
      if (withChanges(entry).openedAt || openedEntryIdsRef.current.has(entry.id)) return;
      openedEntryIdsRef.current.add(entry.id);
      applyChange(entry, { openedAt: new Date().toISOString() });
      apiClient.markOpened(entry.id).catch(console.error);
    },
    [withChanges, applyChange],
  );

  const translate = useCallback(
    (entry: EntryView) =>
      runExclusive('translation', entry.id, async () => {
        const translation = await apiClient.translateEntry(entry.id);
        applyChange(entry, translation);
      }),
    [runExclusive, applyChange],
  );

  const applyDeadline = useCallback(
    (entry: EntryView, deadline: string) => applyChange(entry, { extra: { ...withChanges(entry).extra, deadline } }),
    [withChanges, applyChange],
  );

  const isPending = useCallback((entryId: number, kind: PendingKind) => pendingKeys.has(`${kind}:${entryId}`), [pendingKeys]);

  const value = useMemo(
    () => ({ minutes, rememberMinutes, withChanges, toggleBookmark, markOpened, translate, applyDeadline, bookmarkRevision, isPending }),
    [minutes, rememberMinutes, withChanges, toggleBookmark, markOpened, translate, applyDeadline, bookmarkRevision, isPending],
  );
  return <EntryChangesContext value={value}>{children}</EntryChangesContext>;
}

/** Entry 읽기 상태를 바꾸고 읽는 동작 모음. */
export function useEntryChanges(): EntryChanges {
  const context = useContext(EntryChangesContext);
  if (!context) throw new Error('EntryChangesProvider 안에서 써야 합니다');
  return context;
}
