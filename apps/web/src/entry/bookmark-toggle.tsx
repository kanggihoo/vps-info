/** 목록 줄의 Bookmark 버튼(DESIGN.md의 Bookmark 토글). 꺼진 별은 줄에 마우스나 포커스가 있을 때만 보이고, hover가 없는 기기에서는 늘 보인다. */
import { Bookmark } from 'lucide-react';
import type { EntryView } from '@trendboda/api-types';
import { Button } from '@/components/ui/button';
import { cn } from 'cn';
import { useEntryChanges } from './entry-changes.tsx';

type BookmarkToggleProps = {
  entry: EntryView;
  /** 저장에 실패하면 `true`, 다시 누르면 `false`로 부른다. 안내는 줄이 그린다. */
  onFailedChange: (failed: boolean) => void;
  className?: string;
};

/** 감싸는 줄에 `group/row`를 달아야 hover와 포커스를 안다. */
export function BookmarkToggle({ entry, onFailedChange, className }: BookmarkToggleProps) {
  const { toggleBookmark } = useEntryChanges();
  const bookmarked = Boolean(entry.bookmarkedAt);
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn(
        'relative z-10 shrink-0 rounded-full max-md:size-11',
        bookmarked
          ? 'text-brand-ink hover:text-brand-ink'
          : 'text-subtle-foreground [@media(hover:hover)]:opacity-0 focus-visible:opacity-100 group-hover/row:opacity-100 group-focus-within/row:opacity-100',
        className,
      )}
      onClick={() => { onFailedChange(false); toggleBookmark(entry).catch(() => onFailedChange(true)); }}
      aria-pressed={bookmarked}
      aria-label={bookmarked ? 'Bookmark 해제' : 'Bookmark'}
    >
      <Bookmark className={cn('size-4', bookmarked && 'fill-current')} strokeWidth={1.5} />
    </Button>
  );
}

/** Bookmark 저장 실패 안내 한 줄. */
export function BookmarkFailure() {
  return <p role="alert" className="mt-1 text-caption text-destructive">Bookmark를 변경하지 못했습니다. 다시 시도하세요.</p>;
}
