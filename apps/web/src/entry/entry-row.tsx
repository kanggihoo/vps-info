/**
 * 읽을거리·모집·Bookmark 목록의 Entry 한 줄. 줄을 누르면 오른쪽에 Entry가 펼쳐진다(ADR-0011). 원문은 펼친 화면의 버튼으로 연다.
 * 제목·Bookmark·요약은 모든 줄이 같고, 메타 줄은 카드 종류(글, 저장소, 모델, 논문, 릴리스, 모집)에 따라 다르다.
 * 번역한 Entry는 번역 제목만 보여 준다.
 */
import { useState } from 'react';
import type { EntryView } from '@trendboda/api-types';
import { cn } from 'cn';
import { FeedMark } from '@/library/feed-mark';
import { BookmarkFailure, BookmarkToggle } from './bookmark-toggle.tsx';
import { useEntryChanges } from './entry-changes.tsx';
import { EntryMeta, EntryTags } from './entry-meta.tsx';
import type { FeedPresentation } from '@/feed/feed-presentation';

type EntryRowProps = {
  entry: EntryView;
  /** Entry가 온 Feed의 표시 값. 메타 줄 모양과 태그 줄 여부를 정한다. */
  presentation: FeedPresentation;
  /** Bookmark 목록처럼 여러 Feed가 섞일 때 보여 줄 Feed 이름. */
  feedTitle?: string;
  /** 줄을 눌렀을 때 갈 화면 해시(이 Entry를 펼친 화면). */
  href: string;
  /** 지금 오른쪽에 펼쳐진 Entry인지. */
  selected: boolean;
  /** Read Cursor가 아직 지나가지 않은 Entry인지. 왼쪽에 점을 찍는다. */
  unread?: boolean;
  /** 이번에 Feed를 열기 전에 이미 지나간 Entry인지. 제목을 줄이고 요약을 감춘다. */
  passed?: boolean;
  /** 줄을 눌러 펼칠 때 부른다. 이미 펼친 Entry를 다시 눌러도 부른다(Stream Feed의 Read Cursor 이동용). */
  onSelect?: (selectedEntry: EntryView) => void;
};

export function EntryRow({ entry: loadedEntry, presentation, feedTitle, href, selected, unread = false, passed = false, onSelect }: EntryRowProps) {
  const { withChanges } = useEntryChanges();
  const entry = withChanges(loadedEntry);
  const [bookmarkFailed, setBookmarkFailed] = useState(false);
  const isRelease = presentation.cardKind === 'release';

  return (
    <article
      className={cn(
        'library-row group/row relative rounded-lg border border-transparent pr-4 pl-5 transition-colors duration-150 ease-out motion-reduce:transition-none',
        passed ? 'py-2' : 'py-3',
        selected ? 'border-brand/40 bg-sidebar-accent' : 'hover:bg-accent',
      )}
    >
      {feedTitle && <div className="mb-2 flex min-w-0 items-center gap-2 text-caption text-muted-foreground">
        <FeedMark id={entry.feedId} title={feedTitle} /><span className="truncate">{feedTitle}</span>
      </div>}
      {unread && (
        <span className={cn('absolute left-1.5 size-1.75 rounded-full bg-brand', passed ? 'top-4' : 'top-5')}>
          <span className="sr-only">안 읽음</span>
        </span>
      )}
      <a
        data-navigation-item={`entry:${entry.id}`}
        className={cn(
          'scroll-my-12 line-clamp-3 outline-none',
          // 줄 전체를 누를 수 있게 링크의 누르는 영역을 줄 크기로 넓힌다. Bookmark와 메타 줄 링크는 그 위에 올린다.
          "after:absolute after:inset-0 after:content-['']",
          'focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset',
          // 긴 저장소 이름(owner/name)은 한 단어라 칸을 넘치지 않게 필요할 때만 중간에서 끊는다.
          'break-words',
          passed ? 'text-body-sm-medium' : 'text-entry-title',
          entry.openedAt && !selected ? 'text-muted-foreground' : 'text-foreground',
        )}
        href={href}
        aria-current={selected ? 'true' : undefined}
        onClick={() => onSelect?.(entry)}
      >
        {entry.translatedTitle ?? entry.title}
      </a>
      {entry.summary && (!passed || isRelease) && (
        // 릴리스는 요약이 곧 변경 사항이라 조금 더 길게 보여 준다.
        <p className={cn('mt-1 text-body-sm text-muted-foreground', passed ? 'line-clamp-1' : isRelease ? 'line-clamp-4' : 'line-clamp-2')}>{entry.summary}</p>
      )}
      <div className="mt-1 flex items-end gap-2">
        <div className="flex min-h-5 min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5 text-caption text-muted-foreground">
          <EntryMeta entry={entry} cardKind={presentation.cardKind} />
        </div>
        <BookmarkToggle entry={entry} onFailedChange={setBookmarkFailed} className="-my-1.5 -mr-2 max-md:-my-3" />
      </div>
      {presentation.showTags && !passed && <EntryTags entry={entry} />}
      {bookmarkFailed && <BookmarkFailure />}
    </article>
  );
}
