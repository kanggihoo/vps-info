/** 순위 줄과 수치 표가 함께 쓰는 수치 표기. */

/** 줄이지 않고 천 단위 쉼표만 넣는다. */
export const numberFormatter = new Intl.NumberFormat('en');
const compactNumberFormatter = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

/** 만 이상은 줄여 적는다. */
export function formatCount(value: number): string {
  return (Math.abs(value) >= 10_000 ? compactNumberFormatter : numberFormatter).format(value);
}

/** 늘거나 준 양. 늘었으면 `+`를 붙인다. */
export function formatChange(value: number): string {
  return `${value > 0 ? '+' : ''}${formatCount(value)}`;
}
