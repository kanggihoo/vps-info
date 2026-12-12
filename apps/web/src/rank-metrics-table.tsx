/** 순위에서 연 Entry의 수치 표(DESIGN.md의 수치 표). 순위, 대표 수치, 댓글을 지금과 지난번으로 나눠 적는다. 기준에 없던 Entry는 지금만 보인다. */
import type { RankSelection } from './entry-selection.ts';
import { readNumber } from './entry-meta.tsx';
import { METRIC_TITLES, type FeedPresentation } from './feed-presentation.ts';
import { metricChange } from './rank-order.ts';
import { RankMovementMark } from './rank-movement-mark.tsx';
import { formatChange } from './rank-row.tsx';

const numberFormatter = new Intl.NumberFormat('en');

type RankMetricsTableProps = { rank: RankSelection; changeMetricKey: FeedPresentation['changeMetricKey'] };

export function RankMetricsTable({ rank: { rankedEntry, baselineName }, changeMetricKey }: RankMetricsTableProps) {
  const compared = rankedEntry.previousRank !== null;
  const metrics = [
    { key: changeMetricKey as string, title: METRIC_TITLES[changeMetricKey] },
    { key: 'stars', title: '전체 스타' },
    { key: 'commentCount', title: '댓글' },
  ].flatMap(({ key, title }) => {
    const current = readNumber(rankedEntry.metrics, key);
    return current === undefined ? [] : [{ key, title, current, previous: readNumber(rankedEntry.previousMetrics, key), change: metricChange(rankedEntry, key) }];
  });
  const cellClasses = 'py-1 text-right font-mono tabular-nums';

  return (
    <table className="mt-5 w-full border-y text-body-sm text-foreground">
      <thead className="text-caption text-muted-foreground">
        <tr>
          <th scope="col"><span className="sr-only">수치</span></th>
          <th scope="col" className="py-1 text-right font-normal">지금</th>
          {compared && <th scope="col" className="py-1 text-right font-normal">{baselineName}</th>}
          {compared && <th scope="col" className="py-1 text-right font-normal">변화</th>}
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row" className="py-1 text-left font-normal text-muted-foreground">순위</th>
          <td className={`${cellClasses} font-semibold`}>{rankedEntry.rank}</td>
          {compared && <td className={`${cellClasses} text-muted-foreground`}>{rankedEntry.previousRank}</td>}
          {compared && <td className={cellClasses}><span className="flex justify-end"><RankMovementMark rankedEntry={rankedEntry} mostlyNew /></span></td>}
        </tr>
        {metrics.map(({ key, title, current, previous, change }) => (
          <tr key={key}>
            <th scope="row" className="py-1 text-left font-normal text-muted-foreground">{title}</th>
            <td className={cellClasses}>{numberFormatter.format(current)}</td>
            {compared && <td className={`${cellClasses} text-muted-foreground`}>{previous !== undefined && numberFormatter.format(previous)}</td>}
            {compared && <td className={cellClasses}>{change !== undefined && formatChange(change)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
