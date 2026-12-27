/**
 * 읽을거리·모집·Bookmark 목록의 Entry 한 줄. 줄을 누르면 오른쪽에 Entry가 펼쳐진다(ADR-0011). 원문은 펼친 화면의 버튼으로 연다.
 * 제목·Bookmark·요약은 모든 줄이 같고, 메타 줄은 카드 종류(글, 저장소, 모델, 논문, 릴리스, 모집)에 따라 다르다.
 * 번역한 Entry는 번역 제목만 보여 준다.
 */
import { Clock } from 'lucide-react';
import { useState } from 'react';
import type { EntryView } from '@trendboda/api-types';
import { entryText } from './entry-text.ts';
import { readingDate, useReadingTime } from './reading-copy.tsx';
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
  /** 목록에서 본문 일부와 추가 정보를 펼칠 때 쓴다. */
  expanded?: boolean;
  preview?: boolean;
  /** 줄을 눌러 펼칠 때 부른다. 이미 펼친 Entry를 다시 눌러도 부른다(Standard Feed의 Read Cursor 이동용). */
  onSelect?: (selectedEntry: EntryView) => void;
};

export function EntryRow({ entry: loadedEntry, presentation, feedTitle, href, selected, unread = false, passed = false, expanded = false, preview, onSelect }: EntryRowProps) {
  const { withChanges } = useEntryChanges();
  const duration = useReadingTime(loadedEntry.id);
  const entry = withChanges(loadedEntry);
  const [bookmarkFailed, setBookmarkFailed] = useState(false);
  const text = entryText(entry);
  const release = presentation.cardKind === 'release';
  const showSummary = expanded || release;
  const details = presentation.cardKind !== 'article' && !release;
  return <article className="library-row story-row group/row" data-current={selected || preview}>
    <div className="story-source">
      <FeedMark id={entry.feedId} title={feedTitle ?? entry.feedId} />
      <span className="truncate">{feedTitle ?? entry.feedId}</span>
      <span className="ml-auto flex items-center gap-1">
        <BookmarkToggle entry={entry} onFailedChange={setBookmarkFailed} className="story-bookmark" />
        {unread && <span className="new-point"><span className="sr-only">안 읽음</span></span>}
      </span>
    </div>
    <a data-navigation-item={`entry:${entry.id}`} className="story-link" href={href}
      aria-current={selected ? 'true' : undefined} onClick={() => onSelect?.(entry)}>
      {text.title}
    </a>
    {entry.summary && showSummary && <p className="line-clamp-2 text-body-sm text-muted-foreground">{text.summary}</p>}
    <div className="story-date">
      {duration ? <><Clock aria-hidden size={14} strokeWidth={1.5} />{duration}분</> : entry.summary ? '요약' : '링크'}
      <span>·</span><span>{readingDate(entry)}</span>
    </div>
    {(details || expanded) && <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
      <EntryMeta entry={entry} cardKind={presentation.cardKind} />
    </div>}
    {presentation.showTags && !passed && <EntryTags entry={entry} />}
    {bookmarkFailed && <BookmarkFailure />}
  </article>;
}
