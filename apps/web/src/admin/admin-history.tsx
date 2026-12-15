/** 한 Feed의 수집 기록을 3건씩 조회하고 성공·실패 및 오류 상세를 보여준다(ADR-0017). */
import { Fragment, useEffect, useState } from 'react';
import type { AdminAttemptPage, AdminFetchAttempt } from '@trendboda/api-types';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { apiClient } from '@/api-client';
import { VisibleErrors } from './admin-errors.tsx';
import { formatAdminDate } from './admin-display.ts';

/** 선택한 Feed의 이력. 최신 상태가 바뀌면 현재 조회 페이지를 다시 읽는다. */
export function AdminHistory({ feedId, title, latestAttempt, onRead }: { onRead: () => Promise<void>; feedId: string; title: string; latestAttempt: AdminFetchAttempt | null }) {
  const [status, setStatus] = useState<'' | 'success' | 'failed'>('');
  const [cursors, setCursors] = useState<number[]>([]);
  const before = cursors.at(-1);
  const [page, setPage] = useState<AdminAttemptPage>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const requestKey = JSON.stringify([feedId, status, before, refresh, latestAttempt?.id, latestAttempt?.status]);
  const [previousRequestKey, setPreviousRequestKey] = useState(requestKey);
  if (previousRequestKey !== requestKey) {
    setPreviousRequestKey(requestKey);
    setLoading(true);
    setError('');
  }
  useEffect(() => {
    let active = true;
    apiClient.listAdminAttempts(feedId, status || undefined, before).then((result) => {
      if (active) setPage(result);
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : '이력을 불러오지 못했습니다.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [feedId, status, before, refresh, latestAttempt?.id, latestAttempt?.status]);

  return <section aria-label={`${title} 수집 기록`}>
    <div className="mb-2 flex items-center justify-between gap-1">
      <div className="flex gap-1" role="group" aria-label="수집 결과 필터">
        {([['', '전체'], ['success', '성공'], ['failed', '실패']] as const).map(([value, label]) =>
          <Button key={value} size="sm" variant="ghost" aria-pressed={status === value}
            className="rounded-full text-caption aria-pressed:bg-sidebar-accent aria-pressed:text-sidebar-accent-foreground max-md:min-h-11"
            onClick={() => { setCursors([]); setStatus(value); }}>{label}</Button>)}
      </div>
      <Button size="sm" variant="ghost" disabled={loading} className="rounded-full text-caption max-md:min-h-11"
        onClick={() => { setCursors([]); setRefresh((value) => value + 1); }}>최신 기록</Button>
    </div>
    {error ? <div role="alert" className="flex items-center gap-3 text-caption text-destructive">{error}
      <Button variant="outline" size="sm" className="min-h-11 rounded-full text-caption shadow-none md:min-h-8" onClick={() => setRefresh((value) => value + 1)}>다시 시도</Button></div>
      : loading ? <div aria-busy="true" aria-label="수집 기록 불러오는 중" className="space-y-2">{[0, 1, 2].map((index) => <Skeleton key={index} className="h-10 w-full rounded-sm" />)}</div>
      : !page?.attempts.length ? <p className="text-body-sm text-muted-foreground">조건에 맞는 수집 기록이 없습니다. 수집을 요청하면 여기에 기록됩니다.</p>
      : <>
        <VisibleErrors feedId={feedId} onRead={onRead}>
          <Table className="text-caption">
            <TableHeader><TableRow><TableHead>시작 시각</TableHead><TableHead>결과</TableHead><TableHead>소요 시간</TableHead><TableHead>새 글</TableHead></TableRow></TableHeader>
            <TableBody>{page.attempts.map((attempt) => <Fragment key={attempt.id}>
              <TableRow>
                <TableCell className="font-mono whitespace-normal tabular-nums">{formatAdminDate(attempt.startedAt)}</TableCell>
                <TableCell className={attempt.status === 'failed' ? 'text-destructive' : ''}>{attempt.status === 'success' ? '성공' : attempt.status === 'failed' ? '실패' : '실행 중'}</TableCell>
                <TableCell className="font-mono tabular-nums">{attempt.finishedAt ? `${Math.max(0, (Date.parse(attempt.finishedAt) - Date.parse(attempt.startedAt)) / 1000).toFixed(1)}초` : '진행 중'}</TableCell>
                <TableCell className="font-mono tabular-nums">{attempt.insertedEntryCount ?? '—'}</TableCell>
              </TableRow>
              {attempt.errorMessage && <TableRow><TableCell data-error-id={attempt.unreadErrorId ?? undefined}
                colSpan={4} className="max-w-0 whitespace-normal text-destructive wrap-anywhere">{attempt.errorMessage}</TableCell></TableRow>}
            </Fragment>)}</TableBody>
          </Table>
        </VisibleErrors>
        <nav aria-label="수집 기록 페이지" className="mt-4 flex items-center justify-between gap-2">
          <Button variant="outline" size="sm" className="rounded-full text-caption shadow-none max-md:min-h-11" disabled={!before}
            onClick={() => setCursors((current) => current.slice(0, -1))}>이전 페이지</Button>
          <span className="font-mono text-caption tabular-nums">{cursors.length + 1}</span>
          {page.nextBefore !== null && <Button variant="outline" size="sm" className="rounded-full text-caption shadow-none max-md:min-h-11"
            onClick={() => setCursors([...cursors, page.nextBefore!])}>다음 페이지</Button>}
        </nav>
      </>}
  </section>;
}
