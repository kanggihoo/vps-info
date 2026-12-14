/** 사이드바 맨 위의 전환 줄(ADR-0021). 읽을거리·순위·모집·Bookmark를 오가며, 각 칸은 그 화면에서 마지막으로 보던 주소를 가리킨다. */
import { BookOpen, Bookmark, CalendarDays, ChartNoAxesColumn, type LucideIcon } from 'lucide-react';
import type { MouseEvent, ReactNode } from 'react';
import { cn } from 'cn';
import { NewDot, UnreadBadge } from './feed-count-badge.tsx';
import { VIEW_TABS, VIEW_TITLES, type ViewTab } from './feed-view.ts';

export const VIEW_ICONS: Record<ViewTab, LucideIcon> = { reading: BookOpen, rankings: ChartNoAxesColumn, jobs: CalendarDays, bookmarks: Bookmark };

/** 전환 줄이 그릴 값. */
export type ViewSummary = {
  /** 칸을 눌렀을 때 갈 해시. 그 Feed View에 Feed가 하나도 없으면 비운다. */
  href: string | undefined;
  /** 읽을거리와 모집의 안 읽음 합계, Bookmark의 개수. */
  count?: number;
  /** 순위에 새로 볼 것이 있는지. */
  hasNew?: boolean;
};

type FeedViewSwitcherProps = { views: Record<ViewTab, ViewSummary>; activeTab: ViewTab; onFollow: (event: MouseEvent<HTMLAnchorElement>) => void };

export function FeedViewSwitcher({ views, activeTab, onFollow }: FeedViewSwitcherProps) {
  return (
    <fieldset aria-label="화면 전환" className="library-views">
      <span className="section-caption">보기</span>
      {VIEW_TABS.map((tab, index) => {
        const Icon = VIEW_ICONS[tab];
        const { href, count = 0, hasNew } = views[tab];
        const active = tab === activeTab;
        let mark: ReactNode = null;
        if (tab === 'bookmarks') mark = count > 0 && <span className="font-mono text-numeric-badge tabular-nums text-muted-foreground">{count}<span className="sr-only">개</span></span>;
        else if (tab === 'rankings') mark = hasNew && <NewDot />;
        else mark = <UnreadBadge count={count} />;
        return (
          <a
            key={tab}
            href={href}
            onClick={onFollow}
            data-view-tab={tab}
            aria-current={active ? 'true' : undefined}
            aria-disabled={href ? undefined : true}
            aria-keyshortcuts={`Shift+${index + 1}`}
            className={cn(
              'flex min-w-0 flex-col items-center gap-0.5 rounded-sm pt-2 pb-1.5 text-micro-uppercase tracking-normal text-sidebar-foreground md:flex-row md:gap-2 md:rounded-md md:px-2 md:py-2 md:text-body-sm',
              'transition-colors duration-150 ease-out motion-reduce:transition-none',
              'outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
              href ? 'hover:bg-accent hover:text-accent-foreground' : 'opacity-50',
              active && 'bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent',
            )}
          >
            <Icon className="size-4.5" strokeWidth={1.5} aria-hidden />
            <span className="truncate">{tab === 'bookmarks' ? '북마크' : VIEW_TITLES[tab]}</span>
            <span className={tab === 'bookmarks' ? 'ml-auto font-mono' : 'sr-only'}>{mark}</span>
          </a>
        );
      })}
    </fieldset>
  );
}
