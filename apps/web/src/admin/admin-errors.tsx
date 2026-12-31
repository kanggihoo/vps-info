/** 오류 탭과 수집 기록 양쪽에서 실제로 확인한 오류만 읽음으로 남긴다(ADR-0017). */
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { AdminErrorPage } from '@trendboda/api-types';
import { apiClient } from '@/api-client';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { describeIssue, formatAdminDate } from './admin-display.ts';

type ErrorProps = { feedId: string; onRead: () => Promise<void> };

// 오류 목록을 여러 페이지 붙여도 읽음 API는 요청당 한 페이지의 ID만 허용한다.
const MAX_ERROR_IDS_PER_REQUEST = 20;

/** data-error-id가 있는 설명이 85% 이상 보인 채 700ms가 지난 경우만 읽음으로 기록한다. */
export function VisibleErrors({ feedId, onRead, children, onConfirmed }: ErrorProps & { children: ReactNode; onConfirmed?: (ids: number[]) => void }) {
  const region = useRef<HTMLDivElement>(null);
  const syncTargets = useRef<(() => void) | null>(null);
  const seen = useRef(new Set<number>());
  const [failed, setFailed] = useState(false);
  const confirm = useEffectEvent((ids: number[]) => {
    onConfirmed?.(ids);
    return onRead();
  });
  useLayoutEffect(() => {
    if (failed) return;
    const targets = new Map<Element, number>();
    const timers = new Map<number, number>();
    const batches = new Set<number>();
    let observer: IntersectionObserver | undefined;
    function report(entries: IntersectionObserverEntry[]) {
      if (document.hidden) return;
      const visible = new Set<number>();
      for (const entry of entries) {
        const id = targets.get(entry.target);
        if (id === undefined) continue;
        timers.delete(id);
        if (entry.isIntersecting && entry.intersectionRatio >= 0.85 && !seen.current.has(id)) visible.add(id);
        else visible.delete(id);
      }
      if (!visible.size) return;
      const timer = window.setTimeout(() => {
        batches.delete(timer);
        if (document.hidden) return;
        // 스크롤로 이탈했지만 아직 콜백에 전달되지 않은 기록도 반영한다.
        const pending = observer?.takeRecords();
        if (pending?.length) report(pending);
        const ids = [...visible].filter((id) => timers.get(id) === timer && !seen.current.has(id));
        for (let offset = 0; offset < ids.length; offset += MAX_ERROR_IDS_PER_REQUEST) {
          const batch = ids.slice(offset, offset + MAX_ERROR_IDS_PER_REQUEST);
          batch.forEach((id) => seen.current.add(id));
          apiClient.readAdminErrors(feedId, batch).then(() => confirm(batch)).catch(() => {
            batch.forEach((id) => seen.current.delete(id));
            if (region.current) setFailed(true);
          });
        }
      }, 700);
      batches.add(timer);
      for (const id of visible) timers.set(id, timer);
    }
    function sync() {
      if (document.hidden) return;
      const container = region.current!;
      for (const [element, id] of targets) {
        if (container.contains(element) && element.getAttribute('data-error-id') === String(id)) continue;
        observer?.unobserve(element);
        targets.delete(element);
        timers.delete(id);
      }
      for (const element of container.querySelectorAll<HTMLElement>('[data-error-id]')) {
        const id = Number(element.dataset.errorId);
        if (targets.has(element) || seen.current.has(id)) continue;
        observer ??= new IntersectionObserver(report, { threshold: 0.85 });
        targets.set(element, id);
        observer.observe(element);
      }
    }
    function reset() {
      observer?.disconnect();
      observer?.takeRecords();
      targets.clear();
      batches.forEach((timer) => window.clearTimeout(timer));
      batches.clear();
      timers.clear();
    }
    function visibilityChanged() {
      reset();
      sync();
    }
    syncTargets.current = sync;
    document.addEventListener('visibilitychange', visibilityChanged);
    return () => {
      syncTargets.current = null;
      reset();
      document.removeEventListener('visibilitychange', visibilityChanged);
    };
  }, [failed, feedId]);
  // 다른 오류의 읽음 표시나 페이지 추가로 다시 그려져도 계속 보이는 항목의 시간은 유지한다.
  useLayoutEffect(() => { syncTargets.current?.(); });
  return <div ref={region}>
    {failed && <div role="alert" className="text-caption text-destructive">읽음 표시를 저장하지 못했습니다.
      <Button variant="outline" onClick={() => setFailed(false)}>다시 시도</Button></div>}
    {children}
  </div>;
}

function RetryExtraction({ feedId, count, enabled, refresh }: {
  feedId: string; count: number; enabled: boolean; refresh: () => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  function submit() {
    setPending(true);
    setFailure('');
    setNotice('');
    apiClient.retryContentExtraction(feedId).then(({ queued }) => {
      setNotice(queued ? `원문 ${queued}건을 다시 수집하도록 예약했습니다.` : '다시 수집할 원문이 없습니다.');
      return refresh();
    }).catch((error: unknown) => {
      setFailure(error instanceof Error ? error.message : '재수집을 예약하지 못했습니다.');
    }).finally(() => setPending(false));
  }
  return <>
    {count > 0 && <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-body-sm">
      <span>본문 추출 실패 {count}건</span>
      {enabled ? <Button size="sm" variant="outline" disabled={pending} onClick={submit}>{pending ? '예약 중…' : '본문 다시 수집'}</Button>
        : <span className="text-caption text-muted-foreground">자동 수집과 원문 자동 저장을 켜면 다시 수집할 수 있습니다.</span>}
    </div>}
    {failure && <p role="alert" className="mb-3 text-caption text-destructive">{failure}</p>}
    {notice && <output className="mb-3 block text-body-sm">{notice}</output>}
  </>;
}

/** 읽은 오류를 포함해 발생 순서대로 더 불러온다. */
export function AdminErrors({ feedId, onRead, extractionFailures = 0, enabled = false }: ErrorProps & {
  extractionFailures?: number; enabled?: boolean;
}) {
  const [page, setPage] = useState<AdminErrorPage>();
  const [before, setBefore] = useState<number>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    apiClient.listAdminErrors(feedId, before).then((next) => {
      if (active) setPage((previous) => ({ ...next, errors: [...(previous?.errors ?? []), ...next.errors] }));
    }).catch(() => { if (active) setError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [feedId, before, retry]);
  function confirm(ids: number[]) {
    const readAt = new Date().toISOString();
    setPage((current) => current && ({ ...current,
      errors: current.errors.map((issue) => ids.includes(issue.id) ? { ...issue, readAt } : issue) }));
  }
  return <>
    <RetryExtraction feedId={feedId} count={extractionFailures} enabled={enabled} refresh={onRead} />
    <p className="text-caption text-muted-foreground">확인한 오류는 알림에서 사라집니다. 기록은 여기에 남습니다.</p>
    {page && <VisibleErrors feedId={feedId} onRead={onRead} onConfirmed={confirm}>
      {!page.errors.length && <p className="py-6 text-body-sm">아직 발생한 오류가 없습니다.</p>}
      <ul className="divide-y">
        {page.errors.map((issue) => <li key={issue.id} data-error-id={issue.readAt ? undefined : issue.id} className="space-y-2 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className={issue.readAt ? 'text-body-sm-medium' : 'text-body-sm-medium text-warn-ink'}>{issue.original?.past && '과거 글 · '}{issue.original?.unavailableStatus ? '원문 접근 불가' : issue.entryId ? '원문 저장 실패' : '수집 실패'}</strong>
            <time className="font-mono text-caption text-muted-foreground tabular-nums">{formatAdminDate(issue.occurredAt)}</time>
          </div>
          {issue.original && <div className="min-w-0">
            <p className="line-clamp-2 text-body-sm-medium wrap-anywhere">{issue.original.title}</p>
            {/^https?:\/\//i.test(issue.original.url) && <a className="block truncate text-caption text-muted-foreground underline underline-offset-2"
              href={issue.original.url} title={issue.original.url} target="_blank" rel="noopener noreferrer">{issue.original.url}</a>}
          </div>}
          <p className="text-body-sm wrap-anywhere">{describeIssue(issue)}</p>
          <p className="flex justify-between text-caption text-muted-foreground"><span>{issue.domain}</span>{issue.readAt ? '읽음' : '안 읽음'}</p>
        </li>)}
      </ul>
    </VisibleErrors>}
    {loading ? <Skeleton className="mt-4 h-16" /> : error
      ? <div role="alert">오류 기록을 불러오지 못했습니다. <Button variant="outline" onClick={() => { setError(false); setLoading(true); setRetry((value) => value + 1); }}>다시 시도</Button></div>
      : page?.nextBefore && <Button variant="outline" onClick={() => { setLoading(true); setBefore(page.nextBefore!); }}>이전 오류 더 보기</Button>}
  </>;
}
