/**
 * 오른쪽에 펼친 Entry(ADR-0011). 제목·메타·요약을 보여 주고, 도구줄에서 Bookmark·원문 읽기·번역·대화·원문 열기를 한다.
 * 대화(ADR-0015)는 본문 아래에 열리고, 닫아도 이 Entry를 보는 동안은 내용이 남는다.
 *
 * 펼치면 Opened At을 기록한다(GLOSSARY.md). 원문 읽기는 서버의 저장본을 우선 사용한다(ADR-0023). 화면은 받은 본문을 보관하지 않는다.
 * Entry가 바뀌면 부모가 `key`로 새로 만들므로 읽기 모드·번역 표시·진행 중인 요청이 모두 초기화된다.
 */
import { ArrowLeft, BookOpenText, Bot, Check, ChevronDown, ChevronUp, Copy, ExternalLink, Languages, RefreshCw, Star, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { EntryView, FeedSummary, ReaderFailureReason, ReaderView, TranslationFailureReason } from '@trendboda/api-types';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from 'cn';
import { ApiError, apiClient } from '@/api-client';
import { entryText } from './entry-text.ts';
import { CodexResetSource } from './codex-reset-source.tsx';
import { EntryConversation } from './entry-conversation.tsx';
import { useEntryChanges } from './entry-changes.tsx';
import { buildClipboardMarkdown } from './entry-clipboard.ts';
import { EntryMeta, EntryTags } from './entry-meta.tsx';
import type { EntrySelection } from './entry-selection.ts';
import { EmptyMessage, LoadError } from '@/load-states';
import { RankMetricsTable } from '@/rank/rank-metrics-table';
import { RankMovementMark } from '@/rank/rank-movement-mark';
import { feedViewOfId } from '@/feed/feed-view';
import { getFeedPresentation, READER_UNAVAILABLE_MESSAGE } from '@/feed/feed-presentation';
import { ReaderMarkdown } from './reader-markdown.tsx';
import { ToolbarButton } from '@/toolbar-button';
import type { LlmChoice } from '@/hooks/use-llm-choice';
import { VIEW_ICONS } from '@/feed/feed-view-switcher';
import { ColorThemeToggle } from '@/library/theme-toggle';
import { ReadingCopy, StoryHeader, useReadingCopy } from './reading-copy.tsx';
import { Landscape } from '@/library/feed-mark';
import { ReadingFormat } from '@/library/reading-format';
import { JobDetails } from '@/jobs/job-details';

/** 원문 읽기 실패 이유별 안내. */
const READER_FAILURE_MESSAGES: Record<ReaderFailureReason, string> = {
  'upstream-status': '원문 사이트가 요청을 거절했습니다.',
  timeout: '원문 사이트가 15초 안에 응답하지 않았습니다.',
  'too-large': '원문 페이지가 너무 큽니다.',
  'not-html': '원문이 웹 페이지가 아닙니다(PDF 등).',
  unreachable: '원문 사이트에 연결하지 못했습니다.',
  encoding: '원문 페이지의 압축을 풀지 못했습니다.',
  empty: '원문에서 본문을 찾지 못했습니다.',
};

/** 번역 실패 이유별 안내. */
const TRANSLATION_FAILURE_MESSAGES: Record<TranslationFailureReason, string> = {
  'translation-disabled': '서버에 DeepL 키가 없어 번역할 수 없습니다.',
  'translation-auth': 'DeepL이 키를 거부했습니다. 서버의 DEEPL_API_KEY를 확인하세요.',
  'translation-quota': '이번 달 DeepL 번역 한도를 다 썼습니다.',
  'translation-busy': 'DeepL에 요청이 몰렸습니다. 잠시 뒤 다시 누르세요.',
  'translation-failed': '번역하지 못했습니다. 다시 누르세요.',
};

type ReaderState =
  | { status: 'off' }
  | { status: 'loading' }
  | { status: 'loaded'; view: ReaderView; refreshing?: boolean; refreshError?: string }
  | { status: 'failed'; reason: ReaderFailureReason | undefined };

type EntryPanelProps = {
  entryId: number;
  /** 목록에서 골랐으면 목록이 가진 Entry. 화면 주소로 바로 열었으면 없고, 그때는 서버에서 받는다. */
  selection: EntrySelection | undefined;
  /** Feed 이름·카드 종류·읽기 버튼 여부를 정하려고 쓴다. */
  feeds: FeedSummary[];
  /** 펼친 화면을 닫는다. */
  onClose: () => void;
  /** 목록에 보이는 순서에서 다음(1)·이전(-1) Entry를 연다. */
  onStep: (step: 1 | -1) => void;
  /** 사이드바에서 고른 대화 엔진·모델. 쓸 수 있는 엔진이 없으면 `undefined`. */
  llmChoice: LlmChoice | undefined;
  /** 고른 엔진·모델의 화면 이름(`Claude · Sonnet`). */
  llmChoiceTitle: string;
};

export function EntryPanel({ entryId, selection, feeds, onClose, onStep, llmChoice, llmChoiceTitle }: EntryPanelProps) {
  const { withChanges, toggleBookmark, markOpened, translate, applyDeadline, markContentReady, isPending } = useEntryChanges();
  const [loadedEntry, setLoadedEntry] = useState<EntryView | undefined>(selection?.entry);
  const [loadedFeedTitle, setLoadedFeedTitle] = useState<string | undefined>();
  const [loadState, setLoadState] = useState<'loading' | 'loaded' | 'not-found' | 'failed'>(selection ? 'loaded' : 'loading');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [reader, setReader] = useState<ReaderState>({ status: 'off' });
  const readerRequestRef = useRef<AbortController | undefined>(undefined);
  const [showTranslation, setShowTranslation] = useState(() => Boolean(selection && withChanges(selection.entry).translatedTitle));
  const [translationFailure, setTranslationFailure] = useState<TranslationFailureReason | undefined>();
  const [actionFailure, setActionFailure] = useState<string>();
  const copyingRef = useRef(false);
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** 대화를 한 번이라도 열었는지와 지금 보이는지. 닫아도 대화 내용을 잃지 않게 한 번 연 뒤로는 숨기기만 한다. */
  const [conversationMounted, setConversationMounted] = useState(false);
  const [conversationOpen, setConversationOpen] = useState(false);
  const conversationRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (conversationOpen) conversationRef.current?.scrollIntoView({ block: 'nearest' });
  }, [conversationOpen]);

  // 화면 주소로 바로 열었으면 Entry를 받는다.
  useEffect(() => {
    if (selection) return;
    apiClient
      .getEntry(entryId)
      .then((fetchedEntry) => {
        setLoadedEntry(fetchedEntry);
        setLoadedFeedTitle(fetchedEntry.feedTitle);
        setShowTranslation(Boolean(fetchedEntry.translatedTitle));
        setLoadState('loaded');
      })
      .catch((error: unknown) => {
        console.error(error);
        setLoadState(error instanceof ApiError && error.status === 404 ? 'not-found' : 'failed');
      });
  }, [entryId, selection, loadAttempt]);

  // 다른 Entry로 옮기면(이 컴포넌트가 사라지면) 늦게 오는 원문 읽기 응답을 버린다.
  useEffect(
    () => () => {
      readerRequestRef.current?.abort();
      clearTimeout(copiedTimerRef.current);
    },
    [],
  );

  const entry = loadedEntry && withChanges(loadedEntry);
  const [preferSummary, setPreferSummary] = useState(false);
  const stored = useReadingCopy(entry?.id);
  const copy = reader.status === 'off' && !preferSummary && !showTranslation ? stored : undefined;

  // 펼친 Entry는 연 것이다(Opened At). 이미 연 Entry는 markOpened가 다시 보내지 않는다.
  useEffect(() => {
    if (entry) markOpened(entry);
  }, [entry, markOpened]);

  if (loadState === 'failed') return <LoadError message="Entry를 불러오지 못했습니다." onRetry={() => { setLoadState('loading'); setLoadAttempt((attempt) => attempt + 1); }} />;
  if (loadState === 'not-found') return <EmptyMessage>없는 Entry입니다. 목록에서 다른 Entry를 고르세요.</EmptyMessage>;
  if (!entry) return <PanelSkeleton />;

  const feed = feeds.find((candidate) => candidate.id === entry.feedId);
  const { cardKind, readerAvailable, showTags, changeMetricKey } = getFeedPresentation(entry.feedId, feed?.group);
  const bookmarked = Boolean(entry.bookmarkedAt);
  const translated = showTranslation && entry.translatedTitle !== null;
  const rank = selection?.rank;
  const position = rank?.position ?? selection?.position;
  const hasNext = !position || position.index < position.total;
  const reading = !rank && feedViewOfId(entry.feedId, feeds) === 'reading';

  const BookmarkIcon = rank ? Star : VIEW_ICONS.bookmarks;
  const bookmarking = isPending(entry.id, 'bookmark');
  const translating = isPending(entry.id, 'translation');

  const changeBookmark = async () => {
    setActionFailure(undefined);
    try {
      await toggleBookmark(entry);
    } catch {
      setActionFailure('Bookmark를 변경하지 못했습니다. 다시 시도하세요.');
    }
  };

  const requestOriginal = () => {
    const refresh = reader.status === 'loaded';
    const request = new AbortController();
    readerRequestRef.current = request;
    setReader(refresh ? { status: 'loaded', view: reader.view, refreshing: true } : { status: 'loading' });
    apiClient
      .readOriginal(entry.id, { signal: request.signal, refresh })
      .then((view) => {
        if (request.signal.aborted) return;
        setReader({ status: 'loaded', view });
        markContentReady(entry);
        // 서버가 마감일을 Entry에 저장했으니 목록 줄에도 바로 보이게 한다.
        if (view.deadline) applyDeadline(entry, view.deadline);
      })
      .catch((error: unknown) => {
        if (request.signal.aborted) return;
        console.error(error);
        const reason = error instanceof ApiError ? (error.reason as ReaderFailureReason | undefined) : undefined;
        if (refresh) {
          setReader({ ...reader, refreshing: false, refreshError: reason ? READER_FAILURE_MESSAGES[reason] : '다시 불러오지 못했습니다.' });
        } else {
          setReader({ status: 'failed', reason });
        }
      });
  };

  const toggleReader = () => {
    if (reader.status === 'off') return requestOriginal();
    readerRequestRef.current?.abort();
    setReader({ status: 'off' });
  };

  /** 번역이 있으면 원문과 번역 사이를 오가고, 없으면 번역한다. */
  const toggleTranslation = () => {
    if (translating) return;
    setTranslationFailure(undefined);
    if (entry.translatedTitle !== null) {
      setShowTranslation((current) => !current);
      return;
    }
    translate(entry)
      .then((translated) => { if (translated) setShowTranslation(true); })
      .catch((error: unknown) => {
        console.error(error);
        const reason = error instanceof ApiError ? (error.reason as TranslationFailureReason | undefined) : undefined;
        setTranslationFailure(reason ?? 'translation-failed');
      });
  };

  const toggleConversation = () => {
    setConversationMounted(true);
    setConversationOpen((current) => !current);
  };

  /** 대화의 첫 질문에 넣을 원문 본문. 원문 읽기로 받아 둔 것이 있으면 다시 받지 않는다. */
  const loadOriginal = async (): Promise<string | null> => {
    if (reader.status === 'loaded') return reader.view.markdown;
    if (!readerAvailable) return null;
    try {
      const view = await apiClient.readOriginal(entry.id);
      markContentReady(entry);
      return view.markdown;
    } catch (error) {
      console.error(error);
      return null;
    }
  };

  const { title, originalTitle, summary, source } = entryText(entry, translated);

  /** 화면에 보이는 내용을 복사한다. 원문 읽기 결과가 떠 있으면 본문 Markdown, 아니면 요약. */
  const copyContent = async () => {
    if (copyingRef.current) return;
    copyingRef.current = true;
    setActionFailure(undefined);
    const view = reader.status === 'loaded' ? reader.view : undefined;
    const text = buildClipboardMarkdown({
      title, originalTitle,
      url: entry.url,
      feedTitle: feed?.title ?? loadedFeedTitle ?? entry.feedId,
      author: entry.author,
      publishedAt: entry.publishedAt,
      deadline: view?.deadline,
      body: view?.markdown ?? copy ?? (source?.links.length
        ? [summary, ...source.links.map(({ href }) => href)].join('\n\n') : summary),
      clippedAt: new Date(),
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      setActionFailure('복사하지 못했습니다. 클립보드 권한을 확인하고 다시 시도하세요.');
    } finally {
      copyingRef.current = false;
    }
  };

  const externalLink = (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full max-md:size-11 data-[shortcut-active=true]:bg-accent" asChild>
          <a data-tool-code="KeyO" aria-keyshortcuts="O" href={entry.url} target="_blank" rel="noopener noreferrer" aria-label="원문 열기">
            {reading && <span className="external-label">원문 열기</span>}
            <ExternalLink strokeWidth={1.5} />
          </a>
        </Button>
      </TooltipTrigger>
      <TooltipContent className="flex items-center gap-2">원문 열기 <Kbd className="text-caption">O</Kbd></TooltipContent>
    </Tooltip>
  );
  const articleTools = (
    <>
      <ToolbarButton
        shortcut="R"
        label={reader.status === 'off' ? '원문 읽기' : '요약으로 돌아가기'}
        unavailableReason={readerAvailable ? undefined : READER_UNAVAILABLE_MESSAGE}
        pressed={reader.status !== 'off'}
        onClick={() => { setPreferSummary(true); toggleReader(); }}
      >
        <BookOpenText />
      </ToolbarButton>
      <ToolbarButton shortcut="C" label={copied ? '복사됨' : reader.status === 'loaded' || copy ? '본문 복사' : '복사'} onClick={() => { void copyContent(); }}>
        {copied ? <Check /> : <Copy />}
      </ToolbarButton>
      <ToolbarButton
        shortcut="T"
        label={translating ? '번역 중' : translated ? '원문 보기' : entry.translatedTitle !== null ? '번역 보기' : '한국어로 번역'}
        pressed={translated}
        disabled={translating}
        onClick={toggleTranslation}
      >
        <Languages className={cn(translating && 'animate-pulse motion-reduce:animate-none')} />
      </ToolbarButton>
      <ToolbarButton shortcut="D" label={conversationOpen ? '대화 닫기' : '이 Entry에 대해 묻기'} pressed={conversationOpen} onClick={toggleConversation}>
        <Bot />
      </ToolbarButton>
    </>
  );

  return (
    <div className="entry-detail flex h-full min-h-0 flex-col bg-background">
      <div className="reader-tools flex items-center gap-1 border-b px-2 py-2 lg:px-4" data-reading={reading}>
        <ToolbarButton label="목록으로" className="lg:hidden" onClick={onClose}>
          <ArrowLeft />
        </ToolbarButton>
        <div className="reader-steps">
          <ToolbarButton label="이전 Entry" keyHint="K" onClick={() => onStep(-1)}><ChevronUp className="-rotate-90" /></ToolbarButton>
          {position && <span className="reader-position">
            {position.index} / {position.total}
          </span>}
          <ToolbarButton label="다음 Entry" keyHint="J" onClick={() => onStep(1)}><ChevronDown className="-rotate-90" /></ToolbarButton>
        </div>
        <div className="ml-auto flex items-center gap-1">
          <ColorThemeToggle />
          <ReadingFormat /><span className="reader-rule" />
          <ToolbarButton shortcut="B" disabled={bookmarking} label={bookmarked ? 'Bookmark 해제' : 'Bookmark'} pressed={bookmarked} onClick={() => { void changeBookmark(); }} className={cn(bookmarked && 'text-brand-ink hover:text-brand-ink')}>
            <BookmarkIcon className={cn(bookmarked && 'fill-current')} />
          </ToolbarButton>
        </div>
        <div className="reader-actions">
          {externalLink}
          {reading && articleTools}
        </div>
        <ToolbarButton label="닫기" keyHint="Esc" className="reader-close hidden lg:inline-flex" onClick={onClose}>
          <X />
        </ToolbarButton>
      </div>

      <output aria-live="polite" aria-atomic="true" className={cn('px-4 text-caption text-muted-foreground', copied ? 'py-1' : 'sr-only')}>
        {copied ? '복사됨' : bookmarking ? 'Bookmark를 저장하는 중입니다.' : ''}
      </output>
      {actionFailure && <p role="alert" className="px-4 py-1 text-caption text-destructive">{actionFailure}</p>}
      <div className="reader-scroll min-h-0 flex-1 overflow-y-auto" onScroll={event => {
        const area = event.currentTarget;
        area.parentElement?.style.setProperty('--progress', String(area.scrollTop / Math.max(1, area.scrollHeight - area.clientHeight)));
      }}>
        <Landscape feedId={entry.feedId} />
        <article className="reader-article">
          <StoryHeader entry={entry} feedTitle={feed?.title ?? loadedFeedTitle ?? entry.feedId}
            title={title}
            body={reader.status === 'loaded' ? reader.view.markdown : copy} job={cardKind === 'job'} ranked={Boolean(rank)} />
          {rank && (
            <div className="mb-3 flex items-center gap-2 text-caption text-muted-foreground">
              <span>
                <span className="font-mono text-entry-title tabular-nums text-foreground">{rank.rankedEntry.rank}</span>위
              </span>
              <RankMovementMark rankedEntry={rank.rankedEntry} />
            </div>
          )}
          {originalTitle && <p className="mt-1 text-body-sm break-words text-muted-foreground">{originalTitle}</p>}
          {cardKind !== 'job' && cardKind !== 'article' && <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted-foreground">
            <EntryMeta entry={entry} cardKind={cardKind} />
          </div>}
          {cardKind === 'job' ? <JobDetails entry={entry} /> : showTags && <EntryTags entry={entry} />}
          {translationFailure && (
            <p role="alert" className="mt-3 text-caption text-destructive">
              {TRANSLATION_FAILURE_MESSAGES[translationFailure]}
            </p>
          )}
          {rank ? <RankMetricsTable rank={rank} changeMetricKey={changeMetricKey} /> : null}
          {rank && <div className="mt-5" />}
          {copy ? <ReadingCopy entry={entry} markdown={copy} /> : <>

          {reader.status === 'off' ? (
            <>
              {entry.contentStatus === 'failed' && (
                <p className="mb-3 text-caption text-destructive">원문 가져오기 실패</p>
              )}
              <SummaryBody summary={summary} readerAvailable={readerAvailable} />
            </>
          ) : (
            <ReaderBody onRefresh={requestOriginal} reader={reader} url={entry.url} translated={translated} />
          )}
          </>}
          {source && <CodexResetSource {...source} />}
          {(!reading || hasNext) && <footer className="story-actions">
            {!reading && cardKind !== 'job' && <a href={entry.url} target="_blank" rel="noopener noreferrer">원문 열기 <ExternalLink size={15} /></a>}
            {!reading && articleTools}
            {hasNext && <Button variant="ghost" size="sm" className="ml-auto" onClick={() => onStep(1)}>다음 글<ChevronDown className="-rotate-90" /></Button>}
          </footer>}
          {conversationMounted && (
            <div ref={conversationRef} hidden={!conversationOpen}>
              {llmChoice ? (
                <EntryConversation
                  key={`${llmChoice.engine}:${llmChoice.model}`}
                  entryId={entry.id}
                  choice={llmChoice}
                  choiceTitle={llmChoiceTitle}
                  loadOriginal={loadOriginal}
                />
              ) : (
                <p className="mt-8 border-t pt-5 text-caption text-muted-foreground">대화할 수 있는 엔진이 없습니다. 서버의 LLM 인증 정보를 확인하세요.</p>
              )}
            </div>
          )}
        </article>
      </div>
    </div>
  );
}

/** 오른쪽이 비었을 때(넓은 화면에서 아무 Entry도 고르지 않았을 때). */
export function EntryPanelPlaceholder({ feedId }: { feedId?: string }) {
  return <div className="flex h-full flex-col"><Landscape feedId={feedId ?? 'library'} /><EmptyMessage>목록에서 Entry를 고르면 여기에 펼쳐집니다.</EmptyMessage></div>;
}

function SummaryBody({ summary, readerAvailable }: { summary: string | null; readerAvailable: boolean }) {
  if (summary) return <p className="reader-summary">{summary}</p>;
  return <p className="text-body-sm text-muted-foreground">{readerAvailable ? '요약이 없습니다. 원문 읽기로 본문을 볼 수 있습니다.' : '요약이 없습니다.'}</p>;
}

function ReaderBody({ reader, url, translated, onRefresh }: { onRefresh: () => void; reader: Exclude<ReaderState, { status: 'off' }>; url: string; translated: boolean }) {
  if (reader.status === 'loading') {
    return (
      <div className="flex flex-col gap-2" aria-busy="true" aria-label="원문을 가져오는 중">
        {['w-full', 'w-11/12', 'w-full', 'w-4/5', 'w-full', 'w-2/3'].map((width, index) => (
          <Skeleton key={index} className={cn('h-3.5 rounded-xs', width)} />
        ))}
      </div>
    );
  }
  if (reader.status === 'failed') {
    return (
      <Alert variant="destructive">
        <AlertTitle>원문을 가져오지 못했습니다</AlertTitle>
        <AlertDescription>
          <p>{reader.reason ? READER_FAILURE_MESSAGES[reader.reason] : '잠시 뒤 다시 시도하세요.'}</p>
          <a href={url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            원문 사이트에서 읽기
          </a>
        </AlertDescription>
      </Alert>
    );
  }
  const { view } = reader;
  const source = [view.siteName, view.byline].filter(Boolean).join(' · ');
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(source || translated) && (
          <p className="min-w-0 text-caption break-words text-muted-foreground">
            {source}
            {source && translated && ' · '}
            {translated && '원문 본문은 번역하지 않습니다.'}
          </p>
        )}
        <Button variant="outline" size="sm" className="ml-auto h-11 rounded-full text-caption shadow-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:h-8"
          disabled={reader.refreshing} onClick={onRefresh}>
          <RefreshCw aria-hidden="true" className="size-4.5" strokeWidth={1.5} />{reader.refreshing ? '불러오는 중' : '원문 다시 불러오기'}
        </Button>
      </div>
      {reader.refreshError && <p role="alert" className="mb-3 text-caption text-destructive">{reader.refreshError} 기존 본문을 표시합니다.</p>}
      <ReaderMarkdown markdown={view.markdown} />
    </>
  );
}

function PanelSkeleton() {
  return (
    <div className="mx-auto max-w-[760px] px-4 py-6 lg:px-8" aria-busy="true" aria-label="불러오는 중">
      <Skeleton className="h-7 w-3/4 rounded-xs" />
      <Skeleton className="mt-3 h-3.5 w-1/3 rounded-xs" />
      <Skeleton className="mt-6 h-3.5 w-full rounded-xs" />
      <Skeleton className="mt-2 h-3.5 w-5/6 rounded-xs" />
    </div>
  );
}
