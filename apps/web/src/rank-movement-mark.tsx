/** 순위 변동 표시(DESIGN.md). 비교표, 모아 보기, 펼친 화면이 함께 쓴다. */
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { RankedEntryView } from '@trendboda/api-types';
import { Badge } from '@/components/ui/badge';
import { cn } from 'cn';
import { BIG_MOVE, rankChange } from './rank-order.ts';

type RankMovementMarkProps = {
  rankedEntry: RankedEntryView;
  /** 거의 모두 NEW라 NEW 배지를 생략하는 표인지. 빈 칸이 NEW로 읽히므로 그대로인 줄에 글자를 적는다. */
  mostlyNew?: boolean;
};

export function RankMovementMark({ rankedEntry, mostlyNew = false }: RankMovementMarkProps) {
  if (rankedEntry.movement === 'new')
    return mostlyNew ? <span className="sr-only">NEW</span> : <Badge className="rounded-full bg-brand px-1.5 font-mono text-micro-uppercase tracking-normal text-brand-foreground">NEW</Badge>;
  if (rankedEntry.movement === 'reentered')
    return <Badge variant="outline" className="rounded-full px-1.5 text-micro-uppercase tracking-normal text-muted-foreground">재진입</Badge>;

  const change = rankChange(rankedEntry);
  if (change === undefined) return null;
  if (change === 0) return <span className={mostlyNew ? 'text-micro-uppercase tracking-normal text-muted-foreground' : 'sr-only'}>그대로</span>;
  const Icon = change > 0 ? ChevronUp : ChevronDown;
  return (
    <span className={cn('flex items-center font-mono text-numeric-badge tabular-nums', Math.abs(change) >= BIG_MOVE ? 'font-bold text-foreground' : 'font-normal text-muted-foreground')}>
      <Icon className="size-3.5" strokeWidth={1.5} aria-hidden />
      {Math.abs(change)}
      <span className="sr-only">{change > 0 ? '계단 오름' : '계단 내림'}</span>
    </span>
  );
}
