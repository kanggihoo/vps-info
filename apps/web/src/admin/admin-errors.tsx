/** 오류 탭과 수집 기록 양쪽에서 실제로 확인한 오류만 읽음으로 남긴다(ADR-0017). */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { AdminErrorPage } from '@trendboda/api-types';
import { apiClient } from '@/api-client';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatAdminDate } from './admin-display.ts';

type ErrorProps = { feedId: string; onRead: () => Promise<void> };

/** data-error-id가 있는 설명이 85% 이상 보인 채 700ms가 지난 경우만 한 번에 기록한다. */
export function VisibleErrors({ feedId, onRead, children, onConfirmed }: ErrorProps & { children: ReactNode; onConfirmed?: (ids: number[]) => void }) {
  const region = useRef<HTMLDivElement>(null);
  const seen = useRef(new Set<number>());
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const elements = region.current!.querySelectorAll<HTMLElement>('[data-error-id]');
    if (!elements.length || failed) return;
    let active = true;
    const timers = new Map<number, number>();
    const batches = new Set<number>();
    const observer = new IntersectionObserver((entries) => {
      const visible = new Set<number>();
      for (const entry of entries) {
        const id = Number((entry.target as HTMLElement).dataset.errorId);
        timers.delete(id);
        if (entry.isIntersecting && entry.intersectionRatio >= 0.85 && !seen.current.has(id)) visible.add(id);
        else visible.delete(id);
      }
      if (!visible.size) return;
      const timer = window.setTimeout(() => {
        batches.delete(timer);
        if (!active || document.hidden) return;
        const ids = [...visible].filter((id) => timers.get(id) === timer && !seen.current.has(id));
        if (!ids.length) return;
        ids.forEach((id) => seen.current.add(id));
        apiClient.readAdminErrors(feedId, ids).then(() => {
          onConfirmed?.(ids);
          return onRead();
        }).catch(() => {
          ids.forEach((id) => seen.current.delete(id));
          if (region.current) setFailed(true);
        });
      }, 700);
      batches.add(timer);
      for (const id of visible) timers.set(id, timer);
    }, { threshold: 0.85 });
    function observe() {
      observer.disconnect();
      batches.forEach((timer) => window.clearTimeout(timer));
      batches.clear();
      timers.clear();
      if (!document.hidden) elements.forEach((element) => observer.observe(element));
    }
    observe();
    document.addEventListener('visibilitychange', observe);
    return () => {
      active = false;
      observer.disconnect();
      batches.forEach((timer) => window.clearTimeout(timer));
      batches.clear();
      document.removeEventListener('visibilitychange', observe);
    };
  }, [children, failed, feedId, onRead, onConfirmed]);
  return <div ref={region}>
    {failed && <div role="alert" className="text-caption text-destructive">읽음 표시를 저장하지 못했습니다.
      <Button variant="outline" onClick={() => setFailed(false)}>다시 시도</Button></div>}
    {children}
  </div>;
}

/** 읽은 오류를 포함해 발생 순서대로 더 불러온다. */
export function AdminErrors({ feedId, onRead }: ErrorProps) {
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
    <p className="text-caption text-muted-foreground">확인한 오류는 알림에서 사라집니다. 기록은 여기에 남습니다.</p>
    {page && <VisibleErrors feedId={feedId} onRead={onRead} onConfirmed={confirm}>
      {!page.errors.length && <p className="py-6 text-body-sm">아직 발생한 오류가 없습니다.</p>}
      <ul className="divide-y">
        {page.errors.map((issue) => <li key={issue.id} data-error-id={issue.readAt ? undefined : issue.id} className="space-y-2 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className={issue.readAt ? 'text-body-sm-medium' : 'text-body-sm-medium text-warn-ink'}>{issue.entryId ? '원문 저장 실패' : '수집 실패'}</strong>
            <time className="font-mono text-caption text-muted-foreground tabular-nums">{formatAdminDate(issue.occurredAt)}</time>
          </div>
          <p className="text-body-sm wrap-anywhere">{issue.message}</p>
          <p className="flex justify-between text-caption text-muted-foreground"><span>{issue.domain}</span>{issue.readAt ? '읽음' : '안 읽음'}</p>
        </li>)}
      </ul>
    </VisibleErrors>}
    {loading ? <Skeleton className="mt-4 h-16" /> : error
      ? <div role="alert">오류 기록을 불러오지 못했습니다. <Button variant="outline" onClick={() => { setError(false); setLoading(true); setRetry((value) => value + 1); }}>다시 시도</Button></div>
      : page?.nextBefore && <Button variant="outline" onClick={() => { setLoading(true); setBefore(page.nextBefore!); }}>이전 오류 더 보기</Button>}
  </>;
}
