/** Entry의 `extra`·`metrics`에서 값을 꺼낸다. Feed마다 필드가 달라서 타입을 확인하고 쓴다. */

/** 숫자 필드를 꺼낸다. 순위표의 직전 대비 증감을 계산할 때도 쓴다. */
export function readNumber(values: Record<string, unknown> | null, key: string): number | undefined {
  const value = values?.[key];
  return typeof value === 'number' ? value : undefined;
}

/** 빈 값이 아닌 글자 필드를 꺼낸다. */
export function readString(values: Record<string, unknown> | null, key: string): string | undefined {
  const value = values?.[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** 글자 목록 필드를 꺼낸다. 글자가 아닌 항목은 뺀다. */
export function readStringList(values: Record<string, unknown> | null, key: string): string[] {
  const value = values?.[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}
