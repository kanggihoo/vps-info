/** 모집 달력의 날짜 연산. 시간대에 무관하게 한국 달력상의 날짜로 계산한다. */
import type { EntryView } from '@trendboda/api-types';
import { readString } from '@/lib/read-entry-value';

/** DACON 경진대회도 공모전과 함께 표시한다. */
export function isContest(entry: EntryView) {
  return entry.feedId.endsWith('-contests') || entry.feedId === 'dacon-competitions';
}

/** 실제 날짜만 달력에 올린다. 상시와 미확정은 날짜 없는 목록으로 보낸다. */
export function jobDeadline(entry: EntryView): string {
  const day = readString(entry.extra, 'deadline');
  return day && /^\d{4}-\d\d-\d\d$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day) ? day : '';
}

/** 월 이동과 일요일부터 시작하는 달력 격자를 함께 계산한다. */
export function monthGrid(month: string, offset = 0) {
  const [year, number] = month.split('-').map(Number);
  const start = new Date(Date.UTC(year, number - 1 + offset, 1));
  const key = start.toISOString().slice(0, 7);
  const length = new Date(Date.UTC(year, number + offset, 0)).getUTCDate();
  return { month: key, column: start.getUTCDay() + 1, days: Array.from({ length }, (_, i) => key + '-' + String(i + 1).padStart(2, '0')) };
}

/** 공고 마감까지 남은 일수. */
export function dueLabel(entry: EntryView, today: string) {
  const date = jobDeadline(entry);
  if (!date) return entry.extra?.alwaysOpen === true ? '상시' : '마감일 미정';
  if (date === today) return '오늘 마감';
  return date < today ? '마감' : 'D-' + String((Date.parse(date) - Date.parse(today)) / 86_400_000);
}
