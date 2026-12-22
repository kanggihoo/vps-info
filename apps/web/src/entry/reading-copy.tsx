/** 시안의 출처 줄, 날짜, 읽기 시간과 서버에 이미 저장된 글의 본문을 함께 표시한다. */
import { Clock } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { EntryView } from '@trendboda/api-types';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { apiClient } from '@/api-client';
import { describeContestDate, isContest, dueLabel } from '@/jobs/job-dates';
import { getTodayInKorea } from './job-deadline.ts';
import { FeedMark } from '@/library/feed-mark';

const Times = createContext<ReadonlyMap<number, number>>(new Map());
const ReportTime = createContext<((id: number, minutes: number) => void) | undefined>(undefined);

/** 같은 탭의 목록과 본문은 읽기 시간만 공유하고 원문은 보관하지 않는다. */
export function ReadingTimes({ children }: { children: ReactNode }) {
  const [times, setTimes] = useState<ReadonlyMap<number, number>>(new Map());
  const report = useCallback((id: number, value: number) => {
    setTimes(current => current.get(id) === value ? current : new Map(current).set(id, value));
  }, []);
  return <ReportTime value={report}><Times value={times}>{children}</Times></ReportTime>;
}

/** 목록을 그리기 위해 본문을 따로 요청하지 않는다. */
export function useReadingTime(id: number) {
  return useContext(Times).get(id);
}

const dateFormat = new Intl.DateTimeFormat('ko-KR', {
  year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Seoul',
});

/** 등록일이 없는 일부 공모전은 대회·접수 기간을, 그 외에는 발행일 또는 첫 수집일을 표시한다. */
export function readingDate(entry: EntryView) {
  return describeContestDate(entry) ?? dateFormat.format(new Date(entry.publishedAt ?? entry.firstSeenAt));
}

function minutesFor(markdown: string) {
  const text = markdown.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/<[^>]+>/g, '').trim();
  return Math.max(1, Math.ceil(/[가-힣]/.test(text.slice(0, 120)) ? text.length / 470 : text.split(/\s+/).length / 220));
}

/** 원문을 다시 요청하지 않는다. 조회 실패나 저장본 부재 시 기존 요약을 유지한다. */
export function useReadingCopy(id: number | undefined) {
  const rememberMinutes = useContext(ReportTime);
  const [copy, setCopy] = useState<{ id: number; markdown: string }>();
  useEffect(() => {
    if (!id) return;
    const request = new AbortController();
    apiClient.storedBody(id, request.signal).then(({ markdown }) => {
      if (!request.signal.aborted && markdown) {
        setCopy({ id, markdown });
        rememberMinutes?.(id, minutesFor(markdown));
      }
    }).catch((error: unknown) => {
      if (!request.signal.aborted) console.warn('저장본을 읽지 못해 요약을 표시합니다.', error);
    });
    return () => request.abort();
  }, [id, rememberMinutes]);
  return copy && copy.id === id ? copy.markdown : undefined;
}

/** 글의 출처와 형식을 제목 위에 한 줄로 모은다. */
export function StoryHeader({ entry, feedTitle, title, body, job, ranked }: {
  entry: EntryView; feedTitle: string; title: string; body?: string; job?: boolean; ranked?: boolean;
}) {
  const minutes = body && minutesFor(body);
  return <>
    <div className="story-byline">
      <span><FeedMark id={entry.feedId} title={feedTitle} />{feedTitle}</span>
      {job ? <><span>{isContest(entry) ? '공모전' : '채용'}</span>
        <strong className="story-deadline">{dueLabel(entry, getTodayInKorea())}</strong></> : <span>{readingDate(entry)}</span>}
      {!job && (ranked ? <span>{new URL(entry.url).hostname}</span> : minutes ?
        <span><Clock size={15} strokeWidth={1.5} aria-hidden />{minutes}분</span> :
        <span className="text-brand-ink">{entry.summary ? '요약' : '링크'}</span>)}
    </div>
    <h2 className="story-title">{title}</h2>
  </>;
}

/** 자동 표시에서는 원문 HTML과 외부 이미지 요청을 제외한다. 원문 읽기 기능은 기존 Markdown 렌더러를 쓴다. */
export function ReadingCopy({ entry, markdown }: { entry: EntryView; markdown: string }) {
  const text = entry.feedId === 'claude-changelog'
    ? markdown.replace(/\n\n제품\n\n기능\n\n부서\n\n계정 유형\n\n관련 링크\n\n공유\n\n/g, '\n\n')
    : markdown;
  return <div className="prose prose-sm reading-copy">
    <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml disallowedElements={['img']} components={{
      a: ({ children, href }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
    }}>{text}</ReactMarkdown>
  </div>;
}
