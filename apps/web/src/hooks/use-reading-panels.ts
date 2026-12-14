/**
 * 읽기 화면의 세 패널(Feed 목록·Entry 목록·펼친 Entry)을 키보드로 오가는 규칙을 한곳에 둔다.
 * 포커스 이동, 좁은 화면에서 펼친 Entry를 숨기고 되돌리기, Feed View 전환, Entry를 이어서 열기, 숫자·화살표·도구 단축키를 소유한다(ADR-0011, ADR-0021).
 *
 * 화면은 DOM 규약만 지킨다. 패널은 `data-reading-panel="feeds|entries|detail"`을 달고,
 * 방향키로 오갈 항목은 `data-navigation-item="<고유값>"`(Entry는 `entry:<id>`), 도구줄 버튼은 `data-tool-code="Key<문자>"`를 단다.
 * 목록이 옆으로 나란히 놓이면(모아 보기의 카드, 축 나란히의 칸) 묶음마다 `data-navigation-column`을 달아 그 안에서만 위아래로 움직인다.
 * 전환 줄의 칸은 `data-view-tab`을 단다.
 */
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useMediaQuery } from './use-media-query.ts';

/** 3열로 나란히 놓을 수 있는 화면 너비. CSS의 `lg` 기준과 같다. 이보다 좁으면 펼친 Entry가 목록을 덮는다. */
const WIDE_DETAIL_QUERY = '(min-width: 1024px)';

type PanelName = 'feeds' | 'entries' | 'detail';

/** 숫자 키가 가는 패널. */
const PANEL_KEYS: Record<string, PanelName> = { Digit1: 'feeds', Digit2: 'entries', Digit3: 'detail' };

/** Shift와 함께 누르면 전환 줄의 그 칸으로 간다. */
const VIEW_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4'];

/** 글자를 입력하는 곳. */
const TEXT_INPUT_SELECTOR = 'input, textarea, [contenteditable]:not([contenteditable="false"]), [role="textbox"]';

/** 펼친 Entry의 도구 단축키. 도구줄 버튼의 `data-tool-code`와 짝이다. */
const TOOL_CODES = ['KeyB', 'KeyR', 'KeyC', 'KeyT', 'KeyO', 'KeyD'];

/** 좁은 화면에서 여닫는 Feed 목록. */
export type FeedListToggle = { open: boolean; setOpen: (open: boolean) => void };

/** `useReadingPanels`가 화면에서 읽는 값. */
export type ReadingPanelsOptions = {
  /** 펼친 Entry의 id. 없으면 펼친 Entry 패널이 없다. */
  selectedEntryId: number | undefined;
  /** 보고 있는 Feed의 id. 바뀌면 숨겨 둔 펼친 Entry 상태를 잊는다. */
  selectedFeedId: string | undefined;
  /** 좁은 화면에서 여닫는 Feed 목록. 늘 보이면 비운다. */
  feedList?: FeedListToggle;
  /** `Shift`+숫자로 전환 줄의 `index`번째 칸을 골랐을 때. */
  onSwitchView?: (index: number) => void;
  /** `Escape`로 펼친 Entry를 닫을 때. */
  onCloseDetail?: () => void;
  /** `?`로 단축키 목록을 열 때. */
  onShowHelp?: () => void;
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

/** 항목이 든 묶음(카드나 칸). 나란히 놓이지 않은 목록이면 패널 전체다. */
function navigationColumn(panel: HTMLElement, item: Element | null): HTMLElement {
  return item?.closest<HTMLElement>('[data-navigation-column]') ?? panel;
}

/**
 * 이어서 열 Entry 줄을 찾는다. 펼친 Entry의 다음·이전 줄이고, 양 끝이면 없다.
 * 펼친 Entry가 목록에 없으면 포커스한 줄, "여기부터 새 글" 다음 줄, 화면에 보이는 첫 줄 차례로 고른다.
 */
function findAdjacentEntry(panel: HTMLElement, step: 1 | -1): HTMLElement | undefined {
  const listEntries = (scope: HTMLElement) => listNavigationItems(scope).filter((item) => item.dataset.navigationItem?.startsWith('entry:'));
  const all = listEntries(panel);
  const current = all.find((item) => item.hasAttribute('aria-current'));
  if (current) {
    const entries = listEntries(navigationColumn(panel, current));
    return entries[entries.indexOf(current) + step];
  }
  const focused = all.find((item) => item === document.activeElement);
  if (focused) return focused;
  const firstColumn = panel.querySelector<HTMLElement>('[data-navigation-column]:focus-within') ?? navigationColumn(panel, all[0] ?? null);
  const entries = listEntries(firstColumn);
  const divider = entries.length > 0 && listDividers(panel)[0];
  if (divider) return entries.find((item) => divider.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING);
  const panelTop = panel.getBoundingClientRect().top;
  return entries.find((item) => item.getBoundingClientRect().top >= panelTop) ?? entries[0];
}

/** 지금 보이는 "여기부터 새 글" 구분선. */
function listDividers(panel: HTMLElement): HTMLElement[] {
  return [...panel.querySelectorAll<HTMLElement>('[data-unread-divider]')].filter((divider) => divider.getClientRects().length > 0);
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
 * - `returnToEntries`: 펼친 Entry를 닫을 때 부른다. 예약해 둔 포커스 이동을 취소하고 목록의 그 줄로 포커스를 돌린다.
 * - `openAdjacentEntry`: 화면에 보이는 목록 순서에서 다음(1)·이전(-1) Entry를 연다.
 */
export function useReadingPanels({ selectedEntryId, selectedFeedId, feedList, onSwitchView, onCloseDetail, onShowHelp }: ReadingPanelsOptions) {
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

  const findPanel = (name: PanelName) => rootRef.current?.querySelector<HTMLElement>(`[data-reading-panel="${name}"]`) ?? undefined;

  /** 패널로 포커스를 옮긴다. 없거나 숨겨졌거나 `inert`면 `false`다. */
  const focusPanel = (name: PanelName) => {
    const panel = findPanel(name);
    if (!panel || panel.hidden || panel.inert) return false;
    // 좁은 화면에서 Feed 목록이 닫혀 있으면 전환 줄의 고른 칸이 그 자리를 대신한다.
    const viewTab = name === 'feeds' && feedList && !feedList.open && panel.querySelector<HTMLElement>('[data-view-tab][aria-current]');
    if (viewTab) { focusReadingTarget(viewTab); return true; }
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
    } else if (name === 'feeds' && feedList && !feedList.open) {
      pendingPanelRef.current = 'feeds';
      feedList.setOpen(true);
    } else focusPanel(name);
  };

  const openAdjacentEntry = (step: 1 | -1) => {
    const entries = findPanel('entries');
    const item = entries && findAdjacentEntry(entries, step);
    if (!item) return;
    // 순위표는 고르는 순간의 줄 높이를 기억해 지키므로, 먼저 보이게 한 뒤에 누른다.
    item.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    item.click();
  };

  /** 열린 것부터 하나씩 닫는다: 좁은 화면의 Feed 목록, 펼친 Entry. 대화 입력창에서는 닫지 않고 펼친 Entry로 나오기만 한다. */
  const handleEscape = (event: KeyboardEvent, target: HTMLElement, panel: HTMLElement) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (target.closest(TEXT_INPUT_SELECTOR)) {
      if (panel.dataset.readingPanel === 'detail') focusPanel('detail');
    } else if (shouldIgnoreReadingKey(event)) return;
    else if (feedList?.open) {
      feedList.setOpen(false);
      pendingPanelRef.current = 'feeds';
    } else if (selectedEntryId !== undefined && !detailHidden) onCloseDetail?.();
  };

  const handleReadingKey = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    const panel = target.closest<HTMLElement>('[data-reading-panel]');
    if (!panel) return;
    if (event.key === 'Escape') { handleEscape(event, target, panel); return; }
    if (shouldIgnoreReadingKey(event)) return;
    const viewIndex = event.shiftKey ? VIEW_KEYS.indexOf(event.code) : -1;
    if (viewIndex >= 0) {
      event.preventDefault();
      if (event.repeat || !onSwitchView) return;
      lastFocusedItemRef.current.delete('feeds');
      pendingPanelRef.current = 'feeds';
      onSwitchView(viewIndex);
      return;
    }
    if (event.key === '/') {
      const search = rootRef.current?.querySelector<HTMLInputElement>('[aria-label="글 검색"]');
      if (search && !feedList) {
        event.preventDefault();
        search.focus();
      }
      return;
    }
    if (event.key === '?') {
      event.preventDefault();
      onShowHelp?.();
      return;
    }
    if (event.code === 'KeyJ' || event.code === 'KeyK') {
      event.preventDefault();
      if (!event.repeat) openAdjacentEntry(event.code === 'KeyJ' ? 1 : -1);
      return;
    }
    const destination = PANEL_KEYS[event.code];
    if (destination) {
      event.preventDefault();
      if (!event.repeat) moveToPanel(destination);
      return;
    }
    if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && target.matches('[data-navigation-item]')) {
      const items = listNavigationItems(navigationColumn(panel, target));
      const index = items.indexOf(target);
      const next = items[Math.max(0, Math.min(items.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))];
      if (next) { event.preventDefault(); focusReadingTarget(next); }
      return;
    }
    if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && target.matches('[data-navigation-column] [data-navigation-item]')) {
      const columns = [...panel.querySelectorAll<HTMLElement>('[data-navigation-column]')].filter((column) => listNavigationItems(column).length > 0);
      const column = navigationColumn(panel, target);
      const index = listNavigationItems(column).indexOf(target);
      const nextItems = listNavigationItems(columns[columns.indexOf(column) + (event.key === 'ArrowRight' ? 1 : -1)] ?? column);
      event.preventDefault();
      focusReadingTarget(nextItems[Math.min(index, nextItems.length - 1)] ?? target);
      return;
    }
    if (!event.repeat && selectedEntryId !== undefined && !detailHidden && TOOL_CODES.includes(event.code)) {
      const detail = findPanel('detail');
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
    returnToEntries: () => {
      if (selectedEntryId !== undefined) lastFocusedItemRef.current.set('entries', `entry:${selectedEntryId}`);
      pendingPanelRef.current = 'entries';
    },
    openAdjacentEntry,
  };
}
