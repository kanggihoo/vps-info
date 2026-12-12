/**
 * Ranked Feed 하나의 비교표(ADR-0009, ADR-0021). 최신 Rank Snapshot을 순위순으로 보여 주고,
 * 지난번에 본 순위표와 비교한 순위 변동·NEW·재진입과 수치의 변화를 표시한다(ADR-0022).
 * 열 이름으로 정렬하고 변동으로 거른다. 고른 값은 주소에 있다. Read Cursor가 없으므로 스크롤은 읽기 상태를 바꾸지 않는다.
 */
import { ChevronDown } from 'lucide-react';
import { type CSSProperties, type ReactNode, useMemo, useRef } from 'react';
import type { FeedSummary, RankSnapshotView } from '@trendboda/api-types';
import { cn } from 'cn';
import type { RankSelectionProps } from './entry-selection.ts';
import { readNumber, readString } from './entry-meta.tsx';
import { getFeedPresentation, METRIC_TITLES } from './feed-presentation.ts';
import { ListHeader } from './list-header.tsx';
import { EmptyMessage, LoadError, RankListSkeleton } from './load-states.tsx';
import { baselineName, describeBaseline, describeSinceBaseline, formatTakenAt } from './rank-baseline.ts';
import { countByFilter, isMostlyNew, metricChange, RANK_FILTERS, type RankFilter, type RankRowEntry, type RankSort, selectRankRows } from './rank-order.ts';
import { RANK_GRID_CLASSES, type RankColumns, RankRow } from './rank-row.tsx';
import { makeRankSelection, useResolveRankSelection } from './rank-selection.ts';
import type { RankOptions } from './screen-route.ts';
import { useKeepRowPosition } from './use-keep-row-position.ts';
import { useRankSnapshot, useRankViewRecorder } from './use-rank-snapshot.ts';

const nextRunFormatter = new Intl.DateTimeFormat('ko', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

const FILTER_TITLES: Record<RankFilter, string> = { new: 'NEW', up: '오름', down: '내림', same: '그대로', reentered: '재진입', dropped: '빠짐' };

type RankTableProps = RankSelectionProps & {
  feed: FeedSummary;
  /** 목록 머리의 제목. Feed Group에 든 Feed면 Group 이름이다. */
  title?: string;
  /** 목록 머리 오른쪽의 축 선택 줄. */
  axisBar?: ReactNode;
  options?: RankOptions;
  /** 정렬이나 필터를 바꾼 화면의 해시. */
  makeOptionsHref: (options: RankOptions) => string;
  /** 비교표가 펼친 Entry에 완전히 덮이지 않고 보이는지. 보여야 본 것으로 기록한다. */
  visible: boolean;
  onViewRecorded: () => void;
};

/** 값이 하나라도 있는 열만 만든다. 빠진 Entry에는 지금의 수치가 없다. */
function pickColumns(snapshot: RankSnapshotView, metricKey: string, show: RankFilter | undefined): RankColumns {
  const { entries } = snapshot;
  const hasMetrics = show !== 'dropped';
  return {
    language: entries.some((entry) => readString({ ...entry.extra, ...entry.metrics }, 'language')),
    stars: entries.some((entry) => readNumber({ ...entry.extra, ...entry.metrics }, 'stars') !== undefined),
    change: hasMetrics && entries.some((entry) => metricChange(entry, metricKey)),
    comments: hasMetrics && entries.some((entry) => readNumber(entry.metrics, 'commentCount') !== undefined),
    maxMetric: Math.max(1, ...entries.map((entry) => readNumber(entry.metrics, metricKey) ?? 0)),
  };
}

/** 열 폭. 좁은 표는 전체 스타를 빼고 막대를 숫자 밑으로 내린다. */
function makeGridStyle(columns: RankColumns): CSSProperties {
  const join = (widths: (string | false)[]) => widths.filter(Boolean).join(' ');
  return {
    '--rank-columns': join(['104px', 'minmax(0,1fr)', columns.language && '84px', columns.stars && '58px', 'minmax(170px,.46fr)', columns.change && '70px', columns.comments && '48px', '32px']),
    '--rank-columns-compact': join(['104px', 'minmax(0,1fr)', columns.language && '76px', '88px', columns.change && '60px', columns.comments && '48px', '32px']),
  } as CSSProperties;
}

const NO_ROWS: RankRowEntry[] = [];

export function RankTable({ feed, title = feed.title, axisBar, options = {}, makeOptionsHref, visible, onViewRecorded, selectedEntryId, makeEntryHref, onSelectEntry, onResolveSelection }: RankTableProps) {
  const { snapshot, loadFailed, retry } = useRankSnapshot(feed);
  const { changeMetricKey } = getFeedPresentation(feed.id, feed.group);
  const { show, sort } = options;
  const rows = useMemo(() => (snapshot ? selectRankRows(snapshot, changeMetricKey, show, sort) : NO_ROWS), [snapshot, changeMetricKey, show, sort]);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const rememberRow = useKeepRowPosition(scrollAreaRef, selectedEntryId);
  useRankViewRecorder(feed.id, snapshot?.snapshotId, visible, onViewRecorded);
  useResolveRankSelection(selectedEntryId, snapshot, rows, onResolveSelection);

  const nextRun = <span className="font-mono tabular-nums">{nextRunFormatter.format(new Date(feed.nextRunAt))}</span>;
  if (loadFailed || !snapshot?.takenAt)
    return (
      <div className="flex h-full min-h-0 flex-col">
        <ListHeader title={title} actions={axisBar} />
        {loadFailed ? <LoadError message="순위표를 불러오지 못했습니다." onRetry={retry} /> : snapshot ? <EmptyMessage>아직 순위표가 없습니다. 다음 수집은 {nextRun}입니다.</EmptyMessage> : <RankListSkeleton />}
      </div>
    );

  const mostlyNew = isMostlyNew(snapshot);
  const counts = countByFilter(snapshot);
  const columns = pickColumns(snapshot, changeMetricKey, show);
  const columnHeader = (label: string, column: RankSort | undefined) => {
    const active = show !== 'dropped' && sort === column;
    if (show === 'dropped') return label;
    return (
      <a href={makeOptionsHref({ ...options, sort: active ? undefined : column })} aria-current={active ? 'true' : undefined} className={cn('inline-flex items-center gap-0.5 rounded-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring', active && 'font-semibold text-foreground')}>
        {label}
        {active && column && <ChevronDown className="size-3.5" strokeWidth={1.5} aria-label="큰 순서" />}
      </a>
    );
  };

  return (
    <div className="@container/list flex h-full min-h-0 flex-col">
      <ListHeader
        title={title}
        actions={axisBar}
        status={<><span className="font-mono tabular-nums">{formatTakenAt(snapshot.takenAt)}</span> 수집 · <span className="font-semibold text-foreground">{describeBaseline(snapshot)}</span></>}
      >
        {RANK_FILTERS.some((filter) => counts[filter] > 0) && (
          <fieldset aria-label="변동으로 거르기" className="mt-2.5 flex flex-wrap gap-1.5">
            {RANK_FILTERS.filter((filter) => counts[filter] > 0 || filter === show).map((filter) => (
              <a
                key={filter}
                href={makeOptionsHref({ ...options, show: filter === show ? undefined : filter })}
                aria-current={filter === show ? 'true' : undefined}
                className={cn(
                  'flex items-center gap-1.5 rounded-full border border-input px-2.5 py-1 text-caption text-foreground max-md:min-h-11',
                  'transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-accent outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  filter === show && 'border-subtle-foreground bg-sidebar-accent hover:bg-sidebar-accent',
                )}
              >
                {filter === 'new' && <span className="size-2 rounded-full bg-brand" aria-hidden />}
                {FILTER_TITLES[filter]}
                <span className="font-mono text-numeric-badge font-normal tabular-nums text-muted-foreground">{counts[filter]}</span>
              </a>
            ))}
          </fieldset>
        )}
        {mostlyNew && (
          <p className="mt-2.5 rounded-md bg-muted px-2.5 py-2 text-caption text-muted-foreground">
            {describeSinceBaseline(snapshot)} <span className="font-mono tabular-nums">{snapshot.entries.length}</span>개 중 <span className="font-mono tabular-nums">{counts.new}</span>개가 새로 들어왔습니다.
          </p>
        )}
      </ListHeader>
      <div ref={scrollAreaRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none]" style={makeGridStyle(columns)} onScroll={() => rememberRow(selectedEntryId)}>
        <div className={cn('sticky top-0 z-20 grid h-8 grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-x-3 border-b bg-background pr-12 pl-4 text-caption whitespace-nowrap text-muted-foreground', RANK_GRID_CLASSES)}>
          <span className="flex gap-2.5 @min-[641px]/list:pl-2">
            {columnHeader(show === 'dropped' ? baselineName(snapshot) : '순위', undefined)}
            {counts.up + counts.down > 0 && show !== 'dropped' && <span className="hidden @min-[641px]/list:inline">{columnHeader('변동', 'move')}</span>}
          </span>
          <span>제목</span>
          {columns.language && <span className="hidden @min-[641px]/list:block">언어</span>}
          {columns.stars && <span className="hidden text-right @min-[1000px]/list:block">스타</span>}
          <span className="text-right @min-[1000px]/list:text-left">{/* 빠진 Entry에는 지금의 수치가 없다. */ show !== 'dropped' && columnHeader(METRIC_TITLES[changeMetricKey], 'metric')}</span>
          {columns.change && <span className="hidden text-right @min-[641px]/list:block">{columnHeader('변화', 'change')}</span>}
          {columns.comments && <span className="hidden text-right @min-[641px]/list:block">{columnHeader('댓글', 'comments')}</span>}
        </div>
        {rows.length === 0 ? (
          <EmptyMessage>이 조건에 맞는 줄이 없습니다. 위의 조건을 다시 누르면 전체를 봅니다.</EmptyMessage>
        ) : (
          <ol>
            {rows.map((row) => (
              <RankRow
                key={row.id}
                entry={row}
                metricKey={changeMetricKey}
                columns={columns}
                mostlyNew={mostlyNew}
                baselineName={baselineName(snapshot)}
                href={makeEntryHref(row.id)}
                selected={row.id === selectedEntryId}
                onSelect={(entry) => {
                  rememberRow(entry.id);
                  onSelectEntry(makeRankSelection(entry, snapshot, rows));
                }}
              />
            ))}
          </ol>
        )}
        <p className="px-5 pt-6 pb-10 text-center text-caption text-muted-foreground">다음 수집은 {nextRun}입니다.</p>
      </div>
    </div>
  );
}
