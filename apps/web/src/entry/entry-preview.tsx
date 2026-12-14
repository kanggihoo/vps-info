/** 열린 Entry가 없을 때만 목록이 가진 첫 글을 미리 보여 준다. Opened At, Read Cursor와 원문 요청은 발생시키지 않는다. */
import { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import type { EntryView } from '@trendboda/api-types';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FeedMark, Landscape } from '@/library/feed-mark';
import { JobDetails } from '@/jobs/job-details';

/** 현재 표시되는 목록 하나만 데스크톱의 빈 상세 칸을 받는다. */
export const PreviewOutlet = createContext<HTMLElement | null>(null);

/** 제목·요약이나 공고를 미리 보여주고, 상세를 여는 링크는 원래 목록과 같은 동작을 한다. */
export function EntryPreview({ entry, title, job, href, onOpen }: {
  entry?: EntryView; title: string; job?: boolean; href: (id: number) => string; onOpen: (entry: EntryView) => void;
}) {
  const target = useContext(PreviewOutlet);
  if (!target || !entry) return null;
  return createPortal(<div className="h-full overflow-y-auto" key={entry.id}>
    <div className="flex h-16 items-center justify-between border-b px-6 text-caption text-muted-foreground">
      미리보기
      <Button asChild variant="ghost" size="sm">
        <a href={href(entry.id)} onClick={() => onOpen(entry)}>펼쳐 읽기<ArrowRight /></a>
      </Button>
    </div>
    <Landscape feedId={entry.feedId} />
    <article className="reader-article">
      <div className="mb-4 flex items-center gap-2 text-caption text-muted-foreground"><FeedMark id={entry.feedId} title={title} />{title}</div>
      <h2 className="mb-5 text-panel-title">{entry.translatedTitle ?? entry.title}</h2>
      {job ? <JobDetails entry={entry} /> :
        <p className="reader-summary border-t pt-5">{entry.translatedSummary ?? entry.summary ?? '펼쳐 읽기에서 상세 정보를 확인하세요.'}</p>}
    </article>
  </div>, target);
}
