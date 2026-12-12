/**
 * 순위에서 Feed Group의 변형을 고르는 줄(ADR-0021). 모든 축(기간, 언어, 구역)을 알약 묶음으로 펼치고, 맨 끝 묶음에서 표와 축 나란히를 오간다.
 * 고르면 같은 Group의 다른 Feed 화면으로 옮겨 간다. 화면 주소는 여전히 Feed를 가리킨다.
 */
import type { ReactNode } from 'react';
import type { FeedGroupView, FeedSummary } from '@trendboda/api-types';
import { cn } from 'cn';
import { FeedCountBadge } from '@/feed/feed-count-badge';
import { findVariantFeed } from '@/feed/feed-group';
import { makeScreenHash } from '@/screen-route';

/** 하나를 고르는 알약 묶음. */
export function PillGroup({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <fieldset aria-label={label} className={cn('inline-flex max-w-full min-w-0 shrink-0 overflow-x-auto rounded-full border border-input p-px [scrollbar-width:none]', className)}>
      {children}
    </fieldset>
  );
}

/** 알약 묶음의 칸. 링크와 버튼이 함께 쓴다. */
export function pillClasses(selected: boolean): string {
  return cn(
    'flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-caption whitespace-nowrap text-muted-foreground max-md:min-h-10',
    'transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-accent hover:text-accent-foreground',
    'outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
    selected && 'bg-sidebar-accent text-foreground hover:bg-sidebar-accent',
  );
}

type RankAxisBarProps = {
  group: FeedGroupView;
  /** 이 Group에 든 Feed. 선언 순서다. */
  feeds: FeedSummary[];
  selectedFeed: FeedSummary;
  /** 나란히 놓고 보는 축의 key. 비교표면 비운다. */
  view: string | undefined;
  /** 축을 나란히 놓을 만큼 칸이 넓은지. 좁으면 보기 묶음을 그리지 않는다. */
  canCompareColumns: boolean;
};

export function RankAxisBar({ group, feeds, selectedFeed, view, canCompareColumns }: RankAxisBarProps) {
  return (
    <>
      {group.axes.filter((axis) => axis.key !== view).map((axis) => (
        <PillGroup key={axis.key} label={axis.title}>
          {axis.values.map(({ value, title }) => {
            const target = findVariantFeed(feeds, selectedFeed, axis.key, value);
            if (!target) return null;
            const selected = target.id === selectedFeed.id;
            return (
              <a key={value} href={makeScreenHash({ kind: 'feed', feedId: target.id, view })} aria-current={selected ? 'true' : undefined} className={pillClasses(selected)}>
                {title}
                {!selected && <FeedCountBadge feed={target} />}
              </a>
            );
          })}
        </PillGroup>
      ))}
      {canCompareColumns && (
        <PillGroup label="보기">
          <a href={makeScreenHash({ kind: 'feed', feedId: selectedFeed.id })} aria-current={view ? undefined : 'true'} className={pillClasses(!view)}>표</a>
          {group.axes.map((axis) => (
            <a key={axis.key} href={makeScreenHash({ kind: 'feed', feedId: selectedFeed.id, view: axis.key })} aria-current={view === axis.key ? 'true' : undefined} className={pillClasses(view === axis.key)}>
              {axis.title} 나란히
            </a>
          ))}
        </PillGroup>
      )}
    </>
  );
}
