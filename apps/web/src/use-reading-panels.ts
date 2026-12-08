/**
 * 읽기 화면의 세 패널(Feed 목록·Entry 목록·펼친 Entry)을 키보드로 오가는 규칙을 한곳에 둔다.
 * 포커스 이동, 좁은 화면에서 펼친 Entry를 숨기고 되돌리기, 숫자·화살표·도구 단축키를 소유한다(ADR-0011).
 *
 * 화면은 DOM 규약만 지킨다. 패널은 `data-reading-panel="feeds|entries|detail"`을 달고,
 * 방향키로 오갈 항목은 `data-navigation-item="<고유값>"`, 도구줄 버튼은 `data-tool-code="Key<문자>"`를 단다.
 */
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useMediaQuery } from './use-media-query.ts';

/** 3열로 나란히 놓을 수 있는 화면 너비. CSS의 `lg` 기준과 같다. 이보다 좁으면 펼친 Entry가 목록을 덮는다. */
const WIDE_DETAIL_QUERY = '(min-width: 1024px)';

type PanelName = 'feeds' | 'entries' | 'detail';

/** 숫자 키가 가는 패널. */
const PANEL_KEYS: Record<string, PanelName> = { Digit1: 'feeds', Digit2: 'entries', Digit3: 'detail' };

/** 펼친 Entry의 도구 단축키. 도구줄 버튼의 `data-tool-code`와 짝이다. */
const TOOL_CODES = ['KeyB', 'KeyR', 'KeyC', 'KeyT', 'KeyO', 'KeyD'];

/** `useReadingPanels`가 화면에서 읽는 값. */
export type ReadingPanelsOptions = {
  /** 펼친 Entry의 id. 없으면 펼친 Entry 패널이 없다. */
  selectedEntryId: number | undefined;
  /** 보고 있는 Feed의 id. 바뀌면 숨겨 둔 펼친 Entry 상태를 잊는다. */
  selectedFeedId: string | undefined;
};

/** 입력·조합·브라우저 조합키·메뉴·정렬 중에는 읽기 단축키를 처리하지 않는다. */
function shouldIgnoreReadingKey(event: KeyboardEvent): boolean {
  const target = event.target;
  return event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey
    || !(target instanceof HTMLElement)
    || Boolean(target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"], [role="combobox"], [role="dialog"], [role="menu"], [role="tablist"], [data-sort-handle], [data-sorting="true"]'));
}

/** 해당 패널 안에서만 스크롤하고, 대상에 포커스 링을 표시한다. */
function focusReadingTarget(target: HTMLElement): void {
  target.focus({ preventScroll: true });
  if (target.matches('[data-navigation-item]')) target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** 패널 안에서 지금 보이는 방향키 이동 대상. */
function listNavigationItems(panel: HTMLElement): HTMLElement[] {
  return [...panel.querySelectorAll<HTMLElement>('[data-navigation-item]')].filter((item) => item.getClientRects().length > 0);
}

/** 동작 키의 버튼을 실제로 클릭하고 인식 표시를 짧게 보여 준다. 비활성(`disabled`·`aria-disabled`) 버튼은 누르지 않고 `false`를 돌려준다. */
function activateReadingTool(panel: HTMLElement, code: string): boolean {
  const button = panel.querySelector<HTMLElement>(`[data-tool-code="${code}"]`);
  if (!button || button.matches(':disabled, [aria-disabled="true"]')) return false;
  button.dataset.shortcutActive = 'true';
  window.setTimeout(() => { delete button.dataset.shortcutActive; }, 150);
  button.click();
  return true;
}

/**
 * 읽기 패널의 포커스·숨김·키보드 처리를 맡는다. 반환한 `rootRef`와 `onFocusCapture`를 세 패널을 감싼 요소에 달면 된다.
 * 단축키는 그 요소 안에서 일어난 키 입력만 처리한다.
 *
 * @returns
 * - `rootRef`·`onFocusCapture`: 패널을 감싼 요소에 달 것. 패널마다 마지막으로 포커스한 항목을 기억한다.
 * - `detailHidden`: 좁은 화면에서 사용자가 목록으로 돌아가 펼친 Entry를 숨겨 둔 상태.
 * - `entriesInert`: 좁은 화면에서 펼친 Entry가 목록을 덮고 있는 상태. 목록을 `inert`로 둔다.
 * - `revealDetail`: 목록에서 Entry를 골랐을 때 부른다. 숨겨 둔 펼친 Entry를 보이고 그리로 포커스를 옮긴다.
 * - `cancelFocusRequest`: 펼친 Entry를 닫을 때 부른다. 예약해 둔 포커스 이동을 취소한다.
 */
export function useReadingPanels({ selectedEntryId, selectedFeedId }: ReadingPanelsOptions) {
  const rootRef = useRef<HTMLDivElement>(null);
  const lastFocusedItemRef = useRef(new Map<string, string>());
  const pendingPanelRef = useRef<PanelName | undefined>(undefined);
  const [hiddenEntryId, setHiddenEntryId] = useState<number>();
  const wideDetail = useMediaQuery(WIDE_DETAIL_QUERY);
  const detailHidden = !wideDetail && selectedEntryId !== undefined && hiddenEntryId === selectedEntryId;
  const entriesInert = !wideDetail && selectedEntryId !== undefined && !detailHidden;

  // 화면 너비·Entry·Feed가 바뀌면 숨겨 둔 상태를 잊는다.
  const visibilityKey = JSON.stringify([wideDetail, selectedEntryId, selectedFeedId]);
  const [previousVisibilityKey, setPreviousVisibilityKey] = useState(visibilityKey);
  if (previousVisibilityKey !== visibilityKey) {
    setPreviousVisibilityKey(visibilityKey);
    setHiddenEntryId(undefined);
  }

  /** 패널로 포커스를 옮긴다. 없거나 숨겨졌거나 `inert`면 `false`다. */
  const focusPanel = (name: PanelName) => {
    const panel = rootRef.current?.querySelector<HTMLElement>(`[data-reading-panel="${name}"]`);
    if (!panel || panel.hidden || panel.inert) return false;
    const items = listNavigationItems(panel);
    const remembered = lastFocusedItemRef.current.get(name);
    const target = name === 'detail' ? panel : items.find((item) => item.dataset.navigationItem === remembered)
      ?? items.find((item) => item.hasAttribute('aria-current')) ?? items[0] ?? panel;
    focusReadingTarget(target);
    return true;
  };

  // 표시를 바꾼 뒤 포커스한다. 원문 요청은 같은 EntryPanel 안에서 계속 진행한다.
  useEffect(() => {
    if (pendingPanelRef.current && focusPanel(pendingPanelRef.current)) pendingPanelRef.current = undefined;
  });

  const moveToPanel = (name: PanelName) => {
    if (name === 'detail') {
      if (selectedEntryId === undefined) return;
      if (detailHidden) {
        pendingPanelRef.current = 'detail';
        setHiddenEntryId(undefined);
      } else focusPanel('detail');
    } else if (name === 'entries' && !wideDetail && selectedEntryId !== undefined && !detailHidden) {
      pendingPanelRef.current = 'entries';
      setHiddenEntryId(selectedEntryId);
    } else focusPanel(name);
  };

  const handleReadingKey = useEffectEvent((event: KeyboardEvent) => {
    if (shouldIgnoreReadingKey(event)) return;
    const target = event.target as HTMLElement;
    const panel = target.closest<HTMLElement>('[data-reading-panel]');
    if (!panel) return;
    const destination = PANEL_KEYS[event.code];
    if (destination) {
      event.preventDefault();
      if (!event.repeat) moveToPanel(destination);
      return;
    }
    if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && target.matches('[data-navigation-item]')) {
      const items = listNavigationItems(panel);
      const index = items.indexOf(target);
      const next = items[Math.max(0, Math.min(items.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))];
      if (next) { event.preventDefault(); focusReadingTarget(next); }
      return;
    }
    if (!event.repeat && selectedEntryId !== undefined && !detailHidden && TOOL_CODES.includes(event.code)) {
      const detail = rootRef.current?.querySelector<HTMLElement>('[data-reading-panel="detail"]');
      if (detail && activateReadingTool(detail, event.code)) event.preventDefault();
    }
  });

  useEffect(() => {
    // React 자식의 키 처리·stopPropagation 뒤에 실행한다.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) handleReadingKey(event);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const onFocusCapture = (event: { target: EventTarget }) => {
    const target = event.target as HTMLElement;
    const item = target.closest<HTMLElement>('[data-navigation-item]');
    const panel = target.closest<HTMLElement>('[data-reading-panel]');
    if (item?.dataset.navigationItem && panel?.dataset.readingPanel) lastFocusedItemRef.current.set(panel.dataset.readingPanel, item.dataset.navigationItem);
  };

  return {
    rootRef,
    onFocusCapture,
    detailHidden,
    entriesInert,
    revealDetail: () => {
      setHiddenEntryId(undefined);
      pendingPanelRef.current = 'detail';
    },
    cancelFocusRequest: () => {
      pendingPanelRef.current = undefined;
    },
  };
}
