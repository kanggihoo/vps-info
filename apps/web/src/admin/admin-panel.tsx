/** Feed 운영과 수집기·LLM·DeepL 상태를 확인하는 별도 관리자 화면(ADR-0017). */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Languages, MessagesSquare, RefreshCw, Server } from 'lucide-react';
import type { AdminOverview, DeepLUsageView, LlmModelsView } from '@trendboda/api-types';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { cn } from 'cn';
import { apiClient } from '@/api-client';
import { AdminNotifications } from './admin-notifications.tsx';
import { AdminDashboard } from './admin-dashboard.tsx';
import { formatAdminDate } from './admin-display.ts';

const collectorLabels = { unknown: '기록 없음', alive: '응답 중', stale: '응답 지연', stopped: '종료됨' };

/** 관리 화면 진입과 탭 복귀, 사용자 조작 시 상태를 조회한다. */
export function AdminPanel({ onDeleted }: { onDeleted?: (id: string) => void }) {
  const [notifications, setNotifications] = useState(false);
  const [overview, setOverview] = useState<AdminOverview>();
  const [error, setError] = useState('');
  const [checkedAt, setCheckedAt] = useState(0);
  const active = useRef(false);
  const requestVersion = useRef(0);
  const refresh = useCallback(() => {
    const version = ++requestVersion.current;
    return apiClient.getAdminOverview().then((result) => {
      if (active.current && version === requestVersion.current) { setOverview(result); setCheckedAt(Date.now()); setError(''); }
    }).catch((reason: unknown) => {
      if (active.current && version === requestVersion.current) setError(reason instanceof Error ? reason.message : '관리 상태를 불러오지 못했습니다.');
    });
  }, []);
  useEffect(() => {
    active.current = true;
    void refresh();
    const onVisibility = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => { active.current = false; document.removeEventListener('visibilitychange', onVisibility); };
  }, [refresh]);

  // 삭제가 성공하면 뒤이은 조회가 실패해도 이전 행을 다시 조작할 수 없게 한다.
  const deleted = (id: string) => {
    setOverview((current) => current && { ...current,
      feeds: current.feeds.filter((item) => item.id !== id),
      unreadErrors: current.unreadErrors.filter((issue) => issue.feedId !== id),
    });
    onDeleted?.(id);
  };
  const collector = overview?.collector;
  const running = overview?.feeds.find((item) => item.id === collector?.runningFeedId);
  const checked = checkedAt ? formatAdminDate(new Date(checkedAt).toISOString()) : '';
  return <main className="admin-panel min-h-0 min-w-0 overflow-y-auto bg-background" aria-label="관리자 패널">
    <div className="mx-auto max-w-[1240px] px-4 py-6 md:px-8">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="text-panel-mobile lg:text-panel-title">{notifications ? '알림 발송' : '수집 현황'}</h1>
          <fieldset aria-label="관리 화면 선택" className="flex rounded-full border border-border p-0.5">
            {['수집', '알림 발송'].map((label, index) => <Button key={label} variant="ghost" size="sm"
              aria-pressed={notifications === Boolean(index)} onClick={() => setNotifications(Boolean(index))}
              className="rounded-full text-caption shadow-none aria-pressed:bg-sidebar-accent aria-pressed:text-sidebar-accent-foreground max-md:min-h-11">{label}</Button>)}
          </fieldset>
        </div>
        {!notifications && <div className="flex items-center gap-2 text-caption text-muted-foreground">
          {checked && <span><time className="font-mono tabular-nums">{checked}</time> 기준</span>}
          <Button aria-label="수집 상태 새로고침" variant="ghost" size="sm" onClick={() => void refresh()}>
            <RefreshCw /><span className="hidden sm:inline">새로고침</span>
          </Button>
        </div>}
      </header>
      {notifications ? <AdminNotifications /> : <>
      {error && <p role="alert" className="mb-3 text-caption text-destructive">{error}
        <Button variant="ghost" onClick={() => void refresh()}>다시 시도</Button></p>}
      <div className="admin-cards grid grid-cols-2 gap-2 xl:grid-cols-4 xl:gap-3">
        <section aria-label="API 서버">
          <h2><Server />API 서버</h2>
          {!overview && !error ? <Skeleton className="mt-3 h-16" /> : <>
            <strong className={error ? 'text-destructive' : ''}>{error ? '조회 실패' : '응답 정상'}</strong>
            <p className="text-caption text-muted-foreground">{error ? '서버 상태를 확인할 수 없습니다.' : 'DB 연결 확인'}</p>
          </>}
        </section>
        <section aria-label="자동 수집 상태">
          <h2><Activity />자동 수집 <span className="hidden sm:inline">· collector</span></h2>
          {!collector ? <Skeleton className="mt-3 h-16" /> : <>
            <strong className={cn(['stale', 'stopped'].includes(collector.status) && 'text-warn-ink')}>{collectorLabels[collector.status]}</strong>
            <p className="text-caption text-muted-foreground">마지막 응답 <time className="font-mono tabular-nums">{formatAdminDate(collector.lastSeenAt)}</time></p>
            {running && <p className="text-caption">{running.title} 수집 중</p>}
          </>}
        </section>
        <AdminIntegrations />
      </div>
      {!overview && !error && <Skeleton aria-label="Feed 상태 불러오는 중" className="mt-4 h-32" />}
      {overview && <>
        <ContentCircuits circuits={overview.contentDomainCircuits} />
        <AdminDashboard overview={overview} checkedAt={checkedAt} refresh={refresh} onDeleted={deleted} />
      </>}
      </>}
    </div>
  </main>;
}

const circuitLabels = { closed: '지난 실패', open: '차단', half_open: '복구 확인' };

function ContentCircuits({ circuits }: { circuits: AdminOverview['contentDomainCircuits'] }) {
  return <section className={cn('mt-4 min-w-0', !circuits.length && 'sr-only')} aria-label="원문 사이트 기록" >
    <h2 className="text-caption-bold">원문 사이트 기록 <span className="font-mono text-caption tabular-nums text-muted-foreground">{circuits.length}</span></h2>
    {!circuits.length ? <p className="mt-1 text-caption text-muted-foreground">원문 사이트에 연결하지 못하거나 요청이 차단되면 여기에 최근 오류가 표시됩니다.</p> :
      <Table className="mt-3 text-caption">
        <TableHeader><TableRow>
          <TableHead>도메인</TableHead><TableHead>상태</TableHead><TableHead>연속 실패</TableHead>
          <TableHead>마지막 변경</TableHead><TableHead>다음 확인</TableHead><TableHead>최근 오류</TableHead>
        </TableRow></TableHeader>
        <TableBody>{circuits.map((item) => <TableRow key={item.domain}>
          <TableCell>{item.domain}</TableCell>
          <TableCell className={item.state === 'closed' ? 'text-muted-foreground' : 'text-destructive'}>{circuitLabels[item.state]}</TableCell>
          <TableCell className="font-mono tabular-nums">{item.consecutiveFailures}</TableCell>
          <TableCell className="font-mono tabular-nums">{formatAdminDate(item.updatedAt)}</TableCell>
          <TableCell>{item.openedUntil
            ? <time className="font-mono tabular-nums" dateTime={item.openedUntil}>{formatAdminDate(item.openedUntil)}</time>
            : '다음 원문 요청 시'}</TableCell>
          <TableCell className="min-w-48 max-w-sm whitespace-normal break-all">{item.lastError ?? '기록 없음'}</TableCell>
        </TableRow>)}</TableBody>
      </Table>}
  </section>;
}

function AdminIntegrations() {
  const [models, setModels] = useState<LlmModelsView>();
  const [usage, setUsage] = useState<DeepLUsageView>();
  const [llmError, setLlmError] = useState('');
  const [usageError, setUsageError] = useState('');
  const [loading, setLoading] = useState(true);
  const active = useRef(false);
  const refresh = useCallback(() => Promise.allSettled([apiClient.listLlmModels(), apiClient.getDeepLUsage()]).then((results) => {
    if (!active.current) return;
    const [llm, deepl] = results;
    if (llm.status === 'fulfilled') { setModels(llm.value); setLlmError(''); }
    else { setModels(undefined); setLlmError(llm.reason instanceof Error ? llm.reason.message : 'LLM에 연결하지 못했습니다.'); }
    if (deepl.status === 'fulfilled') { setUsage(deepl.value); setUsageError(''); }
    else { setUsage(undefined); setUsageError(deepl.reason instanceof Error ? deepl.reason.message : 'DeepL 사용량을 조회하지 못했습니다.'); }
    setLoading(false);
  }), []);
  useEffect(() => { active.current = true; void refresh(); return () => { active.current = false; }; }, [refresh]);
  return <>
    <section className="rounded-lg border bg-card p-4" aria-label="LLM 연결 상태">
      <div className="flex items-center justify-between gap-2"><h2><MessagesSquare />LLM 연결</h2><Button variant="ghost" aria-label="새로고침" size="icon-sm" disabled={loading} onClick={() => { setLoading(true); void refresh(); }}><RefreshCw /></Button></div>
      {loading ? <Skeleton className="mt-3 h-16 w-full rounded-sm" /> : llmError ? <p role="alert" className="text-caption text-destructive wrap-anywhere">{llmError}</p> : <>
        <strong>서비스 연결됨</strong>
        <p className="mt-2 text-caption text-muted-foreground">{models?.engines.map((engine) => `${engine.title}: 인증 정보 ${engine.available ? '있음' : '없음'}`).join(' · ')}</p>
      </>}
    </section>
    <section className="rounded-lg border bg-card p-4" aria-label="DeepL 사용량">
      <div className="flex items-center justify-between gap-2"><h2><Languages />DeepL 사용량</h2><Button variant="ghost" aria-label="새로고침" size="icon-sm" disabled={loading} onClick={() => { setLoading(true); void refresh(); }}><RefreshCw /></Button></div>
      {loading ? <Skeleton className="mt-3 h-16 w-full rounded-sm" /> : usageError ? <p role="alert" className="text-caption text-destructive wrap-anywhere">{usageError}</p> : usage && <>

        <p className="mt-1 font-mono text-body-sm-medium tabular-nums">{usage.characterCount.toLocaleString()} / {usage.characterLimit === null ? '한도 미설정' : usage.characterLimit.toLocaleString()} 문자</p>
        {usage.characterLimit !== null && <p className="mt-1 font-mono text-caption text-muted-foreground">{(usage.characterLimit > 0 ? usage.characterCount / usage.characterLimit * 100 : 0).toFixed(1)}% 사용</p>}
        {usage.apiKeyCharacterCount !== null && <p className="mt-2 text-caption text-muted-foreground">현재 키 <span className="font-mono">{usage.apiKeyCharacterCount.toLocaleString()} / {usage.apiKeyCharacterLimit === null ? '한도 미설정' : usage.apiKeyCharacterLimit.toLocaleString()}</span> 문자</p>}
        {usage.periodStart && usage.periodEnd && <p className="mt-1 text-caption text-muted-foreground">{formatAdminDate(usage.periodStart)} ~ {formatAdminDate(usage.periodEnd)}</p>}
        <p className="sr-only">조회 <span className="font-mono">{formatAdminDate(usage.checkedAt)}</span> · 사용량 반영에는 지연이 있을 수 있습니다.</p>
      </>}
    </section>
  </>;
}
