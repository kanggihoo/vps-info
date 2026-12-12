/**
 * Feed Group의 축 하나를 골라 그 값마다 순위표를 나란히 놓는다(Trendshift 주간·월간·연간, ADR-0021).
 * 한 항목에 마우스나 포커스를 올리면 다른 칸의 같은 항목도 함께 표시한다. 칸마다 Feed가 다르므로 같은 항목인지는 원문 주소로 안다.
 * Entry를 펼치면 지금 고른 값의 칸 하나만 남긴다. 칸을 나란히 놓을 수 없을 만큼 좁으면 이 화면 대신 비교표를 그린다.
 */
import { type ReactNode, useMemo, useRef, useState } from 'react';
import type { FeedGroupAxis, FeedSummary } from '@trendboda/api-types';
import { cn } from 'cn';
import type { RankSelectionProps } from './entry-selection.ts';
import { findVariantFeed } from './feed-group.ts';
import { getFeedPresentation } from './feed-presentation.ts';
import { ListHeader } from './list-header.tsx';
import { EmptyMessage, LoadError, RankListSkeleton } from './load-states.tsx';
import { baselineName, describeBaselineBriefly, formatTakenAt } from './rank-baseline.ts';
import { isMostlyNew, selectRankRows } from './rank-order.ts';
import { RankRow } from './rank-row.tsx';
import { makeRankSelection, useResolveRankSelection } from './rank-selection.ts';
import { useKeepRowPosition } from './use-keep-row-position.ts';
import { useRankSnapshot, useRankViewRecorder } from './use-rank-snapshot.ts';

/** 칸마다 Feed가 달라 Entry 주소도 칸의 Feed로 만든다. */
type ColumnsSelectionProps = Omit<RankSelectionProps, 'makeEntryHref'> & { makeEntryHref: (feedId: string, entryId: number) => string };

type RankAxisColumnsProps = ColumnsSelectionProps & {
  title: string;
  axis: FeedGroupAxis;
  axisBar: ReactNode;
  feeds: FeedSummary[];
  selectedFeed: FeedSummary;
  visible: boolean;
  onViewRecorded: () => void;
};

export function RankAxisColumns({ title, axis, axisBar, feeds, selectedFeed, selectedEntryId, ...columnProps }: RankAxisColumnsProps) {
  const [highlightedUrl, setHighlightedUrl] = useState<string | undefined>();
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const rememberRow = useKeepRowPosition(scrollAreaRef, selectedEntryId);
  const single = selectedEntryId !== undefined;
  const columns = axis.values.flatMap(({ value, title: valueTitle }) => {
    const feed = findVariantFeed(feeds, selectedFeed, axis.key, value);
    return feed && (!single || feed.id === selectedFeed.id) ? [{ feed, valueTitle }] : [];
  });
  const readUrl = (target: EventTarget) => (target as HTMLElement).closest<HTMLElement>('[data-entry-url]')?.dataset.entryUrl;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ListHeader title={title} actions={axisBar} status={single ? undefined : '항목을 가리키면 다른 칸의 같은 항목도 함께 표시합니다.'} />
      <div
        ref={scrollAreaRef}
        className={cn('grid min-h-0 flex-1 content-start overflow-y-auto overscroll-contain [overflow-anchor:none]', !single && 'gap-x-8 px-3 xl:gap-x-12')}
        style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}
        onScroll={() => rememberRow(selectedEntryId)}
        onPointerOver={(event) => setHighlightedUrl(readUrl(event.target))}
        onPointerLeave={() => setHighlightedUrl(undefined)}
        onFocus={(event) => setHighlightedUrl(readUrl(event.target))}
        onBlur={() => setHighlightedUrl(undefined)}
      >
        {columns.map(({ feed, valueTitle }) => (
          <RankAxisColumn key={feed.id} feed={feed} title={valueTitle} selectedEntryId={selectedEntryId} highlightedUrl={single ? undefined : highlightedUrl} onBeforeSelect={rememberRow} {...columnProps} />
        ))}
      </div>
    </div>
  );
}

type RankAxisColumnProps = ColumnsSelectionProps & {
  feed: FeedSummary;
  title: string;
  highlightedUrl: string | undefined;
  onBeforeSelect: (entryId: number) => void;
  visible: boolean;
  onViewRecorded: () => void;
};

/** 축의 값 하나. 머리에 값 이름, 수집 시각, 비교 기준을 적는다. 기준은 칸마다 다르다(ADR-0022). */
function RankAxisColumn({ feed, title, highlightedUrl, onBeforeSelect, visible, onViewRecorded, selectedEntryId, makeEntryHref, onSelectEntry, onResolveSelection }: RankAxisColumnProps) {
  const { snapshot, loadFailed, retry } = useRankSnapshot(feed);
  const { changeMetricKey } = getFeedPresentation(feed.id, feed.group);
  const rows = useMemo(() => (snapshot ? selectRankRows(snapshot, changeMetricKey) : []), [snapshot, changeMetricKey]);
  useRankViewRecorder(feed.id, snapshot?.snapshotId, visible, onViewRecorded);
  useResolveRankSelection(selectedEntryId, snapshot, rows, onResolveSelection);
  const mostlyNew = snapshot !== undefined && isMostlyNew(snapshot);

  return (
    <section data-navigation-column aria-label={title} className="@container/list min-w-0 pb-8">
      <h3 className="sticky top-0 z-20 flex h-9 items-center gap-2 border-b bg-background px-4 text-caption whitespace-nowrap text-muted-foreground">
        <span className="text-caption-bold text-foreground">{title}</span>
        {snapshot?.takenAt && (
          <span className="min-w-0 flex-1 truncate text-right">
            <span className="font-mono tabular-nums">{formatTakenAt(snapshot.takenAt)}</span> · {describeBaselineBriefly(snapshot)}
          </span>
        )}
      </h3>
      {loadFailed ? (
        <LoadError message="순위표를 불러오지 못했습니다." onRetry={retry} />
      ) : !snapshot ? (
        <RankListSkeleton />
      ) : rows.length === 0 ? (
        <EmptyMessage>아직 순위표가 없습니다. 다음 수집 뒤에 보입니다.</EmptyMessage>
      ) : (
        <ol>
          {rows.map((row) => (
            <RankRow
              key={row.id}
              entry={row}
              metricKey={changeMetricKey}
              mostlyNew={mostlyNew}
              baselineName={baselineName(snapshot)}
              href={makeEntryHref(feed.id, row.id)}
              selected={row.id === selectedEntryId}
              highlighted={row.url === highlightedUrl}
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
