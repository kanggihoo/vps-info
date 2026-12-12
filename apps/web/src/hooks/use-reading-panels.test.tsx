// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useReadingPanels } from './use-reading-panels.ts';

const WIDE_DETAIL_QUERY = '(min-width: 1024px)';

/** 화면 너비를 흉내 낸다. 반환한 함수로 너비를 바꾼다. */
function stubViewportWidth(initialWide: boolean) {
  let wide = initialWide;
  const listeners = new Set<() => void>();
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() { return query === WIDE_DETAIL_QUERY && wide; },
    media: query,
    addEventListener: (_type: string, listener: () => void) => { listeners.add(listener); },
    removeEventListener: (_type: string, listener: () => void) => { listeners.delete(listener); },
  }));
  return (nextWide: boolean) => {
    wide = nextWide;
    act(() => listeners.forEach((listener) => listener()));
  };
}

type FixtureProps = { selectedEntryId?: number; selectedFeedId?: string; toolDisabled?: boolean };

/** 세 패널만 있는 작은 화면. 훅이 읽는 DOM 규약(data-*)을 그대로 지킨다. */
function Fixture({ selectedEntryId, selectedFeedId = 'feed-a', toolDisabled = false }: FixtureProps) {
  const { rootRef, onFocusCapture, detailHidden, entriesInert, revealDetail, returnToEntries } = useReadingPanels({ selectedEntryId, selectedFeedId });
  return (
    <div ref={rootRef} onFocusCapture={onFocusCapture}>
      <section aria-label="Feed 목록" data-reading-panel="feeds" tabIndex={-1}>
        <a href="#feed-1" data-navigation-item="feed:1">피드 1</a>
        <a href="#feed-2" data-navigation-item="feed:2" aria-current="page">피드 2</a>
      </section>
      <section aria-label="Entry 목록" data-reading-panel="entries" tabIndex={-1} inert={entriesInert}>
        <a href="#entry-1" data-navigation-item="entry:1">글 1</a>
        <a href="#entry-2" data-navigation-item="entry:2">글 2</a>
        <a href="#entry-3" data-navigation-item="entry:3">글 3</a>
        <button type="button" onClick={revealDetail}>글 열기</button>
        <button type="button" onClick={returnToEntries}>닫기</button>
        <input aria-label="입력창" />
      </section>
      {selectedEntryId !== undefined && (
        <section aria-label="펼친 Entry" data-reading-panel="detail" tabIndex={-1} hidden={detailHidden} inert={detailHidden}>
          <button type="button" data-tool-code="KeyB" disabled={toolDisabled}>Bookmark</button>
          <button type="button" data-tool-code="KeyR" aria-disabled="true">읽기</button>
        </section>
      )}
    </div>
  );
}

const panel = (label: string) => screen.getByLabelText(label);
const link = (name: string) => screen.getByRole('link', { name });

beforeEach(() => {
  // jsdom에는 레이아웃이 없다. 이 두 메서드는 구현돼 있지 않거나 항상 비어 있다.
  Element.prototype.scrollIntoView = () => {};
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('useReadingPanels 패널 이동', () => {
  it('1·2·3번 키로 패널을 옮기고, 목록은 현재 항목(aria-current)이나 첫 항목으로, 펼친 Entry는 패널 자체로 포커스한다', async () => {
    stubViewportWidth(true);
    render(<Fixture selectedEntryId={1} />);
    link('글 1').focus();

    await userEvent.keyboard('1');
    expect(document.activeElement).toBe(link('피드 2'));

    await userEvent.keyboard('2');
    expect(document.activeElement).toBe(link('글 1'));

    await userEvent.keyboard('3');
    expect(document.activeElement).toBe(panel('펼친 Entry'));
  });

  it('패널마다 마지막으로 포커스한 항목을 기억해 돌아온다', async () => {
    stubViewportWidth(true);
    render(<Fixture selectedEntryId={1} />);
    link('글 3').focus();
    link('피드 1').focus();

    await userEvent.keyboard('2');
    expect(document.activeElement).toBe(link('글 3'));

    await userEvent.keyboard('1');
    expect(document.activeElement).toBe(link('피드 1'));
  });

  it('펼친 Entry가 없으면 3번 키는 아무 데도 옮기지 않는다', async () => {
    stubViewportWidth(true);
    render(<Fixture />);
    link('글 1').focus();

    await userEvent.keyboard('3');

    expect(document.activeElement).toBe(link('글 1'));
  });

  it('1~3번 키를 누르고 있어도(repeat) 패널은 한 번만 옮기고 키의 기본 동작은 막는다', () => {
    stubViewportWidth(true);
    render(<Fixture selectedEntryId={1} />);
    link('글 1').focus();

    const notPrevented = fireEvent.keyDown(link('글 1'), { code: 'Digit1', key: '1', repeat: true });

    expect(notPrevented).toBe(false);
    expect(document.activeElement).toBe(link('글 1'));
  });

  it('위·아래 화살표 키로 항목 사이를 옮기고 양 끝에서 멈춘다', async () => {
    stubViewportWidth(true);
    render(<Fixture />);
    link('글 1').focus();

    await userEvent.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(link('글 1'));
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(document.activeElement).toBe(link('글 3'));
    await userEvent.keyboard('{ArrowUp}');
    expect(document.activeElement).toBe(link('글 2'));
  });

  it('레이아웃에 보이지 않는 항목은 건너뛴다', async () => {
    stubViewportWidth(true);
    vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
      return (this.textContent === '글 2' ? [] : [new DOMRect()]) as unknown as DOMRectList;
    });
    render(<Fixture />);
    link('글 1').focus();

    await userEvent.keyboard('{ArrowDown}');

    expect(document.activeElement).toBe(link('글 3'));
  });
});

describe('useReadingPanels 좁은 화면의 펼친 Entry 숨김', () => {
  it('펼친 Entry가 있으면 목록을 inert로 두고, 2번 키로 펼친 Entry를 숨기며 목록으로, 3번 키로 되돌린다', async () => {
    stubViewportWidth(false);
    render(<Fixture selectedEntryId={1} />);
    expect(panel('Entry 목록').hasAttribute('inert')).toBe(true);
    expect(panel('펼친 Entry').hidden).toBe(false);
    panel('펼친 Entry').focus();

    await userEvent.keyboard('2');

    expect(panel('펼친 Entry').hidden).toBe(true);
    expect(panel('Entry 목록').hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(link('글 1'));

    await userEvent.keyboard('3');

    expect(panel('펼친 Entry').hidden).toBe(false);
    expect(document.activeElement).toBe(panel('펼친 Entry'));
  });

  it('숨겨 둔 펼친 Entry는 revealDetail로 다시 보이고 포커스를 받는다', async () => {
    stubViewportWidth(false);
    render(<Fixture selectedEntryId={1} />);
    panel('펼친 Entry').focus();
    await userEvent.keyboard('2');
    expect(panel('펼친 Entry').hidden).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: '글 열기' }));

    expect(panel('펼친 Entry').hidden).toBe(false);
    expect(document.activeElement).toBe(panel('펼친 Entry'));
  });

  it('returnToEntries를 부르면 예약된 포커스 이동이 취소된다', async () => {
    stubViewportWidth(false);
    const { rerender } = render(<Fixture />);
    const open = screen.getByRole('button', { name: '글 열기' });
    const close = screen.getByRole('button', { name: '닫기' });

    // 펼친 Entry 패널이 아직 없을 때 예약한 포커스는 패널이 생겨도 취소하면 따라가지 않는다.
    await act(async () => { open.click(); close.click(); });
    rerender(<Fixture selectedEntryId={1} />);

    expect(document.activeElement).not.toBe(panel('펼친 Entry'));
  });

  it('보고 있는 Entry가 바뀌면 숨겨 둔 상태를 잊는다', async () => {
    stubViewportWidth(false);
    const { rerender } = render(<Fixture selectedEntryId={1} />);
    panel('펼친 Entry').focus();
    await userEvent.keyboard('2');
    expect(panel('펼친 Entry').hidden).toBe(true);

    rerender(<Fixture selectedEntryId={2} />);

    expect(panel('펼친 Entry').hidden).toBe(false);
  });

  it('Feed가 바뀌면 숨겨 둔 상태를 잊는다', async () => {
    stubViewportWidth(false);
    const { rerender } = render(<Fixture selectedEntryId={1} selectedFeedId="feed-a" />);
    panel('펼친 Entry').focus();
    await userEvent.keyboard('2');

    rerender(<Fixture selectedEntryId={1} selectedFeedId="feed-b" />);

    expect(panel('펼친 Entry').hidden).toBe(false);
  });

  it('화면을 넓히면 숨김을 풀고, 다시 좁혀도 예전에 숨긴 상태를 기억하지 않는다', async () => {
    const setWide = stubViewportWidth(false);
    render(<Fixture selectedEntryId={1} />);
    panel('펼친 Entry').focus();
    await userEvent.keyboard('2');

    setWide(true);
    expect(panel('펼친 Entry').hidden).toBe(false);
    expect(panel('Entry 목록').hasAttribute('inert')).toBe(false);
    setWide(false);

    expect(panel('펼친 Entry').hidden).toBe(false);
    expect(panel('Entry 목록').hasAttribute('inert')).toBe(true);
  });

  it('넓은 화면에서는 2번 키가 펼친 Entry를 숨기지 않는다', async () => {
    stubViewportWidth(true);
    render(<Fixture selectedEntryId={1} />);
    panel('펼친 Entry').focus();

    await userEvent.keyboard('2');

    expect(panel('펼친 Entry').hidden).toBe(false);
    expect(document.activeElement).toBe(link('글 1'));
  });
});

describe('useReadingPanels 도구 단축키', () => {
  it('펼친 Entry가 있으면 도구 단축키가 해당 버튼을 누르고 인식 표시를 남긴다', async () => {
    stubViewportWidth(true);
    const onClick = vi.fn();
    render(<Fixture selectedEntryId={1} />);
    const bookmark = screen.getByRole('button', { name: 'Bookmark' });
    bookmark.addEventListener('click', onClick);
    link('글 1').focus();

    await userEvent.keyboard('b');

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(bookmark.dataset.shortcutActive).toBe('true');
  });

  it('비활성 버튼(disabled·aria-disabled)은 누르지 않고 키의 기본 동작도 막지 않는다', () => {
    stubViewportWidth(true);
    const onClick = vi.fn();
    render(<Fixture selectedEntryId={1} toolDisabled />);
    for (const button of screen.getAllByRole('button')) button.addEventListener('click', onClick);
    link('글 1').focus();

    const bookmarkNotPrevented = fireEvent.keyDown(link('글 1'), { code: 'KeyB', key: 'b' });
    const readNotPrevented = fireEvent.keyDown(link('글 1'), { code: 'KeyR', key: 'r' });

    expect(bookmarkNotPrevented).toBe(true);
    expect(readNotPrevented).toBe(true);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('도구줄에 없는 단축키는 무시한다', () => {
    stubViewportWidth(true);
    render(<Fixture selectedEntryId={1} />);
    link('글 1').focus();

    expect(fireEvent.keyDown(link('글 1'), { code: 'KeyC', key: 'c' })).toBe(true);
  });

  it('펼친 Entry가 없으면 도구 단축키를 무시한다', () => {
    stubViewportWidth(true);
    render(<Fixture />);
    link('글 1').focus();

    expect(fireEvent.keyDown(link('글 1'), { code: 'KeyB', key: 'b' })).toBe(true);
  });

  it('펼친 Entry를 숨겨 둔 동안과 키를 누르고 있는 동안에는 도구 단축키를 무시한다', async () => {
    stubViewportWidth(false);
    const onClick = vi.fn();
    render(<Fixture selectedEntryId={1} />);
    screen.getByRole('button', { name: 'Bookmark' }).addEventListener('click', onClick);
    link('글 1').focus();
    fireEvent.keyDown(link('글 1'), { code: 'KeyB', key: 'b', repeat: true });
    expect(onClick).not.toHaveBeenCalled();

    panel('펼친 Entry').focus();
    await userEvent.keyboard('2');
    link('글 1').focus();
    await userEvent.keyboard('b');

    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('useReadingPanels 단축키를 처리하지 않는 경우', () => {
  it('입력창에 글을 쓰는 중에는 처리하지 않는다', async () => {
    stubViewportWidth(true);
    render(<Fixture selectedEntryId={1} />);
    const input = screen.getByLabelText('입력창');
    input.focus();

    await userEvent.keyboard('2');

    expect(document.activeElement).toBe(input);
    expect((input as HTMLInputElement).value).toBe('2');
  });

  it('Ctrl·Meta·Alt 조합키, 이미 처리된 키, 한글 조합 중인 키는 처리하지 않는다', () => {
    stubViewportWidth(true);
    render(<Fixture selectedEntryId={1} />);
    link('글 1').focus();

    for (const modifier of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }, { keyCode: 229 }]) {
      expect(fireEvent.keyDown(link('글 1'), { code: 'Digit1', key: '1', ...modifier })).toBe(true);
    }
    link('글 1').addEventListener('keydown', (event) => event.preventDefault(), { once: true });
    fireEvent.keyDown(link('글 1'), { code: 'Digit1', key: '1' });

    expect(document.activeElement).toBe(link('글 1'));
  });

  it('읽기 패널 바깥에서 일어난 키 입력은 처리하지 않는다', () => {
    stubViewportWidth(true);
    render(<Fixture selectedEntryId={1} />);
    const outside = document.body.appendChild(document.createElement('button'));
    outside.focus();

    expect(fireEvent.keyDown(outside, { code: 'Digit1', key: '1' })).toBe(true);

    outside.remove();
  });

  it('감싼 요소 밖에 있으면서 패널 표시를 단 요소의 키 입력도 처리하지 않는다', () => {
    stubViewportWidth(true);
    render(<Fixture selectedEntryId={1} />);
    const outsidePanel = document.body.appendChild(document.createElement('div'));
    outsidePanel.dataset.readingPanel = 'entries';
    const outside = outsidePanel.appendChild(document.createElement('button'));
    outside.focus();

    expect(fireEvent.keyDown(outside, { code: 'Digit3', key: '3' })).toBe(true);
    expect(document.activeElement).toBe(outside);

    outsidePanel.remove();
  });

  it('화면을 닫으면 window의 keydown 처리를 제거한다', () => {
    stubViewportWidth(true);
    const addEventListener = vi.spyOn(window, 'addEventListener');
    const removeEventListener = vi.spyOn(window, 'removeEventListener');
    const { unmount } = render(<Fixture />);
    const keydownRegistration = addEventListener.mock.calls.find(([type]) => type === 'keydown');
    expect(keydownRegistration).toBeDefined();

    unmount();

    expect(removeEventListener).toHaveBeenCalledWith('keydown', keydownRegistration?.[1]);
  });
});

/** Entry를 주소 대신 상태로 여는 화면. 목록은 한 줄로 세우거나 두 칸으로 나눈다. */
function SteppingFixture({ initialEntryId, columns = [['1', '2', '3']], dividerBefore, ...options }: { initialEntryId?: number; columns?: string[][]; dividerBefore?: string } & Pick<Parameters<typeof useReadingPanels>[0], 'onSwitchView' | 'onShowHelp' | 'feedList'>) {
  const [selectedEntryId, setSelectedEntryId] = useState(initialEntryId);
  const { rootRef, onFocusCapture, entriesInert, returnToEntries } = useReadingPanels({
    selectedEntryId,
    selectedFeedId: 'feed-a',
    onCloseDetail: () => { returnToEntries(); setSelectedEntryId(undefined); },
    ...options,
  });
  return (
    <div ref={rootRef} onFocusCapture={onFocusCapture}>
      <section aria-label="Feed 목록" data-reading-panel="feeds" tabIndex={-1}>
        <a href="#tab" data-view-tab="reading" aria-current="true">읽을거리 칸</a>
        <a href="#feed-1" data-navigation-item="feed:1">피드 1</a>
      </section>
      <section aria-label="Entry 목록" data-reading-panel="entries" tabIndex={-1} inert={entriesInert}>
        {columns.map((ids) => (
          <div key={ids[0]} data-navigation-column={columns.length > 1 ? '' : undefined}>
            {ids.map((id) => (
              <div key={id}>
                {id === dividerBefore && <p data-unread-divider>여기부터 새 글</p>}
                <a href={`#entry-${id}`} data-navigation-item={`entry:${id}`} aria-current={Number(id) === selectedEntryId ? 'true' : undefined} onClick={() => setSelectedEntryId(Number(id))}>{`글 ${id}`}</a>
              </div>
            ))}
          </div>
        ))}
      </section>
      {selectedEntryId !== undefined && (
        <section aria-label="펼친 Entry" data-reading-panel="detail" tabIndex={-1}>
          글 {selectedEntryId} 본문
          <textarea aria-label="대화 입력" />
        </section>
      )}
    </div>
  );
}

describe('useReadingPanels Entry 이어서 열기', () => {
  const opened = () => screen.queryByLabelText('펼친 Entry')?.textContent ?? null;

  it('J는 다음, K는 이전 Entry를 열고 양 끝에서 멈춘다', async () => {
    stubViewportWidth(true);
    render(<SteppingFixture initialEntryId={2} />);
    panel('펼친 Entry').focus();

    await userEvent.keyboard('j');
    expect(opened()).toBe('글 3 본문');
    await userEvent.keyboard('j');
    expect(opened()).toBe('글 3 본문');
    await userEvent.keyboard('kkk');
    expect(opened()).toBe('글 1 본문');
  });

  it('누르고 있는 동안에는 한 번만 연다', () => {
    stubViewportWidth(true);
    render(<SteppingFixture initialEntryId={1} />);
    panel('펼친 Entry').focus();

    expect(fireEvent.keyDown(panel('펼친 Entry'), { code: 'KeyJ', key: 'j', repeat: true })).toBe(false);
    expect(opened()).toBe('글 1 본문');
  });

  it('펼친 Entry가 없으면 포커스한 줄, "여기부터 새 글" 다음 줄, 첫 줄 차례로 연다', async () => {
    stubViewportWidth(true);
    const { unmount } = render(<SteppingFixture dividerBefore="2" />);
    link('글 3').focus();
    await userEvent.keyboard('j');
    expect(opened()).toBe('글 3 본문');
    unmount();

    const second = render(<SteppingFixture dividerBefore="2" />);
    link('피드 1').focus();
    await userEvent.keyboard('j');
    expect(opened()).toBe('글 2 본문');
    second.unmount();

    render(<SteppingFixture />);
    link('피드 1').focus();
    await userEvent.keyboard('j');
    expect(opened()).toBe('글 1 본문');
  });

  it('나란히 놓인 칸에서는 펼친 Entry가 있는 칸 안에서만 움직이고, 좌우 화살표로 옆 칸에 간다', async () => {
    stubViewportWidth(true);
    render(<SteppingFixture initialEntryId={2} columns={[['1', '2'], ['3']]} />);
    link('글 2').focus();

    await userEvent.keyboard('j');
    expect(opened()).toBe('글 2 본문');
    await userEvent.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(link('글 2'));
    await userEvent.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(link('글 3'));
    await userEvent.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(link('글 3'));
    await userEvent.keyboard('{ArrowLeft}');
    expect(document.activeElement).toBe(link('글 1'));
  });
});

describe('useReadingPanels Escape', () => {
  it('펼친 Entry를 닫고 목록의 그 줄로 포커스를 돌린다', async () => {
    stubViewportWidth(true);
    render(<SteppingFixture initialEntryId={2} />);
    panel('펼친 Entry').focus();

    await userEvent.keyboard('{Escape}');

    expect(screen.queryByLabelText('펼친 Entry')).toBeNull();
    expect(document.activeElement).toBe(link('글 2'));
  });

  it('대화 입력창에서는 닫지 않고 펼친 Entry로 나온다. 한글 조합 중에는 아무것도 하지 않는다', async () => {
    stubViewportWidth(true);
    render(<SteppingFixture initialEntryId={2} />);
    const input = screen.getByLabelText('대화 입력');
    input.focus();

    fireEvent.keyDown(input, { key: 'Escape', code: 'Escape', isComposing: true });
    expect(document.activeElement).toBe(input);

    await userEvent.keyboard('{Escape}');
    expect(document.activeElement).toBe(panel('펼친 Entry'));
  });

  it('좁은 화면에서 Feed 목록이 열려 있으면 목록만 닫는다', async () => {
    stubViewportWidth(true);
    const setOpen = vi.fn();
    render(<SteppingFixture initialEntryId={2} feedList={{ open: true, setOpen }} />);
    link('피드 1').focus();

    await userEvent.keyboard('{Escape}');

    expect(setOpen).toHaveBeenCalledExactlyOnceWith(false);
    expect(screen.getByLabelText('펼친 Entry')).toBeTruthy();
  });
});

describe('useReadingPanels 화면 전환과 도움말', () => {
  it('Shift+숫자는 패널 이동 대신 화면을 바꾸고, ?는 단축키 목록을 연다', () => {
    stubViewportWidth(true);
    const onSwitchView = vi.fn();
    const onShowHelp = vi.fn();
    render(<SteppingFixture onSwitchView={onSwitchView} onShowHelp={onShowHelp} />);
    link('글 1').focus();

    fireEvent.keyDown(link('글 1'), { code: 'Digit4', key: '$', shiftKey: true });
    fireEvent.keyDown(link('글 1'), { code: 'Digit4', key: '$', shiftKey: true, repeat: true });
    fireEvent.keyDown(link('글 1'), { code: 'Slash', key: '?', shiftKey: true });

    expect(onSwitchView).toHaveBeenCalledExactlyOnceWith(3);
    expect(onShowHelp).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(link('글 1'));
  });

  it('좁은 화면에서 1번 키는 닫힌 Feed 목록을 연다', async () => {
    stubViewportWidth(true);
    const setOpen = vi.fn();
    render(<SteppingFixture feedList={{ open: false, setOpen }} />);
    link('글 1').focus();

    await userEvent.keyboard('1');

    expect(setOpen).toHaveBeenCalledExactlyOnceWith(true);
  });
});
