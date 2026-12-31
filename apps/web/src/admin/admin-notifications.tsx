/** 알림별 ntfy 접수 상태와 시도 이력을 구분하고 실패 확인과 수동 재발송을 제공한다(ADR-0026). */
import { Fragment, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, CircleAlert, ExternalLink, RefreshCw } from 'lucide-react';
import type { NotificationAttemptView, NotificationPage, NotificationStatus, NotificationView } from '@trendboda/api-types';
import { apiClient } from '@/api-client';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from 'cn';
import { formatAdminDate } from './admin-display.ts';

const actions = { publish: '즉시 발송', schedule: '예약 발송', cancel: '예약 취소' };
const labels = { pending: '대기', processing: '발송 중', accepted: '접수', failed: '실패', expired: '만료', cancelled: '취소' };
const filters: (NotificationStatus | '')[] = ['', 'failed', 'pending', 'processing', 'accepted', 'expired', 'cancelled'];
const button = 'rounded-full text-caption shadow-none max-md:min-h-11';
const number = 'font-mono tabular-nums';

function DeliveryDetails({ item, refresh }: { item: NotificationView; refresh: () => void }) {
  const [attempts, setAttempts] = useState<NotificationAttemptView[]>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [checkedAt, setCheckedAt] = useState(() => Date.now());
  const deadline = Date.parse(item.requestDeadline);
  const canRetry = checkedAt < deadline;
  useEffect(() => {
    let active = true;
    apiClient.listNotificationAttempts(item.id).then((rows) => {
      if (active) setAttempts(rows);
    }).catch(() => { if (active) setError('발송 이력을 불러오지 못했습니다.'); });
    return () => { active = false; };
  }, [item.id]);
  async function update(retry: boolean) {
    setBusy(true);
    try {
      if (retry) await apiClient.retryNotification(item.id);
      else await apiClient.acknowledgeNotification(item.id);
      refresh();
    } catch (reason) {
      setCheckedAt(Date.now());
      setError(reason instanceof Error ? reason.message : '알림 상태를 변경하지 못했습니다.');
      setBusy(false);
    }
  }
  function retry() {
    const now = Date.now();
    setCheckedAt(now);
    if (now >= deadline) return;
    if (confirm) void update(true);
    else setConfirm(true);
  }
  return <section aria-label="알림 상세" className="space-y-3 p-2 whitespace-normal md:px-5">
    <p className="break-words text-body-sm">{item.message}</p>
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-muted-foreground">
      <a href={item.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-foreground underline max-md:min-h-11">
        원문 열기<ExternalLink className="size-3" /></a>
      <span>{item.topic}</span>
      <span>요청 기한 <time className={number} dateTime={item.requestDeadline}>{formatAdminDate(item.requestDeadline, 'second')}</time></span>
      {item.acceptedAt && <span>서버 접수 <time className={number}>{formatAdminDate(item.acceptedAt)}</time></span>}
      {item.nextAttemptAt && <span>다음 시도 <time className={number}>{formatAdminDate(item.nextAttemptAt)}</time></span>}
    </div>
    {item.status === 'failed' && <div className="flex flex-wrap items-center gap-2">
      {item.acknowledgedAt ? <span>확인함 · {formatAdminDate(item.acknowledgedAt)}</span> :
        <Button size="sm" variant="outline" className={button} disabled={busy} onClick={() => void update(false)}>실패 확인</Button>}
      {!canRetry ? <span>요청 기한이 지났습니다.</span> : confirm ? <>
        <span>이미 도착했다면 중복될 수 있습니다. 다시 보낼까요?</span>
        <Button size="sm" variant="outline" className={button} disabled={busy} onClick={() => setConfirm(false)}>취소</Button>
        <Button size="sm" className={button} disabled={busy} onClick={retry}>재발송 요청</Button>
      </> : <Button size="sm" variant="outline" className={button} disabled={busy} onClick={retry}>재발송</Button>}
    </div>}
    {error && <p role="alert" className="text-destructive">{error} <Button size="sm" variant="ghost" className={button} onClick={refresh}>다시 조회</Button></p>}
    <h3 className="text-caption-bold">발송 이력</h3>
    {!attempts && !error && <Skeleton className="h-9" />}
    {attempts?.length === 0 && <p>아직 발송 시도가 없습니다.</p>}
    {attempts && attempts.length > 0 && <Table className="text-caption">
      <TableHeader><TableRow><TableHead>시도 시각</TableHead><TableHead>작업</TableHead><TableHead>결과</TableHead><TableHead>소요 시간</TableHead></TableRow></TableHeader>
      <TableBody>{attempts.map((row) => <TableRow key={row.id}>
        <TableCell className={number}>{formatAdminDate(row.startedAt)}</TableCell>
        <TableCell>{actions[row.action]} {row.scheduledAt && formatAdminDate(row.scheduledAt)}</TableCell>
        <TableCell className={row.error ? 'text-destructive' : ''}>{row.error ?? (row.finishedAt ? 'HTTP ' + row.statusCode : '처리 중')}</TableCell>
        <TableCell className={number}>{row.finishedAt ? (Date.parse(row.finishedAt) - Date.parse(row.startedAt)) + ' ms' : '—'}</TableCell>
      </TableRow>)}</TableBody>
    </Table>}
  </section>;
}

/** 20건씩 조회한다. 같은 목록 갱신에 실패하면 마지막 결과와 재시도 버튼을 함께 표시한다. */
export function AdminNotifications() {
  const [status, setStatus] = useState<NotificationStatus | ''>('');
  const [cursors, setCursors] = useState<number[]>([]);
  const [selected, select] = useState<number>();
  const [page, setPage] = useState<NotificationPage>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const before = cursors.at(-1);
  const refresh = () => setRevision((value) => value + 1);
  useEffect(() => {
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', visible);
    return () => document.removeEventListener('visibilitychange', visible);
  }, []);
  useEffect(() => {
    let active = true;
    apiClient.listNotifications(status || undefined, before).then((result) => {
      if (active) { setPage(result); setError(''); }
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : '알림 내역을 불러오지 못했습니다.');
    });
    return () => { active = false; };
  }, [status, before, revision]);
  const move = (next: number[], filter = status) => {
    setPage(undefined); select(undefined); setCursors(next); setStatus(filter); setError('');
  };
  return <section aria-label="알림 발송 내역">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <p className="text-caption text-muted-foreground">접수는 ntfy 서버 기준입니다. 기기 수신 여부는 알 수 없습니다.</p>
      <Button variant="ghost" size="sm" className={button} onClick={refresh}><RefreshCw />새로고침</Button>
    </div>
    <fieldset aria-label="발송 상태 필터" className="mb-4 flex flex-wrap gap-1">
      {filters.map((value) => <Button key={value} variant="ghost" size="sm" aria-pressed={status === value}
        className={cn(button, 'aria-pressed:bg-sidebar-accent aria-pressed:text-sidebar-accent-foreground')}
        onClick={() => { if (value !== status) move([], value); }}>
        {value ? labels[value] : '전체'}
        {page && <span className={cn(number, value === 'failed' && page.counts.failed > 0 && 'text-destructive')}>
          {value ? page.counts[value] : Object.values(page.counts).reduce((sum, count) => sum + count, 0)}</span>}
      </Button>)}
    </fieldset>
    {error && <p role="alert" className="text-caption text-destructive">{error}
      <Button size="sm" variant="ghost" className={button} onClick={refresh}>다시 시도</Button></p>}
    {!page && !error && <Skeleton className="h-32" />}
    {page && !page.items.length && <p className="py-8 text-body-sm text-muted-foreground">
      {status || before ? '조건에 맞는 알림이 없습니다.' : '새 알림이 생성되면 발송 결과가 여기에 표시됩니다.'}</p>}
    {page && page.items.length > 0 && <div className="notification-table">
      <Table className="text-caption">
        <TableHeader><TableRow>
          <TableHead>알림</TableHead><TableHead>상태</TableHead><TableHead>작업</TableHead>
          <TableHead>생성 시각</TableHead><TableHead>예약 시각</TableHead><TableHead>시도</TableHead>
        </TableRow></TableHeader>
        <TableBody>{page.items.map((item) => <Fragment key={item.id}>
          <TableRow className="delivery-row" data-state={selected === item.id ? 'selected' : undefined}>
            <TableCell>
              <button type="button" className="flex min-h-11 items-center gap-2 text-left text-body-sm-medium focus-visible:ring-2 focus-visible:ring-ring"
                aria-expanded={selected === item.id} onClick={() => select(selected === item.id ? undefined : item.id)}>
                {selected === item.id ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                {item.title}
              </button>
              {item.lastError && <p className="pb-2 pl-6 text-destructive">{item.lastError}</p>}
            </TableCell>
            <TableCell className={item.status === 'failed' ? 'text-destructive' : ''}>
              <span className="flex items-center gap-1">
                {item.status === 'failed' && <CircleAlert className="size-4" />}
                {item.status === 'pending' && item.attemptCount ? '재시도 대기' : labels[item.status]}
                {item.acknowledgedAt && ' · 확인함'}
              </span>
            </TableCell>
            <TableCell>{actions[item.action]}</TableCell>
            <TableCell className={number}><span className="md:hidden">생성 </span>{formatAdminDate(item.createdAt)}</TableCell>
            <TableCell className={cn(number, !item.scheduledAt && 'max-md:hidden')}>
              <span className="md:hidden">예약 </span>{item.scheduledAt ? formatAdminDate(item.scheduledAt) : '—'}
            </TableCell>
            <TableCell className={number}>{item.attemptCount}<span className="md:hidden">회</span></TableCell>
          </TableRow>
          {selected === item.id && <TableRow><TableCell colSpan={6} className="bg-muted">
            <DeliveryDetails key={revision} item={item} refresh={refresh} />
          </TableCell></TableRow>}
        </Fragment>)}</TableBody>
      </Table>
    </div>}
    {page && (before || page.nextBefore) && <div className="mt-3 flex justify-end gap-2">
      <Button size="sm" variant="outline" className={button} disabled={!before} onClick={() => move(cursors.slice(0, -1))}>이전</Button>
      <Button size="sm" variant="outline" className={button} disabled={!page.nextBefore}
        onClick={() => { if (page.nextBefore) move([...cursors, page.nextBefore]); }}>다음</Button>
    </div>}
  </section>;
}
