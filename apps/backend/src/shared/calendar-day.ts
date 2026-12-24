/** 공모전 날짜를 문자열로 비교하기 전에 형식과 실존 여부를 확인한다. */

/** YYYY-MM-DD만 허용하고 Date가 다음 달로 보정하는 잘못된 일자도 제외한다. */
export function isCalendarDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(value);
  return Number.isFinite(day.getTime()) && day.toISOString().startsWith(value);
}
