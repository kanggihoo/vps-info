/** Feed 표의 설정, 수동 수집과 삭제 전 확인(ADR-0017). */
import { useState } from 'react';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { Ellipsis, Play, SlidersHorizontal, Trash2 } from 'lucide-react';
import type { AdminFeed } from '@trendboda/api-types';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { TableCell } from '@/components/ui/table';
import { apiClient } from '@/api-client';

function FeedSwitch({ label, checked, pending, waiting, toggle }: {
  label: string; checked: boolean; pending: boolean; waiting?: boolean; toggle: () => void;
}) {
  return <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 md:min-h-8">
    <Switch checked={checked} aria-label={label} disabled={pending} onCheckedChange={toggle}
      className="shadow-none after:-inset-y-3.5 data-checked:bg-foreground data-unchecked:bg-muted-foreground dark:data-unchecked:bg-muted-foreground" />
    {waiting ? '켜짐 · 대기' : checked ? '켜짐' : '꺼짐'}
  </label>;
}

const menuItem = 'min-h-11 cursor-pointer text-caption md:min-h-9';

/** 같은 행에서 처리 중인 작업이 끝나면 새 상태를 읽고 다음 조작을 허용한다. */
export function FeedActions({ feed, settings, refresh, onDeleted }: {
  feed: AdminFeed; settings: () => void; refresh: () => Promise<void>; onDeleted?: (id: string) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState<AdminFeed>();
  const running = feed.latestAttempt?.status === 'running';
  const busy = running || Boolean(feed.manualRequestedAt);
  const act = async (action: () => Promise<unknown>) => {
    setPending(true);
    setError('');
    try {
      await action();
      await refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '변경하지 못했습니다. 다시 시도하세요.');
    } finally { setPending(false); }
  };
  const cancel = () => { setRemoving(undefined); setError(''); };
  const remove = async ({ id, entryCount, bookmarkCount }: AdminFeed) => {
    await apiClient.deleteAdminFeed({ id, entryCount, bookmarkCount });
    cancel();
    onDeleted?.(id);
  };
  return <>
    <TableCell className="admin-auto" data-control="">
      {feed.scheduledExternally ? <><span className="md:hidden">자동 수집</span>맥 연동</> : <><span className="md:hidden">자동 수집</span>
        <FeedSwitch label={feed.title + ' 자동 수집'} checked={!feed.paused} pending={pending}
          toggle={() => void act(() => apiClient.updateAdminFeed(feed.id, { paused: !feed.paused }))} /></>}
    </TableCell>
    <TableCell className="admin-prefetch" data-control="">
      <span className="md:hidden">원문 자동 저장</span>
      {feed.prefetchContentSupported ? <FeedSwitch label={feed.title + ' 원문 자동 저장'} checked={feed.prefetchContent}
        pending={pending} waiting={feed.paused && feed.prefetchContent}
        toggle={() => void act(() => apiClient.updateAdminFeed(feed.id, { prefetchContent: !feed.prefetchContent }))} />
        : <span className="text-muted-foreground">미지원</span>}
    </TableCell>
    <TableCell className="admin-progress text-right font-mono tabular-nums">
      {feed.prefetchContentSupported ? <><span className="font-sans md:hidden">원문 </span>
        {feed.storedCount.toLocaleString('ko-KR')} / {feed.entryCount.toLocaleString('ko-KR')}</> : '—'}
    </TableCell>
    <TableCell className="admin-menu" data-control="">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" disabled={pending} aria-label={feed.title + ' 관리'}><Ellipsis /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={4} className="min-w-36 rounded-lg border shadow-none [&_svg]:stroke-[1.5]">
          <DropdownMenuItem className={menuItem} onSelect={settings}><SlidersHorizontal />상세 설정</DropdownMenuItem>
          <DropdownMenuItem className={menuItem} disabled={busy} onSelect={() => void act(() => apiClient.requestFeedFetch(feed.id))}>
            <Play />{running ? '실행 중' : busy ? '요청됨' : '지금 수집'}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className={menuItem} variant="destructive" disabled={running} onSelect={() => { setError(''); setRemoving(feed); }}>
            <Trash2 />완전 삭제
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {error && !removing && <p role="alert" className="max-w-32 text-caption whitespace-normal text-destructive">{error}</p>}
      {removing && <Dialog open onOpenChange={(open) => { if (!open && !pending) cancel(); }}>
        <DialogContent showCloseButton={false} className="admin-panel gap-4">
          <DialogTitle className="text-app-title">{removing.title} 완전 삭제</DialogTitle>
          <DialogDescription className="text-body-sm">
            Entry {removing.entryCount.toLocaleString('ko-KR')}개, 저장된 원문 {removing.storedCount.toLocaleString('ko-KR')}개,
            Bookmark {removing.bookmarkCount.toLocaleString('ko-KR')}개와 번역, 읽음·수집·오류·순위 기록을 모두 삭제합니다.
            이 Feed는 자동으로 다시 등록되지 않으며 삭제를 되돌릴 수 없습니다.
          </DialogDescription>
          {error && <p role="alert" className="text-caption text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={pending} onClick={cancel}>취소</Button>
            <Button variant="destructive" disabled={pending} onClick={() => void act(() => remove(removing))}>
              {pending ? '삭제 중' : '완전 삭제'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>}
    </TableCell>
  </>;
}
