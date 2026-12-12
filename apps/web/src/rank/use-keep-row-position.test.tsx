// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useKeepRowPosition } from './use-keep-row-position.ts';

function Fixture({ selectedEntryId, onReady }: { selectedEntryId: number | undefined; onReady: (remember: (entryId: number | undefined) => void) => void }) {
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  onReady(useKeepRowPosition(scrollAreaRef, selectedEntryId));
  return <div ref={scrollAreaRef} data-testid="area"><a href="#7" data-navigation-item="entry:7">줄</a></div>;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('고르거나 닫아서 줄의 높이가 달라지면 그만큼 스크롤해 같은 자리에 둔다', () => {
  let rowTop = 400;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, rowTop, 0, 0));
  let remember: (entryId: number | undefined) => void = () => {};
  const onReady = (next: typeof remember) => { remember = next; };
  const { rerender, getByTestId } = render(<Fixture selectedEntryId={undefined} onReady={onReady} />);
  const area = getByTestId('area');

  remember(7);
  rowTop = 430; // 머리의 줄 수가 늘어 아래로 밀렸다.
  rerender(<Fixture selectedEntryId={7} onReady={onReady} />);
  expect(area.scrollTop).toBe(30);

  rowTop = 445; // 닫으면서 다시 달라졌다.
  rerender(<Fixture selectedEntryId={undefined} onReady={onReady} />);
  expect(area.scrollTop).toBe(45);
});
