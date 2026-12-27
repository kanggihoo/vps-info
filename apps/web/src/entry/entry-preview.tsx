/** 열린 Entry가 없을 때만 목록이 가진 첫 글을 미리 보여 준다. Opened At, Read Cursor와 원문 요청은 발생시키지 않는다. */
import { createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import type { EntryView } from '@trendboda/api-types';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ReadingFormat } from '@/library/reading-format';
import { ColorThemeToggle } from '@/library/theme-toggle';
import { entryText } from './entry-text.ts';
import { CodexResetSource } from './codex-reset-source.tsx';
import { ReadingCopy, StoryHeader, useReadingCopy } from './reading-copy.tsx';
import { Landscape } from '@/library/feed-mark';
import { JobDetails } from '@/jobs/job-details';

/** 현재 표시되는 목록 하나만 데스크톱의 빈 상세 칸을 받는다. */
export const PreviewOutlet = createContext<HTMLElement | null>(null);

/** 제목·요약이나 공고를 미리 보여주고, 상세를 여는 링크는 원래 목록과 같은 동작을 한다. */
export function EntryPreview({ entry, title, job, href, onOpen }: {
  entry?: EntryView; title: string; job?: boolean; href: (id: number) => string; onOpen: (entry: EntryView) => void;
}) {
  const target = useContext(PreviewOutlet);
  const copy = useReadingCopy(target && !job ? entry?.id : undefined);
  if (!target || !entry) return null;
  const text = entryText(entry);
  return createPortal(<div className="h-full overflow-y-auto" key={entry.id}>
    <div className="flex h-16 items-center justify-between border-b px-6 text-caption text-muted-foreground">
      <div className="flex items-center gap-1"><ColorThemeToggle /><ReadingFormat /></div>
      <Button asChild variant="ghost" size="sm">
        <a href={href(entry.id)} onClick={() => onOpen(entry)}>펼쳐 읽기<ArrowRight /></a>
      </Button>
    </div>
    <Landscape feedId={entry.feedId} />
    <article className="reader-article">
      <StoryHeader entry={entry} feedTitle={title} title={text.title} job={job} body={copy} />
      {job ? <JobDetails entry={entry} /> : copy ? <ReadingCopy entry={entry} markdown={copy} /> :
        <p className="reader-summary">{text.summary ?? '펼쳐 읽기에서 상세 정보를 확인하세요.'}</p>}
      {text.source && <CodexResetSource {...text.source} />}
    </article>
  </div>, target);
}
