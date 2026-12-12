/** 순위표를 무엇과 비교했는지 알리는 문구(ADR-0022). 비교 기간이 볼 때마다 다르므로 변동을 보이는 화면에 늘 함께 적는다. */
import type { RankSnapshotView } from '@trendboda/api-types';

const takenAtFormatter = new Intl.DateTimeFormat('ko', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** 문구를 만드는 데 쓰는 순위표 값. */
type Compared = Pick<RankSnapshotView, 'previousTakenAt' | 'previousViewedAt'>;

/** 수집 시각을 `12. 12. 03:17`로 적는다. */
export function formatTakenAt(takenAt: string): string {
  return takenAtFormatter.format(new Date(takenAt));
}

/** 지난번에 본 때를 `40분 전`, `3시간 전`, `2일 전`으로 적는다. */
function formatAge(viewedAt: string, now: Date): string {
  const age = Math.max(MINUTE, now.getTime() - new Date(viewedAt).getTime());
  if (age >= DAY) return `${Math.floor(age / DAY)}일 전`;
  return age >= HOUR ? `${Math.floor(age / HOUR)}시간 전` : `${Math.floor(age / MINUTE)}분 전`;
}

/** 비교표 머리의 문구. 비교할 것이 없으면 첫 수집이라고 알린다. */
export function describeBaseline({ previousTakenAt, previousViewedAt }: Compared, now: Date = new Date()): string {
  if (previousViewedAt) return `${formatAge(previousViewedAt, now)}에 본 순위와 비교`;
  return previousTakenAt ? `처음 보는 순위표라 직전 수집(${formatTakenAt(previousTakenAt)})과 비교` : '첫 수집이라 비교할 순위가 없음';
}

/** 모아 보기 카드와 축 나란히 칸의 짧은 문구. */
export function describeBaselineBriefly({ previousTakenAt, previousViewedAt }: Compared, now: Date = new Date()): string {
  if (previousViewedAt) return `${formatAge(previousViewedAt, now)}과 비교`;
  return previousTakenAt ? '직전 수집과 비교' : '첫 수집';
}

/** 거의 모두 NEW일 때 표 위에 한 번만 적는 문구의 앞부분. */
export function describeSinceBaseline({ previousViewedAt }: Compared, now: Date = new Date()): string {
  return previousViewedAt ? `${formatAge(previousViewedAt, now)}에 본 뒤` : '직전 수집 뒤';
}

/** 기준을 부르는 짧은 이름. 수치 표의 열 이름과 빠진 줄의 순위 옆에 쓴다. */
export function baselineName({ previousViewedAt }: Compared): '지난번' | '직전' {
  return previousViewedAt ? '지난번' : '직전';
}
