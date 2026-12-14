/** 마감일과 내 목표일로 공고를 찾는다. 시간순 목록과 달리 스크롤로 읽음 위치를 바꾸지 않는다. */
import { CalendarCheck, ChevronDown, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useState } from 'react';
import type { EntryView, FeedSummary } from '@trendboda/api-types';
import { Button } from '@/components/ui/button';
import { useEntryChanges } from '@/entry/entry-changes';
import { EntryPreview } from '@/entry/entry-preview';
import type { EntrySelectionProps } from '@/entry/entry-selection';
import { getTodayInKorea } from '@/entry/job-deadline';
import { FeedMark } from '@/library/feed-mark';
import { EmptyMessage, EntryListSkeleton, LoadError } from '@/load-states';
import { readString } from '@/lib/read-entry-value';
import { dueLabel, isContest, jobDeadline, monthGrid } from './job-dates.ts';
import { usePlans } from './plans.ts';
import { useVacancies } from './use-vacancies.ts';

const categories = ['전체', '채용', '공모전', '내 일정'] as const;
type Category = typeof categories[number];
type Status = 'open' | 'undated' | 'past';
const states: Status[] = ['open', 'undated', 'past'];

function dayLabel(date: string) {
  const [, month, day] = date.split('-');
  return Number(month) + '월 ' + Number(day) + '일';
}

function Calendar({ month, counts, today, selection, choose }: {
  month: string; counts: Map<string, number>; today: string; selection: string; choose: (value: string) => void;
}) {
  const [folded, setFolded] = useState(false);
  const grid = monthGrid(month);
  return <>
    <div className="flex items-center gap-1 py-1">
      <Button variant="ghost" size="sm" className="px-1" aria-expanded={!folded} onClick={() => setFolded(!folded)}>
        {folded ? <ChevronRight /> : <ChevronDown />}{month.slice(0, 4)}년 {Number(month.slice(5))}월
      </Button>
      <Button className="ml-auto" variant="outline" size="sm" onClick={() => { setFolded(false); choose(''); }}>오늘</Button>
      {([-1, 1] as const).map(step => <Button key={step} variant="ghost" size="icon-sm" aria-label={step < 0 ? '이전 달' : '다음 달'}
        onClick={() => { setFolded(false); choose(monthGrid(month, step).month); }}>
        {step < 0 ? <ChevronLeft /> : <ChevronRight />}
      </Button>)}
    </div>
    {!folded && <div className="month-grid">
      {'일월화수목금토'.split('').map(day => <span key={day}>{day}</span>)}
      {grid.days.map((date, index) => {
        const count = counts.get(date) ?? 0;
        return <Button key={date} variant="ghost" style={index === 0 ? { gridColumnStart: grid.column } : undefined}
          disabled={!count} aria-current={date === today ? 'date' : undefined} aria-pressed={selection === date}
          aria-label={dayLabel(date) + ' ' + count + '건'} onClick={() => choose(selection === date ? '' : date)}>
          {index + 1}{count > 0 && <small>{count}</small>}
        </Button>;
      })}
    </div>}
  </>;
}

function Vacancy({ entry, name, date, label, saved, selectedEntryId, onSelectEntry, makeEntryHref }: EntrySelectionProps & {
  entry: EntryView; name: string; date: string; label: string; saved: boolean;
}) {
  const location = readString(entry.extra, 'location');
  const career = readString(entry.extra, 'career');
  return <a data-navigation-item={`entry:${entry.id}`} href={makeEntryHref(entry.id)} aria-current={selectedEntryId === entry.id ? 'true' : undefined}
    className="vacancy library-row" onClick={() => onSelectEntry({ entry })}>
    <span className="flex min-w-0 items-center gap-2 text-caption text-muted-foreground">
      <FeedMark id={entry.feedId} title={name} /><span className="truncate">{entry.author || name}</span>
      <span className="ml-auto max-w-1/2 shrink-0 truncate font-semibold text-brand-ink">{label}</span>
    </span>
    <strong className="line-clamp-2 text-entry-title break-words">{entry.translatedTitle ?? entry.title}</strong>
    <span className="flex gap-2 text-caption text-muted-foreground">
      <span className="truncate">{[location, career].filter(Boolean).join(' · ') || name}</span>
      {saved && <CalendarCheck aria-label="내 일정에 저장됨" className="size-4 shrink-0 text-brand-ink" />}
      {date && <span className="ml-auto shrink-0">{dayLabel(date)}</span>}
    </span>
  </a>;
}

/** 날짜를 누르면 그날의 공고만, 내 일정을 누르면 저장한 공고만 남긴다. */
export function JobsCalendar({ feeds, ...selection }: EntrySelectionProps & { feeds: FeedSummary[] }) {
  const plans = usePlans();
  const { withChanges } = useEntryChanges();
  const data = useVacancies(feeds, [...plans.keys()]);
  const [category, setCategory] = useState<Category>('전체');
  const [status, setStatus] = useState<Status>('open');
  const [range, setRange] = useState('');
  const [limit, setLimit] = useState(50);
  const today = getTodayInKorea();
  if (!data.rows && !data.failed) return <EntryListSkeleton />;
  const entries = (data.rows ?? []).map(withChanges);
  const groups = {
    전체: entries, 채용: entries.filter(entry => !isContest(entry)), 공모전: entries.filter(isContest),
    '내 일정': entries.filter(entry => plans.has(entry.id)),
  };
  const planning = category === '내 일정';
  const rows = groups[category];
  const dateOf = (entry: EntryView) => planning ? plans.get(entry.id)?.day ?? '' : jobDeadline(entry);
  const counts = new Map<string, number>();
  const totals = { open: 0, undated: 0, past: 0 };
  const bucket = (date: string) => !date ? 'undated' : date < today ? 'past' : 'open';
  for (const row of rows) {
    const date = dateOf(row);
    totals[bucket(date)]++;
    if (date) counts.set(date, (counts.get(date) ?? 0) + 1);
  }
  const active = totals[status] ? status : states.find(state => totals[state]) ?? 'open';
  const ordered = rows.filter(row => range ? dateOf(row).startsWith(range) : bucket(dateOf(row)) === active)
    .sort((left, right) => (!range && active === 'past' ? -1 : 1) * dateOf(left).localeCompare(dateOf(right)) || right.id - left.id);
  const month = (range || (planning && ordered[0] ? dateOf(ordered[0]) : today)).slice(0, 7);
  const labels = { open: planning ? '예정' : '마감순', undated: '상시·미정', past: planning ? '지난 일정' : '마감' };
  function choose(value: string) {
    setRange(value);
    setLimit(50);
    if (selection.selectedEntryId) window.location.hash = '#/jobs';
  }
  return <div className="jobs-calendar flex h-full flex-col">
    <EntryPreview entry={ordered[0]} job title={feeds.find(feed => feed.id === ordered[0]?.feedId)?.title ?? '모집'}
      href={selection.makeEntryHref} onOpen={entry => selection.onSelectEntry({ entry })} />
    <header className="shrink-0 overflow-auto border-b px-4">
      <h2 className="py-3 text-app-title">모집 달력</h2>
      <div className="calendar-pills justify-between border-y">
        {categories.map(name => <Button key={name} variant="ghost" aria-label={`${name} ${groups[name].length}건`} aria-pressed={name === category}
          onClick={() => { setCategory(name); setStatus('open'); choose(''); }}>
          {name}<span>{groups[name].length}</span>
        </Button>)}
      </div>
      <Calendar month={month} today={today} selection={range} counts={counts} choose={choose} />
      <div className="calendar-pills border-t">
        {range ? <Button variant="ghost" aria-pressed onClick={() => choose('')}>
          {range.length === 7 ? Number(month.slice(5)) + '월 전체' : dayLabel(range)} · {ordered.length}건<X />
        </Button> : states.filter(state => totals[state]).map(state => <Button key={state} variant="ghost" aria-label={`${labels[state]} ${totals[state]}건`} aria-pressed={state === active}
          onClick={() => { setStatus(state); choose(''); }}>{labels[state]}<span>{totals[state]}</span></Button>)}
      </div>
    </header>
    <div className="min-h-0 flex-1 overflow-auto p-2" key={[category, range, active].join(':')}>
      {data.failed && <LoadError message="공고를 불러오지 못했습니다." onRetry={data.retry} />}
      {data.hasMore && !data.failed && <Button className="w-full" variant="outline" disabled={data.busy} onClick={data.loadMore}>
        {data.busy ? '이전 공고를 불러오는 중' : '이전 공고 더 불러오기'}
      </Button>}
      {!ordered.length && !data.failed && <EmptyMessage>{planning ? '공고 상세에서 목표일을 저장하면 여기에 모입니다.' : '공고가 없습니다. 다른 날짜를 선택하세요.'}</EmptyMessage>}
      {ordered.slice(0, limit).map(entry => <Vacancy key={entry.id} entry={entry} name={feeds.find(feed => feed.id === entry.feedId)?.title ?? entry.feedId}
        date={dateOf(entry)} label={planning ? plans.get(entry.id)?.label ?? '' : dueLabel(entry, today)} saved={plans.has(entry.id)} {...selection} />)}
      {ordered.length > limit && <Button variant="ghost" className="w-full" onClick={() => setLimit(limit + 50)}>공고 50개 더 보기</Button>}
    </div>
  </div>;
}
