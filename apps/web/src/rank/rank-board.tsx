/**
 * 순위의 첫 화면인 모아 보기(ADR-0021). 정보원마다 카드 하나에 상위 5개를 보이고, 이름을 누르면 비교표로 간다.
 * 상위 5개를 본 것만으로는 순위표를 본 것으로 치지 않으므로 본 기록을 남기지 않는다(ADR-0022).
 */
import { FeedMark } from '@/library/feed-mark';
import { ChevronRight } from 'lucide-react';
import { useMemo, useRef } from 'react';
import type { FeedGroupAxis, FeedSummary } from '@trendboda/api-types';
import type { RankSelectionProps } from '@/entry/entry-selection';
import { FeedCountBadge, NewCountBadge } from '@/feed/feed-count-badge';
import { findVariantFeed, pickRowFeed, rowFeeds, rowTitle, sidebarRowKey, type SidebarRow } from '@/feed/feed-group';
import { getFeedPresentation, METRIC_TITLES } from '@/feed/feed-presentation';
import { ListHeader } from '@/list-header';
import { EmptyMessage, LoadError, RankListSkeleton } from '@/load-states';
import { PillGroup, pillClasses } from './rank-axis-bar.tsx';
import { baselineName, describeBaselineBriefly, formatTakenAt } from './rank-baseline.ts';
import { countByFilter, isMostlyNew } from './rank-order.ts';
import { RankRow } from './rank-row.tsx';
import { makeRankSelection, useResolveRankSelection } from './rank-selection.ts';
import { makeScreenHash } from '@/screen-route';
import { useKeepRowPosition } from './use-keep-row-position.ts';
import { useRankSnapshot } from './use-rank-snapshot.ts';

/** 카드에 보이는 순위 수. */
const BOARD_ROW_COUNT = 5;

type RankBoardProps = RankSelectionProps & {
  /** 순위의 사이드바 줄. 카드 순서도 이 순서다. */
  rows: SidebarRow[];
  /** 카드에서 첫 번째 축의 다른 값을 골랐을 때. 고른 변형은 사이드바와 같은 기억(`localStorage`)에 남긴다. */
  onPickVariant: (feed: FeedSummary) => void;
};

export function RankBoard({ rows, onPickVariant, selectedEntryId, ...selectionProps }: RankBoardProps) {
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const rememberRow = useKeepRowPosition(scrollAreaRef, selectedEntryId);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="board-heading"><ListHeader title="순위 모아 보기" status={`정보원별 상위 ${BOARD_ROW_COUNT}개 · Feed 이름을 누르면 비교표가 열립니다.`} /></div>
      <div
        ref={scrollAreaRef}
        className="grid min-h-0 flex-1 auto-rows-max grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] content-start gap-4 overflow-y-auto overscroll-contain p-4 [overflow-anchor:none]"
        onScroll={() => rememberRow(selectedEntryId)}
      >
        {rows.map((row) => {
          const feed = pickRowFeed(row);
          return (
            <RankBoardCard
              key={`${sidebarRowKey(row)}:${feed.id}`}
              title={rowTitle(row)}
              feed={feed}
              feeds={rowFeeds(row)}
              axis={row.kind === 'group' ? row.group.axes[0] : undefined}
              onPickVariant={onPickVariant}
              onBeforeSelect={rememberRow}
              selectedEntryId={selectedEntryId}
              {...selectionProps}
            />
          );
        })}
      </div>
    </div>
  );
}

type RankBoardCardProps = RankSelectionProps & {
  title: string;
  feed: FeedSummary;
  feeds: FeedSummary[];
  /** 카드 안에서 바꿀 수 있는 첫 번째 축. Feed Group이 아니면 없다. */
  axis: FeedGroupAxis | undefined;
  onPickVariant: (feed: FeedSummary) => void;
  onBeforeSelect: (entryId: number) => void;
};

function RankBoardCard({ title, feed, feeds, axis, onPickVariant, onBeforeSelect, selectedEntryId, makeEntryHref, onSelectEntry, onResolveSelection }: RankBoardCardProps) {
  const { snapshot, loadFailed, retry } = useRankSnapshot(feed);
  const { changeMetricKey } = getFeedPresentation(feed.id, feed.group);
  const rows = useMemo(() => snapshot?.entries.slice(0, BOARD_ROW_COUNT) ?? [], [snapshot]);
  useResolveRankSelection(rows.some((row) => row.id === selectedEntryId) ? selectedEntryId : undefined, snapshot, rows, onResolveSelection);

  const boardMaximum = Math.max(1, ...rows.map((item) => Number(item.metrics?.[changeMetricKey] ?? 0)));
  return (
    <section data-navigation-column aria-label={title} className="rank-card @container/list min-w-0 overflow-hidden rounded-lg border bg-card text-card-foreground">
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b py-2.5 pr-3 pl-4">
        <h3 className="min-w-0 flex-1 text-entry-title">
          <a href={makeScreenHash({ kind: 'feed', feedId: feed.id })} className="inline-flex max-w-full items-center gap-0.5 rounded-xs underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
            <FeedMark id={feed.id} title={title} /><span className="ml-1.5 truncate">{title}</span>
            <ChevronRight className="size-4 shrink-0 text-subtle-foreground" strokeWidth={1.5} aria-hidden />
          </a>
        </h3>
        {axis && (
          <PillGroup label={`${title} ${axis.title}`}>
            {axis.values.map(({ value, title: valueTitle }) => {
              const target = findVariantFeed(feeds, feed, axis.key, value);
              if (!target) return null;
              const selected = target.id === feed.id;
              return (
                <button key={value} type="button" aria-pressed={selected} className={pillClasses(selected)} onClick={() => onPickVariant(target)}>
                  {valueTitle}
                  {!selected && <FeedCountBadge feed={target} />}
                </button>
              );
            })}
          </PillGroup>
        )}
        {snapshot?.takenAt && (
          <p className="flex min-h-5 min-w-0 basis-full items-center gap-2 text-caption text-muted-foreground">
            <span className="min-w-0 flex-1 truncate"><span className="font-mono tabular-nums">{formatTakenAt(snapshot.takenAt)}</span> · {describeBaselineBriefly(snapshot)}</span>
            <NewCountBadge count={countByFilter(snapshot).new} />
            <span className="pr-7">{METRIC_TITLES[changeMetricKey]}</span>
          </p>
        )}
      </header>
      {loadFailed ? (
        <div className="pb-8"><LoadError message="순위표를 불러오지 못했습니다." onRetry={retry} /></div>
      ) : !snapshot ? (
        <RankListSkeleton rowCount={BOARD_ROW_COUNT} />
      ) : rows.length === 0 ? (
        <div className="pb-20"><EmptyMessage>아직 순위표가 없습니다. 다음 수집 뒤에 보입니다.</EmptyMessage></div>
      ) : (
        <ol>
          {rows.map((row) => (
            <RankRow
              key={row.id}
              entry={row}
              boardMaximum={boardMaximum}
              metricKey={changeMetricKey}
              mostlyNew={isMostlyNew(snapshot)}
              baselineName={baselineName(snapshot)}
              href={makeEntryHref(row.id)}
              selected={row.id === selectedEntryId}
              onSelect={(entry) => {
                onBeforeSelect(entry.id);
                onSelectEntry(makeRankSelection(entry, snapshot, rows));
              }}
            />
          ))}
        </ol>
      )}
    </section>
  );
}
