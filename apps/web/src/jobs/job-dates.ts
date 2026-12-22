/** 모집 목록과 상세, 달력의 날짜 표시와 계산. 한국 달력상의 날짜를 쓴다. */
import type { EntryView } from '@trendboda/api-types';
import { readString } from '@/lib/read-entry-value';

/** DACON 경진대회도 공모전과 함께 표시한다. */
export function isContest(entry: EntryView) {
  return entry.feedId.endsWith('-contests') || entry.feedId === 'dacon-competitions';
}

function validateDay(day: string | undefined): string {
  return day && /^\d{4}-\d\d-\d\d$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day) ? day : '';
}

/** 실제 날짜만 달력에 올린다. 상시와 미확정은 날짜 없는 목록으로 보낸다. */
export function jobDeadline(entry: EntryView): string {
  return validateDay(readString(entry.extra, 'deadline'));
}

/** DACON은 등록일을 제공하지 않아 목록과 상세에 대회 기간을 표시한다. */
export function describeDaconPeriod(entry: EntryView): string | undefined {
  if (entry.feedId !== 'dacon-competitions') return undefined;
  const start = validateDay(readString(entry.extra, 'startDate')).replaceAll('-', '.');
  const end = jobDeadline(entry).replaceAll('-', '.');
  if (start && end) return `${start} ~ ${end}`;
  if (start) return `${start} 시작`;
  if (end) return `${end} 종료`;
  return '대회 기간 미정';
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
