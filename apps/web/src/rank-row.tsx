/**
 * 순위표의 한 줄. 넓은 칸에서는 비교표의 열로, 640px 이하의 칸(접힌 비교표, 모아 보기의 카드, 축 나란히의 칸)에서는 좁은 목록 모양으로 그린다.
 * 모양은 화면이 아니라 감싼 `@container/list`의 폭이 정한다(DESIGN.md).
 */
import { useState } from 'react';
import type { EntryView } from '@trendboda/api-types';
import { cn } from 'cn';
import { BookmarkFailure, BookmarkToggle } from './bookmark-toggle.tsx';
import { useEntryChanges } from './entry-changes.tsx';
import { readNumber, readString } from './entry-meta.tsx';
import { RankMovementMark } from './rank-movement-mark.tsx';
import { BIG_MOVE, isRanked, metricChange, rankChange, type RankRowEntry } from './rank-order.ts';

const numberFormatter = new Intl.NumberFormat('en');
const compactNumberFormatter = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

/** 만 이상은 줄여 적는다. */
function formatCount(value: number): string {
  return (Math.abs(value) >= 10_000 ? compactNumberFormatter : numberFormatter).format(value);
}

/** 늘거나 준 양. 늘었으면 `+`를 붙인다. */
export function formatChange(value: number): string {
  return `${value > 0 ? '+' : ''}${formatCount(value)}`;
}

/** 비교표의 열과 막대를 그리는 데 쓰는 값. 줄마다 같고, 값이 하나도 없는 열은 `false`다. */
export type RankColumns = { language: boolean; stars: boolean; change: boolean; comments: boolean; maxMetric: number };

/** 비교표 열 이름 줄과 각 줄이 함께 쓰는 격자. 열 구성은 표가 CSS 변수로 넘긴다. */
export const RANK_GRID_CLASSES = '@min-[641px]/list:grid-cols-(--rank-columns-compact) @min-[641px]/list:gap-x-3.5 @min-[641px]/list:px-5 @min-[1000px]/list:grid-cols-(--rank-columns) @min-[1000px]/list:gap-x-4';

/** 넓은 칸에서만 보이는 숫자 열. 보이는 폭은 쓰는 곳에서 정한다. */
const NUMBER_CELL_CLASSES = 'hidden truncate text-right font-mono text-numeric-sm tabular-nums text-foreground';
const WIDE_CELL_CLASSES = `${NUMBER_CELL_CLASSES} @min-[641px]/list:block`;

type RankRowProps = {
  entry: RankRowEntry;
  metricKey: string;
  /** 비교표일 때만 준다. 모아 보기와 축 나란히는 늘 좁은 모양이라 비운다. */
  columns?: RankColumns;
  mostlyNew: boolean;
  /** 빠진 Entry의 예전 순위 앞에 적을 기준 이름. */
  baselineName: string;
  href: string;
  selected: boolean;
  /** 다른 칸에서 가리키는 항목과 같은 항목인지(축 나란히). */
  highlighted?: boolean;
  onSelect: (selectedEntry: EntryView) => void;
};

export function RankRow({ entry: loadedEntry, metricKey, columns, mostlyNew, baselineName, href, selected, highlighted = false, onSelect }: RankRowProps) {
  const { withChanges } = useEntryChanges();
  const entry = withChanges(loadedEntry);
  const [bookmarkFailed, setBookmarkFailed] = useState(false);
  const metrics = isRanked(entry) ? entry.metrics : null;
  const metric = readNumber(metrics, metricKey);
  const change = metricChange(entry, metricKey);
  const comments = readNumber(metrics, 'commentCount');
  // 점수·댓글 수·스타 수는 처음 봤을 때의 값(`extra`) 대신 최신 수치로 덮는다.
  const entryWithMetrics: EntryView = isRanked(entry) ? { ...entry, extra: { ...entry.extra, ...entry.metrics } } : entry;
  const stars = readNumber(entryWithMetrics.extra, 'stars');
  const movedFar = Math.abs(rankChange(entry) ?? 0) >= BIG_MOVE;
  const description = entry.summary ?? [new URL(entry.url).hostname, entry.author].filter(Boolean).join(' · ');

  return (
    <li
      className={cn(
        'group/row relative grid min-h-13 grid-cols-[40px_minmax(0,1fr)_auto_auto] items-center gap-x-3 py-1 pr-4 pl-4',
        'transition-colors duration-150 ease-out motion-reduce:transition-none',
        columns && RANK_GRID_CLASSES,
        selected ? 'bg-sidebar-accent' : highlighted ? 'bg-accent' : 'hover:bg-accent',
      )}
      data-entry-url={entry.url}
    >
      <div className={cn('flex flex-col items-center gap-0.5', columns && '@min-[641px]/list:grid @min-[641px]/list:grid-cols-[34px_auto] @min-[641px]/list:justify-start @min-[641px]/list:gap-2')}>
        {isRanked(entry) ? (
          <>
            <span className="font-mono text-entry-title tabular-nums text-foreground @min-[641px]/list:text-right">{entry.rank}<span className="sr-only">위</span></span>
            <span className="flex flex-col items-center @min-[641px]/list:items-start">
              <RankMovementMark rankedEntry={entry} mostlyNew={mostlyNew} />
              {columns && movedFar && <span className="hidden text-micro-uppercase font-normal tracking-normal whitespace-nowrap text-muted-foreground @min-[641px]/list:block">{entry.previousRank}위에서</span>}
            </span>
          </>
        ) : (
          <>
            <span className="font-mono text-entry-title font-normal tabular-nums text-muted-foreground @min-[641px]/list:text-right">{entry.previousRank}<span className="sr-only">위</span></span>
            <span className="text-micro-uppercase tracking-normal text-muted-foreground">{baselineName}</span>
          </>
        )}
      </div>

      <div className="min-w-0">
        <a
          data-navigation-item={`entry:${entry.id}`}
          className={cn(
            'scroll-my-12 line-clamp-1 text-body-sm-medium break-all outline-none',
            "after:absolute after:inset-0 after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset",
            entry.openedAt && !selected ? 'text-muted-foreground' : 'text-foreground',
          )}
          href={href}
          aria-current={selected ? 'true' : undefined}
          onClick={() => onSelect(entryWithMetrics)}
        >
          {entry.translatedTitle ?? entry.title}
        </a>
        <p className="line-clamp-1 text-caption break-all text-muted-foreground">{entry.translatedSummary ?? description}</p>
        {bookmarkFailed && <BookmarkFailure />}
      </div>

      {columns?.language && <span className={cn(WIDE_CELL_CLASSES, 'text-left font-sans text-caption')}>{readString(entryWithMetrics.extra, 'language')}</span>}
      {columns?.stars && <span className={`${NUMBER_CELL_CLASSES} @min-[1000px]/list:block`}>{stars !== undefined && formatCount(stars)}</span>}

      <div className={cn('text-right font-mono text-numeric-sm tabular-nums', columns && '@min-[1000px]/list:grid @min-[1000px]/list:grid-cols-[58px_minmax(0,1fr)] @min-[1000px]/list:items-center @min-[1000px]/list:gap-2.5')}>
        {metric !== undefined && (
          <>
            <span className="block font-semibold text-foreground">{metricKey === 'starsGained' ? formatChange(metric) : formatCount(metric)}</span>
            {change !== undefined && change !== 0 && (
              <span className={cn('block text-numeric-badge font-normal text-muted-foreground', columns && '@min-[641px]/list:hidden')}>{formatChange(change)}</span>
            )}
            {columns && <MetricBar metric={metric} change={change} maxMetric={columns.maxMetric} />}
          </>
        )}
      </div>
      {columns?.change && <span className={WIDE_CELL_CLASSES}>{change !== undefined && change !== 0 && formatChange(change)}</span>}
      {columns?.comments && <span className={WIDE_CELL_CLASSES}>{comments !== undefined && numberFormatter.format(comments)}</span>}

      <BookmarkToggle entry={entry} onFailedChange={setBookmarkFailed} className="-mx-1.5" />
    </li>
  );
}

/** 대표 수치의 막대. 길이는 그 순위표의 최댓값 대비이고, 기준 이후 늘어난 만큼만 진하게 칠한다. */
function MetricBar({ metric, change, maxMetric }: { metric: number; change: number | undefined; maxMetric: number }) {
  const gained = Math.max(0, Math.min(change ?? 0, metric));
  const toWidth = (value: number) => `${(Math.max(0, value) / maxMetric) * 100}%`;
  return (
    <span className="mt-1 hidden h-1 justify-end overflow-hidden rounded-xs @min-[641px]/list:flex @min-[1000px]/list:mt-0 @min-[1000px]/list:h-2 @min-[1000px]/list:justify-start" aria-hidden>
      <span className="bg-subtle-foreground opacity-45" style={{ width: toWidth(metric - gained) }} />
      {gained > 0 && <span className="bg-foreground" style={{ width: toWidth(gained) }} />}
    </span>
  );
}
