/** Feed 한 행의 주기 변경·일시정지·재개·수동 요청. 원티드는 수동 요청만 제공한다(ADR-0017). */
import { Play, ToggleLeft, ToggleRight } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { AdminFeed } from '@trendboda/api-types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiClient } from '@/api-client';
import { formatAdminDate, previewNextRunAt } from './admin-display.ts';

/** Feed 조치 버튼을 제공하고 변경 결과를 즉시 상위 상태 조회에 반영한다. */
export function AdminFeedControl({ feed, onChanged, children }: { children?: ReactNode; feed: AdminFeed; onChanged: () => Promise<void> }) {
  const [interval, setIntervalInput] = useState(String(feed.intervalMinutes));
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [previousInterval, setPreviousInterval] = useState(feed.intervalMinutes);
  if (previousInterval !== feed.intervalMinutes) {
    setPreviousInterval(feed.intervalMinutes);
    setIntervalInput(String(feed.intervalMinutes));
  }
  const minutes = Number(interval);
  const valid = interval.trim() !== '' && Number.isInteger(minutes) && minutes >= 1 && minutes <= 525600;
  const changed = valid && minutes !== feed.intervalMinutes;
  const busy = feed.manualRequestedAt !== null || feed.latestAttempt?.status === 'running';

  const act = async (action: () => Promise<unknown>, success: string) => {
    setPending(true);
    setMessage('');
    setFailed(false);
    try {
      await action();
      setMessage(success);
      await onChanged();
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : '변경을 반영하지 못했습니다.');
    } finally { setPending(false); }
  };

  return <>
    <div className="min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6">
      {children ?? <div className="divide-y text-body-sm">
        {feed.scheduledExternally ? <p className="pb-5">원티드는 맥에서 수집을 시작합니다. 직접 요청할 때도 맥의 프록시가 필요합니다.</p> : <>
          <div className="flex items-start justify-between gap-4 pb-5">
            <div><h3 className="text-body-sm-medium">자동 수집</h3>
              <p className="mt-1 text-caption text-muted-foreground">{feed.paused ? '재개하면 바로 수집합니다.' : '일시정지해도 직접 수집할 수 있습니다.'}</p></div>
            <Button variant="outline" size="sm" className="rounded-full text-caption shadow-none max-md:min-h-11" disabled={pending}
              onClick={() => void act(() => apiClient.updateAdminFeed(feed.id, { paused: !feed.paused }), feed.paused ? '재개했습니다.' : '자동 수집을 일시정지했습니다.')}>
              {feed.paused ? '재개' : '일시정지'}
            </Button>
          </div>
          <form className="space-y-2 py-5" onSubmit={(event) => {
            event.preventDefault();
            if (changed && !pending) void act(() => apiClient.updateAdminFeed(feed.id, { intervalMinutes: minutes }), '주기를 변경했습니다.');
          }}>
            <label htmlFor="interval" className="text-body-sm-medium">수집 주기</label>
            <div className="flex items-center gap-2">
              <Input id="interval" aria-label={`${feed.title} 수집 주기, 분`} type="number" min={1} max={525600} step={1} value={interval} disabled={pending}
                onChange={(event) => setIntervalInput(event.target.value)} aria-invalid={!valid}
                className="w-24 rounded-sm font-mono text-caption shadow-none max-md:min-h-11" />
              <span>분</span>
              <Button type="submit" variant="outline" size="sm" className="rounded-full text-caption shadow-none max-md:min-h-11" disabled={!changed || pending}>저장</Button>
            </div>
            <p className="text-caption text-muted-foreground" aria-live="polite">{!valid ? '1~525,600분 사이의 정수를 입력하세요.'
              : feed.paused ? '자동 수집을 재개할 때 적용됩니다.'
              : changed ? `저장 시 다음 ${feed.consecutiveFailures ? '재시도' : '수집'} ${formatAdminDate(previewNextRunAt(feed.consecutiveFailures, minutes))} 예상`
              : `다음 수집 ${formatAdminDate(feed.nextRunAt)}`}</p>
          </form>
        </>}
        <div className="flex items-start justify-between gap-3 pt-5">
          <div><h3 className="text-body-sm-medium">원문 자동 저장</h3>
            <p className="mt-1 text-caption text-muted-foreground">{!feed.prefetchContentSupported ? '이 Feed는 원문 자동 저장을 지원하지 않습니다.'
              : feed.paused ? '자동 수집을 재개하면 적용됩니다.' : '새 글을 먼저 저장한 뒤 과거에 수집하지 않은 원문도 차례로 저장합니다.'}</p></div>
          <Button variant="ghost" size="sm" className="rounded-full text-caption max-md:min-h-11"
            aria-label={`${feed.title} 원문 자동 저장`} aria-pressed={feed.prefetchContent}
            disabled={!feed.prefetchContentSupported || pending}
            onClick={() => void act(() => apiClient.updateAdminFeed(feed.id, { prefetchContent: !feed.prefetchContent }),
              feed.prefetchContent ? '원문 자동 저장을 껐습니다.' : '원문 자동 저장을 켰습니다.')}>
            {feed.prefetchContentSupported ? (feed.prefetchContent ? <>켜짐 <ToggleRight /></> : <>꺼짐 <ToggleLeft /></>) : '미지원'}
          </Button>
        </div>
      </div>}
    </div>
    <div className="flex items-center justify-between gap-3 border-t p-4 sm:px-6">
      {message ? <p role={failed ? 'alert' : 'status'} className={`text-caption wrap-anywhere ${failed ? 'text-destructive' : 'text-muted-foreground'}`}>{message}</p>
        : <span className="text-caption text-muted-foreground">{feed.scheduledExternally && '맥 연결이 필요합니다.'}</span>}
      <Button className="min-h-11 rounded-full bg-brand px-4 text-caption text-brand-foreground shadow-none hover:bg-brand/90" disabled={busy || pending}
        onClick={() => void act(() => apiClient.requestFeedFetch(feed.id), '수집을 요청했습니다. 차례가 되면 시작합니다.')}>
        <Play strokeWidth={1.5} />{feed.latestAttempt?.status === 'running' ? '실행 중' : feed.manualRequestedAt ? '요청됨' : '지금 수집'}
      </Button>
    </div>
  </>;
}
