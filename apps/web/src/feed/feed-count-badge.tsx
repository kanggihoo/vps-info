/** 새로 볼 것이 있다는 표시: 안 읽음 수(읽을거리·모집), NEW 수(순위의 축 선택 줄), 새것 점(순위의 Feed 줄). */
import type { FeedSummary } from '@trendboda/api-types';
import { Badge } from '@/components/ui/badge';

/** 안 읽음 수 배지. 0이면 그리지 않는다. */
export function UnreadBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <Badge className="shrink-0 rounded-full bg-brand px-2 font-mono text-numeric-badge tabular-nums text-brand-foreground">
      {count}
      <span className="sr-only">개 안 읽음</span>
    </Badge>
  );
}

/** 순위표에 새로 들어온 수. 안 읽은 글의 수가 아니므로 속이 빈 알약으로 구분한다(ADR-0009). 0이면 그리지 않는다. */
export function NewCountBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <Badge variant="outline" className="shrink-0 rounded-full border-brand px-2 font-mono text-numeric-badge tabular-nums text-brand-ink">
      NEW {count}
      <span className="sr-only">개가 순위에 새로 들어옴</span>
    </Badge>
  );
}

/** Feed의 배지. Feed Group 탭과 축 선택 줄이 쓴다. */
export function FeedCountBadge({ feed }: { feed: FeedSummary }) {
  return feed.kind === 'ranked' ? <NewCountBadge count={feed.rankSnapshotNewCount} /> : <UnreadBadge count={feed.unreadCount} />;
}

/** 순위의 새것 점. 마지막으로 본 뒤 NEW가 생겼다는 것만 알린다. 수를 쓰지 않는 이유는 ADR-0010에 있다. */
export function NewDot() {
  return (
    <span className="flex shrink-0 items-center">
      <span className="size-2 rounded-full bg-brand" aria-hidden />
      <span className="sr-only">새로 진입 있음</span>
    </span>
  );
}

/** 드롭다운 선택지처럼 글자만 쓸 수 있는 곳의 같은 표시. 셀 것이 없으면 빈 문자열이다. */
export function formatFeedCount(feed: FeedSummary): string {
  if (feed.kind === 'standard') return feed.unreadCount > 0 ? ` · 안 읽음 ${feed.unreadCount}` : '';
  return feed.rankSnapshotNewCount > 0 ? ` · NEW ${feed.rankSnapshotNewCount}` : '';
}
