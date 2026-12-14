/**
 * Feed 하나의 채팅형 타임라인(Q40). 오래된 Entry가 위, 새 Entry가 아래다.
 *
 * 열면 Read Cursor 바로 다음(첫 안 읽음)에서 시작하고, 그 위에 "여기부터 새 글" 구분선을 둔다.
 * 위로 끝까지 올리면 더 오래된 Entry를, 아래로 끝까지 내리면 더 새로운 Entry를 불러온다.
 *
 * Read Cursor는 Entry가 화면 위쪽 밖으로 나가거나, 그 Entry를 펼칠 때 움직인다(GLOSSARY.md).
 * 마지막 화면의 Entry는 스크롤만으로 지나갈 수 없으므로 목록 머리의 `모두 읽음`으로 커서를 끝까지 옮긴다(ADR-0021).
 *
 * 다른 Feed View에 다녀오면 React `Activity`가 이 화면을 그대로 되살린다. 그래서 처음 불러오기는 한 번만 하고, 구분선과 줄 모양을 다시 계산하지 않는다.
 */
import { AlignLeft, ArrowUpDown, CheckCheck } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { EntryView, FeedSummary } from '@trendboda/api-types';
import { Button } from '@/components/ui/button';
import { apiClient } from '@/api-client';
import { EntryPreview } from '@/entry/entry-preview';
import { EntryRow } from '@/entry/entry-row';
import type { EntrySelection, EntrySelectionProps } from '@/entry/entry-selection';
import { getFeedPresentation } from './feed-presentation.ts';
import { Kbd } from '@/components/ui/kbd';
import { EmptyMessage, EntryListSkeleton, LoadError } from '@/load-states';
import { ToolbarButton } from '@/toolbar-button';
import { useReadCursorTracker } from './use-read-cursor-tracker.ts';

/** 커서 위쪽에 맥락으로 보여 줄 이미 읽은 Entry 수. */
const CONTEXT_ENTRY_COUNT = 10;
/** 한 번에 불러오는 Entry 수. */
const PAGE_SIZE = 50;

const nextRunFormatter = new Intl.DateTimeFormat('ko', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

type FeedTimelineProps = EntrySelectionProps & {
  feed: FeedSummary;
  /** 목록 머리의 제목. Feed Group에 든 Feed면 Group 이름이다. */
  title?: string;
  /** 목록 머리 아래에 둘 변형 선택 줄(Feed Group). */
  groupBar?: ReactNode;
  onReadCursorSaved: () => void;
  onResolveSelection?: (selection: EntrySelection) => void;
};

/** 다음 렌더 직후에 할 스크롤 동작. */
type PendingScroll = { kind: 'to-divider' } | { kind: 'to-bottom' } | { kind: 'keep-position-after-prepend'; previousScrollHeight: number };

export function FeedTimeline({ feed, title = feed.title, groupBar, onReadCursorSaved, selectedEntryId, makeEntryHref, onSelectEntry, onResolveSelection }: FeedTimelineProps) {
  const presentation = getFeedPresentation(feed.id, feed.group);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  // 화면을 연 순간의 커서를 기준으로 삼는다. 읽는 동안 Feed 목록이 갱신돼도 구분선 위치는 바뀌지 않는다.
  const [openedCursorEntryId, setOpenedCursorEntryId] = useState(feed.readCursorEntryId ?? 0);
  const [entries, setEntries] = useState<EntryView[] | undefined>();
  const [firstUnreadEntryId, setFirstUnreadEntryId] = useState<number | undefined>();
  const [hasOlder, setHasOlder] = useState(false);
  const [hasNewer, setHasNewer] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  /** 처음 불러오기를 다시 시도할 때 올려서 아래 effect를 다시 돌린다. */
  const [loadAttempt, setLoadAttempt] = useState(0);
  const loadedAttemptRef = useRef<number | undefined>(undefined);
  /** 선택 시 지나간 글까지 모두 요약을 표시한다. */
  const [summariesExpanded, setSummariesExpanded] = useState(false);
  const [newest, setNewest] = useState(false);
  const ordered = useMemo(() => newest ? entries?.toReversed() : entries, [newest, entries]);
  const resolve = useEffectEvent((selection: EntrySelection) => onResolveSelection?.(selection));
  useEffect(() => {
    if (!ordered || !selectedEntryId) return;
    const index = ordered.findIndex(entry => entry.id === selectedEntryId);
    if (index >= 0) resolve({ entry: ordered[index], position: { index: index + 1, total: ordered.length } });
  }, [ordered, selectedEntryId]);
  const pendingScrollRef = useRef<PendingScroll | undefined>(undefined);
  const loadingRef = useRef(false);
  /** 목록을 통째로 바꿀 때마다 커진다. 그전에 보낸 이전·다음 페이지 요청의 늦은 응답을 버리는 데 쓴다. */
  const listVersionRef = useRef(0);
  const { trackPassedEntries, jumpTo } = useReadCursorTracker(feed.id, scrollAreaRef, openedCursorEntryId, onReadCursorSaved);

  // 시간순은 커서에서, 최신순은 Feed의 실제 마지막 페이지에서 시작한다.
  useEffect(() => {
    if (loadedAttemptRef.current === loadAttempt) return;
    const version = listVersionRef.current;
    const olderRequest = newest && feed.latestEntryId
      ? apiClient.listEntriesBefore(feed.id, feed.latestEntryId + 1, PAGE_SIZE)
      : openedCursorEntryId > 0 ? apiClient.listEntriesBefore(feed.id, openedCursorEntryId + 1, CONTEXT_ENTRY_COUNT) : Promise.resolve([]);
    const newerRequest = newest ? Promise.resolve([]) : apiClient.listEntriesAfter(feed.id, openedCursorEntryId, PAGE_SIZE);
    Promise.all([olderRequest, newerRequest])
      .then(([older, newer]) => {
        if (version !== listVersionRef.current) return;
        loadedAttemptRef.current = loadAttempt;
        setLoadFailed(false);
        setEntries([...older, ...newer]);
        setFirstUnreadEntryId(newer[0]?.id);
        setHasOlder(older.length === (newest ? PAGE_SIZE : CONTEXT_ENTRY_COUNT));
        setHasNewer(newer.length === PAGE_SIZE);
        pendingScrollRef.current = newest ? undefined : newer.length > 0 ? { kind: 'to-divider' } : { kind: 'to-bottom' };
      })
      .catch((error: unknown) => {
        if (version !== listVersionRef.current) return;
        console.error(error);
        setLoadFailed(true);
      });
  }, [feed.id, feed.latestEntryId, openedCursorEntryId, loadAttempt, newest]);

  // 렌더 직후: 예약된 스크롤을 적용한다.
  useLayoutEffect(() => {
    const scrollArea = scrollAreaRef.current;
    const pendingScroll = pendingScrollRef.current;
    pendingScrollRef.current = undefined;
    if (scrollArea && pendingScroll) {
      const chosen = scrollArea.querySelector<HTMLElement>('[aria-current=true]');
      if (chosen && pendingScroll.kind !== 'keep-position-after-prepend') {
        chosen.closest('[data-entry-id]')?.scrollIntoView({ block: 'nearest' });
        return;
      }
      if (pendingScroll.kind === 'to-divider') {
        // 남은 글이 짧아도 상위 패널과 헤더까지 스크롤하지 않는다.
        const divider = scrollArea.querySelector('[data-unread-divider]');
        if (divider) scrollArea.scrollTop += divider.getBoundingClientRect().top - scrollArea.getBoundingClientRect().top;
      }
      if (pendingScroll.kind === 'to-bottom') scrollArea.scrollTop = scrollArea.scrollHeight;
      if (pendingScroll.kind === 'keep-position-after-prepend')
        scrollArea.scrollTop += scrollArea.scrollHeight - pendingScroll.previousScrollHeight;
    }
  }, [entries]);

  const loadOlder = useCallback(async () => {
    if (loadingRef.current || !entries?.length) return;
    loadingRef.current = true;
    const listVersion = listVersionRef.current;
    try {
      const older = await apiClient.listEntriesBefore(feed.id, entries[0].id, PAGE_SIZE);
      if (listVersion !== listVersionRef.current) return;
      if (!newest) pendingScrollRef.current = { kind: 'keep-position-after-prepend', previousScrollHeight: scrollAreaRef.current?.scrollHeight ?? 0 };
      setEntries((current) => [...older, ...(current ?? [])]);
      setHasOlder(older.length === PAGE_SIZE);
    } catch (error) {
      console.error(error);
      if (listVersion === listVersionRef.current) setLoadFailed(true);
    } finally {
      loadingRef.current = false;
    }
  }, [entries, feed.id, newest]);

  const loadNewer = useCallback(async () => {
    if (loadingRef.current || !entries?.length) return;
    loadingRef.current = true;
    const listVersion = listVersionRef.current;
    try {
      const newer = await apiClient.listEntriesAfter(feed.id, entries[entries.length - 1].id, PAGE_SIZE);
      if (listVersion !== listVersionRef.current) return;
      setEntries((current) => [...(current ?? []), ...newer]);
      setHasNewer(newer.length === PAGE_SIZE);
    } catch (error) {
      console.error(error);
      if (listVersion === listVersionRef.current) setLoadFailed(true);
    } finally {
      loadingRef.current = false;
    }
  }, [entries, feed.id]);

  /** `모두 읽음` 버튼: 커서를 마지막 Entry로 옮기고 맨 아래를 보여 준다. */
  const markAllRead = async () => {
    if (!feed.latestEntryId) return;
    jumpTo(feed.latestEntryId);
    const latest = await apiClient.listEntriesBefore(feed.id, feed.latestEntryId + 1, PAGE_SIZE);
    listVersionRef.current += 1;
    pendingScrollRef.current = { kind: 'to-bottom' };
    setNewest(false);
    setEntries(latest);
    setFirstUnreadEntryId(undefined);
    setHasOlder(latest.length === PAGE_SIZE);
    setHasNewer(false);
  };

  const nextRun = <span className="font-mono tabular-nums">{nextRunFormatter.format(new Date(feed.nextRunAt))}</span>;
  const readCursorEntryId = feed.readCursorEntryId ?? 0;
  const previewEntry = newest ? ordered?.[0] : entries?.find(item => item.id === firstUnreadEntryId) ?? entries?.at(-1);
  const changeOrder = () => {
    pendingScrollRef.current = undefined;
    listVersionRef.current += 1;
    setEntries(undefined);
    setLoadAttempt(attempt => attempt + 1);
    setOpenedCursorEntryId(feed.readCursorEntryId ?? 0);
    setNewest(!newest);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <EntryPreview entry={previewEntry} title={feed.title} job={presentation.cardKind === 'job'} href={makeEntryHref}
        onOpen={entry => { jumpTo(entry.id); onSelectEntry({ entry }); }} />
      <header className="story-head">
        <h2 className="truncate" title={title}>{title}</h2>
        <span title="현재 불러온 글 수">{entries?.length}</span>
        <Button className="order ml-auto" variant="ghost" disabled={!entries} onClick={changeOrder}><ArrowUpDown />{newest ? '최신순' : '오래된 순'}</Button>
        <ToolbarButton label={summariesExpanded ? '요약 접기' : '요약 펼치기'} pressed={summariesExpanded} onClick={() => setSummariesExpanded(!summariesExpanded)}>
          <AlignLeft />
        </ToolbarButton>
        {feed.unreadCount > 0 && <Button variant="ghost" size="icon-sm" title="모두 읽음" aria-label="모두 읽음" onClick={() => { markAllRead().catch(() => setLoadFailed(true)); }}>
          <CheckCheck strokeWidth={1.5} aria-hidden />
        </Button>}
      </header>
      {groupBar}
      {loadFailed ? (
        <LoadError message="Entry를 불러오지 못했습니다." onRetry={() => { listVersionRef.current += 1; setLoadFailed(false); setEntries(undefined); setLoadAttempt((attempt) => attempt + 1); }} />
      ) : !entries ? (
        <EntryListSkeleton />
      ) : entries.length === 0 ? (
        <EmptyMessage>아직 수집된 Entry가 없습니다. 다음 수집은 {nextRun}입니다.</EmptyMessage>
      ) : (
        // 위에 이전 Entry를 붙일 때 스크롤 위치는 keep-position-after-prepend가 직접 맞춘다.
        // 브라우저의 스크롤 앵커링(overflow-anchor)까지 켜 두면 두 번 보정되어 화면이 아래로 튄다.
        <div className="story-list min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none]" ref={scrollAreaRef} onScroll={newest ? undefined : trackPassedEntries}>
          {!newest && hasOlder && <LoadTrigger scrollAreaRef={scrollAreaRef} onVisible={loadOlder} />}
          {ordered?.map((entry) => (
            <div key={entry.id} data-entry-id={entry.id}>
              {!newest && entry.id === firstUnreadEntryId && (
                <div
                  data-unread-divider
                  className="h-0 overflow-hidden"
                >
                  여기부터 새 글
                </div>
              )}
              <EntryRow
                entry={entry}
                presentation={presentation}
                feedTitle={feed.title}
                href={makeEntryHref(entry.id)}
                selected={entry.id === selectedEntryId}
                preview={!selectedEntryId && entry.id === previewEntry?.id}
                expanded={summariesExpanded}
                unread={entry.id > readCursorEntryId}
                passed={entry.id <= openedCursorEntryId && !summariesExpanded}
                onSelect={(selectedEntry) => {
                  // 아래 Entry를 펼쳤다면 위 Entry는 이미 훑었다(GLOSSARY.md의 Read Cursor).
                  jumpTo(selectedEntry.id);
                  onSelectEntry({ entry: selectedEntry });
                }}
              />
            </div>
          ))}
          {!newest && !hasNewer && <p className="sr-only">마지막 Entry입니다. 다음 수집은 {nextRun}입니다.</p>}
          {(newest ? hasOlder : hasNewer) && <LoadTrigger key={String(newest)} scrollAreaRef={scrollAreaRef} onVisible={newest ? loadOlder : loadNewer} />}
        </div>
      )}
      <footer className="story-hint"><Kbd>J</Kbd>다음 글<Kbd>K</Kbd>이전 글<Kbd>B</Kbd>북마크</footer>
    </div>
  );
}

/** 스크롤 영역 끝에 두는 보이지 않는 표식. 화면에 들어오면 다음 페이지를 불러온다. */
function LoadTrigger({ scrollAreaRef, onVisible }: { scrollAreaRef: React.RefObject<HTMLDivElement | null>; onVisible: () => Promise<void> }) {
  const triggerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(([observation]) => {
      if (observation.isIntersecting) void onVisible();
    }, {
      root: scrollAreaRef.current,
      rootMargin: '200px',
    });
    if (triggerRef.current) observer.observe(triggerRef.current);
    return () => observer.disconnect();
  }, [onVisible, scrollAreaRef]);
  return <div ref={triggerRef} className="h-px" />;
}
