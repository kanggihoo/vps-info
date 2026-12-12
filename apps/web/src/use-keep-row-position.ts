/** 비교표가 좁게 접히거나 다시 넓어져도 고른 줄을 화면의 같은 높이에 둔다(DESIGN.md의 접고 펼 때). */
import { type RefObject, useCallback, useLayoutEffect, useRef } from 'react';

/**
 * @param scrollAreaRef - 줄이 든 스크롤 영역
 * @returns 고르려는 줄의 지금 높이를 기억하는 함수. 줄을 누를 때와, 펼친 동안 스크롤할 때(`onScroll`) 부른다.
 */
export function useKeepRowPosition(scrollAreaRef: RefObject<HTMLElement | null>, selectedEntryId: number | undefined) {
  const anchorRef = useRef<{ entryId: number; top: number } | undefined>(undefined);

  const rememberRow = useCallback((entryId: number | undefined) => {
    const row = entryId === undefined ? undefined : scrollAreaRef.current?.querySelector(`[data-navigation-item="entry:${entryId}"]`);
    anchorRef.current = row && entryId !== undefined ? { entryId, top: row.getBoundingClientRect().top } : undefined;
  }, [scrollAreaRef]);

  useLayoutEffect(() => {
    const scrollArea = scrollAreaRef.current;
    const anchor = anchorRef.current;
    const row = anchor && scrollArea?.querySelector(`[data-navigation-item="entry:${anchor.entryId}"]`);
    if (scrollArea && anchor && row) scrollArea.scrollTop += row.getBoundingClientRect().top - anchor.top;
    rememberRow(selectedEntryId);
  }, [scrollAreaRef, selectedEntryId, rememberRow]);

  return rememberRow;
}
