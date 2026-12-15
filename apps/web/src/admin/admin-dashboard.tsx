/** 수집 일정과 미확인 오류, 검색한 Feed의 상세를 한 화면에서 확인한다. */
import { useEffect, useRef, useState } from 'react';
import { Bell, CalendarClock, ChevronRight, CircleAlert, CircleCheck, CirclePause, Clock3, Laptop, Search } from 'lucide-react';
import type { AdminFeed, AdminOverview } from '@trendboda/api-types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { FeedMark } from '@/library/feed-mark';
import { cn } from 'cn';
import { delayed, describeAdminFeed, formatAdminDate, formatInterval, isAutomatic, nextRunLabel, remaining, upcoming } from './admin-display.ts';
import { FeedDrawer, type FeedSelection } from './feed-drawer.tsx';

const filters = [
  ['all', '전체', () => true],
  ['auto', '자동 수집', isAutomatic],
  ['paused', '일시정지', (feed: AdminFeed) => feed.paused],
  ['wanted', '원티드', (feed: AdminFeed) => feed.scheduledExternally],
] as const;

function Countdown({ target }: { target: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= target) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [target]);
  return <span className="font-mono text-muted-foreground tabular-nums">{remaining(target, now)}</span>;
}

type Select = (feed: AdminFeed, errors?: boolean) => void;

function FeedTable({ feeds, checkedAt, external, counts, select, selected }: {
  feeds: AdminFeed[]; checkedAt: number; external: boolean; counts: Map<string, number>; select: Select; selected?: string;
}) {
  if (!feeds.length) return null;
  return <section aria-label={external ? '원티드' : 'Feed별 수집 현황'} className="mb-6">
    {external && <div className="mb-3 flex flex-wrap items-center gap-2">
      <h2 className="text-app-title">원티드</h2><p className="text-caption text-muted-foreground">맥에서 수집을 시작합니다. 직접 요청할 때도 맥의 프록시가 필요합니다.</p>
    </div>}
    <div className="admin-table">
      <Table className="text-caption">
        <TableHeader><TableRow>
          <TableHead>Feed</TableHead><TableHead>상태</TableHead><TableHead>{external ? '요청 방식' : '수집 주기'}</TableHead>
          <TableHead>최근 성공</TableHead><TableHead>다음 수집</TableHead><TableHead>원문 저장</TableHead><TableHead aria-label="상세" />
        </TableRow></TableHeader>
        <TableBody>{feeds.map((feed) => {
          const unread = counts.get(feed.id) ?? 0;
          const late = delayed(feed, checkedAt);
          const status = describeAdminFeed(feed);
          const warning = late || status.includes('실패');
          const Icon = warning ? CircleAlert : feed.paused ? CirclePause : external ? Laptop : status === '정상' ? CircleCheck : Clock3;
          return <TableRow key={feed.id} data-state={feed.id === selected ? 'selected' : undefined}
            className="cursor-pointer" onClick={() => select(feed)}>
            <TableCell>
              <div className="flex items-center gap-1">
                <button type="button" className="flex min-h-11 items-center gap-2 text-left text-body-sm-medium whitespace-normal focus-visible:ring-2 focus-visible:ring-ring md:min-h-9 md:gap-3 [&>img]:size-6"
                  id={`manage-${feed.id}`} aria-haspopup="dialog" aria-label={feed.title + ' 상세 보기'}>
                  <FeedMark id={feed.id} title={feed.title} />{feed.title}
                </button>
                {unread > 0 && <Button variant="ghost" size="sm" className="text-warn-ink" aria-haspopup="dialog"
                  aria-label={`${feed.title} 미확인 오류 ${unread}건`} onClick={(event) => { event.stopPropagation(); select(feed, true); }}>
                  <Bell /><span className="font-mono tabular-nums">{unread}</span>
                </Button>}
              </div>
            </TableCell>
            <TableCell><span className={cn('flex items-center gap-1.5', warning && 'text-destructive')}>
              <Icon className="size-4 max-md:hidden" />{late ? '수집 지연' : status}</span></TableCell>
            <TableCell>{external ? '맥 연동' : formatInterval(feed.intervalMinutes)}</TableCell>
            <TableCell className="font-mono tabular-nums">{formatAdminDate(feed.lastSuccessAt)}</TableCell>
            <TableCell className="font-mono tabular-nums">{!feed.paused && <span className="font-sans md:hidden">다음 수집 </span>}{nextRunLabel(feed)}</TableCell>
            <TableCell className={feed.prefetchContent ? '' : 'text-muted-foreground'}>{!feed.prefetchContentSupported ? '미지원' : feed.prefetchContent ? '켜짐' : '꺼짐'}</TableCell>
            <TableCell><ChevronRight className="size-4.5 text-muted-foreground" /></TableCell>
          </TableRow>;
        })}</TableBody>
      </Table>
    </div>
  </section>;
}

/** 자동 수집이 멈춰도 읽지 않은 실패를 찾을 수 있게 상태와 읽음 표시를 분리한다. */
export function AdminDashboard({ overview, checkedAt, refresh }: {
  overview: AdminOverview; checkedAt: number; refresh: () => Promise<void>;
}) {
  const { feeds, unreadErrors } = overview;
  const [selection, setSelection] = useState<FeedSelection>();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<typeof filters[number][0]>('all');
  const [dueIds, setDueIds] = useState<string[]>();
  const origin = useRef<{ id: string; top?: number } | null>(null);
  const counts = new Map<string, number>();
  for (const issue of unreadErrors) counts.set(issue.feedId, (counts.get(issue.feedId) ?? 0) + issue.count);
  // 현재 실패가 미확인 요약에도 있으면 원인과 읽지 않은 횟수를 한 줄에 보여 준다.
  const active = feeds.filter((feed) => delayed(feed, checkedAt) || (!feed.paused && feed.latestAttempt?.status === 'failed'));
  const activeIds = new Set(active.map((feed) => feed.latestAttempt?.id));
  const otherErrors = unreadErrors.filter((issue) => issue.attemptId === null || !activeIds.has(issue.attemptId));
  const next = upcoming(feeds, checkedAt);
  const found = feeds.filter((feed) => (feed.title + ' ' + feed.id).toLowerCase().includes(query.trim().toLowerCase()));
  const matches = filters.find(([key]) => key === filter)![2];
  const visible = found.filter((feed) => matches(feed) && (!dueIds || dueIds.includes(feed.id)))
    .sort((a, b) => Number(a.scheduledExternally) - Number(b.scheduledExternally));
  const selected = feeds.find(({ id }) => id === selection?.id);
  const reset = () => { setDueIds(undefined); setQuery(''); setFilter('all'); };
  const select: Select = (feed, errors = false) => {
    if (!visible.includes(feed)) reset();
    origin.current = { id: feed.id, top: document.getElementById('manage-' + feed.id)?.getBoundingClientRect().top };
    setSelection({ id: feed.id, tab: errors ? 'errors' : 'history' });
  };
  function restoreFocus() {
    const source = origin.current;
    const element = document.getElementById('manage-' + source?.id);
    const main = element?.closest('main');
    if (source?.top !== undefined && main && element) main.scrollTop += element.getBoundingClientRect().top - source.top;
    (element ?? document.getElementById('admin-search'))?.focus({ preventScroll: true });
  }
  return <>
    <section aria-label="수집 일정과 미확인 오류" className="admin-summary">
      {active.map((feed) => {
        const issue = unreadErrors.find((item) => item.attemptId === feed.latestAttempt?.id);
        const late = delayed(feed, checkedAt);
        return <div key={feed.id} className="text-destructive">
          <h2><CircleAlert />{late ? '수집 지연' : '수집 실패'}</h2>
          <p><time>{formatAdminDate(late ? feed.nextRunAt : feed.latestAttempt?.startedAt ?? null)}</time>
            <Button size="sm" variant="ghost" onClick={() => select(feed, Boolean(issue))}>{feed.title}</Button>
            {issue && <span className="text-warn-ink">미확인 {issue.count}건</span>}
            <span>{late && '예정 시각보다 5분 이상 지연됐습니다. '}{feed.latestAttempt?.status === 'failed' && feed.latestAttempt.errorMessage}</span>
          </p>
        </div>;
      })}
      {next.length > 0 && <div><h2><CalendarClock />다음 수집</h2>
        <p><time>{formatAdminDate(next[0].nextRunAt)}</time>
          {next.length === 1 ? <strong>{next[0].title}</strong> :
            <Button variant="ghost" size="sm" onClick={() => { reset(); setDueIds(next.map(({ id }) => id)); }}>
              {next[0].title} 외 {next.length - 1}개<ChevronRight />
            </Button>}
          <Countdown key={next[0].nextRunAt} target={Date.parse(next[0].nextRunAt)} /></p>
      </div>}
      {otherErrors.length > 0 && <div><h2 className="text-warn-ink"><Bell />미확인 오류 {otherErrors.reduce((sum, row) => sum + row.count, 0)}건</h2>
        <div>{otherErrors.map((issue) => {
          const feed = feeds.find((item) => item.id === issue.feedId);
          return feed && <p key={issue.id}>
            <time>{formatAdminDate(issue.occurredAt)}</time>
            <Button variant="ghost" size="sm" onClick={() => select(feed, true)}>{feed.title}</Button>
            <span>{issue.entryId ? '원문 저장 실패' : '수집 실패'} {issue.count > 1 && `${issue.count}건 중 최근 오류`} · {issue.message}</span>
          </p>;
        })}</div>
      </div>}
    </section>
    <div className="admin-toolbar">
      <fieldset aria-label="Feed 필터" className="flex justify-between gap-0 sm:gap-1">
        {filters.map(([key, label, include]) => <Button key={key} variant="ghost" size="sm" aria-pressed={filter === key && !dueIds}
          onClick={() => { setFilter(key); setDueIds(undefined); }}>
          {label} <span className="font-mono text-numeric-badge">{found.filter(include).length}</span>
        </Button>)}
      </fieldset>
      <label htmlFor="admin-search" className="relative order-first w-full lg:order-last lg:w-60">
        <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input id="admin-search" type="search" className="min-h-11 rounded-md pl-10 shadow-none md:min-h-9 md:text-caption"
          aria-label="Feed 이름 또는 ID 검색" placeholder="Feed 이름 또는 ID 검색" value={query} onChange={(event) => { setQuery(event.target.value); setDueIds(undefined); }} />
      </label>
    </div>
    {(dueIds || !visible.length) && <div className="mb-3 flex items-center gap-2 text-caption">
      {visible.length ? `같은 시각에 수집할 Feed ${visible.length}개` : '조건에 맞는 Feed가 없습니다.'}
      <Button size="sm" variant="outline" onClick={reset}>전체 보기</Button>
    </div>}
    {[false, true].map((external) => <FeedTable key={String(external)} external={external} checkedAt={checkedAt} counts={counts}
      feeds={visible.filter((feed) => feed.scheduledExternally === external)} select={select} selected={selected?.id} />)}
    {selection && selected && <FeedDrawer feed={selected} tab={selection.tab} feeds={visible.includes(selected) ? visible : feeds}
      unread={counts.get(selected.id) ?? 0} onSelect={setSelection} onClose={() => setSelection(undefined)}
      restoreFocus={restoreFocus} refresh={refresh} />}
  </>;
}
