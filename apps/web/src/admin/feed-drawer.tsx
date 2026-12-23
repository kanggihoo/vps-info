/** 관리자 화면에서 현재 목록 위치를 유지한 채 Feed 상세를 전환한다. */
import { useRef, useState } from 'react';
import { Bell, ChevronLeft, ChevronRight, History, Layers, SlidersHorizontal, X } from 'lucide-react';
import type { AdminFeed } from '@trendboda/api-types';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { FeedMark } from '@/library/feed-mark';
import { AdminFeedControl } from './admin-feed-control.tsx';
import { AdminErrors } from './admin-errors.tsx';
import { AdminHistory } from './admin-history.tsx';
import { describeAdminFeed, formatAdminDate, formatInterval, nextRunLabel } from './admin-display.ts';

const tabs = [['history', '수집 기록', History], ['errors', '오류', Bell], ['settings', '설정', SlidersHorizontal]] as const;
type Tab = typeof tabs[number][0];

export type FeedSelection = { id: string; tab: Tab };
type DrawerProps = {
  feed: AdminFeed;
  tab: Tab;
  feeds: AdminFeed[];
  unread: number;
  onSelect: (selection: FeedSelection) => void;
  onClose: () => void;
  restoreFocus: () => void;
  refresh: () => Promise<void>;
};

/** 닫힘 애니메이션이 끝나면 목록의 원래 행에 포커스를 돌린다. */
export function FeedDrawer({ feed, feeds, tab, unread, onSelect, onClose, restoreFocus, refresh }: DrawerProps) {
  const title = useRef<HTMLHeadingElement>(null);
  const [open, setOpen] = useState(true);
  const index = feeds.findIndex(({ id }) => id === feed.id);
  const previous = feeds[index - 1];
  const next = feeds[index + 1];
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogContent showCloseButton={false} className="admin-drawer" aria-describedby="admin-description"
      onOpenAutoFocus={(event) => { event.preventDefault(); title.current?.focus({ preventScroll: true }); }}
      onCloseAutoFocus={(event) => { event.preventDefault(); onClose(); restoreFocus(); }}>
      <header className="border-b px-4 pt-2 sm:px-6 sm:pt-4">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-caption text-muted-foreground"><Layers />Feed 상세</span>
          <div className="flex items-center gap-1">
            <Button size="icon-sm" variant="ghost" aria-label="이전 Feed" disabled={!previous} onClick={() => onSelect({ id: previous.id, tab })}><ChevronLeft /></Button>
            <Button size="icon-sm" variant="ghost" aria-label="다음 Feed" disabled={!next} onClick={() => onSelect({ id: next.id, tab })}><ChevronRight /></Button>
            <DialogClose asChild><Button size="sm" variant="ghost"><X />닫기</Button></DialogClose>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-3 sm:mt-6 [&>img]:size-10">
          <FeedMark id={feed.id} title={feed.title} />
          <div>
            <DialogTitle ref={title} tabIndex={-1} className="text-app-title">{feed.title}</DialogTitle>
            <p className="mt-1 font-mono text-caption text-muted-foreground">{feed.id}</p>
          </div>
        </div>
        <DialogDescription id="admin-description" className="mt-3 text-caption">
          {describeAdminFeed(feed)}{feed.rss && ' · RSS'} · {feed.kind === 'ranked' ? '순위 변동을 기록합니다.' : '새 글을 발견하면 저장합니다.'}
        </DialogDescription>
        <nav className="mt-3 flex gap-3 sm:gap-6" aria-label="Feed 상세 메뉴">
          {tabs.map(([key, label, Icon]) => <Button key={key} variant="ghost" aria-pressed={key === tab}
            className="admin-tab" onClick={() => onSelect({ id: feed.id, tab: key })}>
            <Icon className="max-sm:hidden" />{label} {key === 'errors' && unread > 0 && <span className="font-mono text-warn-ink">{unread}</span>}
          </Button>)}
        </nav>
      </header>
      <AdminFeedControl key={feed.id} feed={feed} onChanged={refresh}>
        {tab === 'history' ? <>
          <dl className="mb-4 grid grid-cols-2 gap-4 rounded-lg border bg-card p-4 text-body-sm-medium">
            {[
              ['최근 성공', formatAdminDate(feed.lastSuccessAt)], ['다음 수집', nextRunLabel(feed)],
              ['수집 주기', feed.scheduledExternally ? '맥에서 요청' : formatInterval(feed.intervalMinutes)],
              ['원문 자동 저장', !feed.prefetchContentSupported ? '미지원' : !feed.prefetchContent ? '꺼짐' : feed.paused ? '일시정지' : '켜짐'],
            ].map(([label, value]) => <div key={label}>
              <dt className="mb-1 text-caption text-muted-foreground">{label}</dt>
              <dd className="tabular-nums">{value}</dd>
            </div>)}
          </dl>
          <AdminHistory feedId={feed.id} title={feed.title} latestAttempt={feed.latestAttempt} onRead={refresh} />
        </> : tab === 'errors' ? <AdminErrors feedId={feed.id} onRead={refresh}
          extractionFailures={feed.extractionFailureCount} enabled={feed.prefetchContent && !feed.paused && feed.prefetchContentSupported} /> : undefined}
      </AdminFeedControl>
    </DialogContent>
  </Dialog>;
}
