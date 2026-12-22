// @vitest-environment jsdom
/** 테마별 풍경과 로고, 빗소리의 실제 사용자 조작을 확인한다. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { feedDefinitions } from '@trendboda/backend/feed-definitions';
import { FeedMark, Landscape } from './feed-mark.tsx';
import { RainButton } from './rain-button.tsx';
import { ReadingFormat } from './reading-format.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.removeAttribute('style');
});

it('등록한 Feed는 모두 로컬 로고로 표시한다', () => {
  const { container } = render(<>{feedDefinitions.map(({ id, title }) => <FeedMark key={id} id={id} title={title} />)}</>);
  const icons = container.querySelectorAll('img');
  expect(icons).toHaveLength(feedDefinitions.length);
  for (const icon of icons) expect(icon.getAttribute('src')).toMatch(/^\/library\/logos\/[^/]+$/);
});

it('로고가 없거나 깨져도 이니셜이 남고, 같은 Feed의 그림은 유지된다', () => {
  const { container, rerender } = render(<FeedMark id="claude-dev-blog" title="Claude" />);
  const logo = container.querySelector('img')!;
  expect(logo.src).toContain('/library/logos/claude-dev.svg');
  fireEvent.error(logo);
  expect(screen.getByText('C')).toBeTruthy();
  rerender(<FeedMark id="other" title="Other" />);
  expect(screen.getByText('O')).toBeTruthy();
  rerender(<Landscape feedId="geeknews" />);
  expect(container.querySelector('.library-landscape')?.getAttribute('aria-hidden')).toBe('true');
});

it('글자 크기와 행간을 바꿔도 다시 열었을 때 설정값이 유지된다', () => {
  render(<ReadingFormat />);
  fireEvent.click(screen.getByLabelText('읽기 설정'));
  fireEvent.click(screen.getByLabelText('줄 간격 줄이기'));
  fireEvent.click(screen.getByLabelText('글자 크기 늘리기'));
  expect(document.documentElement.style.getPropertyValue('--reader-size')).toBe('19px');
  expect(document.documentElement.style.getPropertyValue('--reader-leading')).toBe('1.75');
  fireEvent.keyDown(document, { key: 'Escape' });
  fireEvent.click(screen.getByLabelText('읽기 설정'));
  expect(screen.getByText('19px')).toBeTruthy();
});

it('재생 전에는 음원을 받지 않고, 디코딩한 구간만 반복하며 탭을 숨기면 정지한다', async () => {
  const source = { start: vi.fn(), stop: vi.fn(), connect: vi.fn(), loop: false, loopStart: 0, loopEnd: 0, onended: () => {} };
  const gain = { gain: { setValueAtTime: vi.fn(), setTargetAtTime: vi.fn() }, connect: vi.fn() };
  source.connect.mockReturnValue(gain);
  const close = vi.fn(async () => undefined);
  vi.stubGlobal('AudioContext', class {
    currentTime = 1;
    state = 'running';
    close = close;
    resume = vi.fn(async () => undefined);
    decodeAudioData = vi.fn(async () => ({}));
    createBufferSource = () => source;
    createGain = () => gain;
  });
  const fetchSound = vi.fn(async () => new Response('sound'));
  vi.stubGlobal('fetch', fetchSound);
  render(<RainButton />);
  expect(fetchSound).not.toHaveBeenCalled();
  fireEvent.click(screen.getByLabelText('빗소리 재생'));
  await screen.findByLabelText('빗소리 정지');
  expect(fetchSound).toHaveBeenCalledWith('/library/forest-rain.mp3');
  expect(source.loop).toBe(true);
  expect([source.loopStart, source.loopEnd]).toEqual([1, 101]);
  expect(source.start).toHaveBeenCalledWith(0, 1);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  fireEvent(document, new Event('visibilitychange'));
  expect(source.stop).toHaveBeenCalledTimes(1);
  source.onended();
  expect(close).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByLabelText('빗소리 재생'));
  await waitFor(() => expect(source.start).toHaveBeenCalledTimes(2));
  expect(fetchSound).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByLabelText('빗소리 정지'));
});

it('음원 준비가 실패하면 버튼으로 다시 시도할 수 있다', async () => {
  const close = vi.fn(async () => undefined);
  vi.stubGlobal('AudioContext', class {
    close = close;
    resume = vi.fn(async () => undefined);
  });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
  render(<RainButton />);
  fireEvent.click(screen.getByLabelText('빗소리 재생'));
  expect(await screen.findByLabelText('빗소리 재시도')).toBeTruthy();
  expect(close).toHaveBeenCalledTimes(1);
});
