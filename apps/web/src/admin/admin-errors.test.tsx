// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiClient } from '@/api-client';
import { AdminErrors } from './admin-errors.tsx';

const makeError = (id: number) => ({ id, feedId: 'geeknews', message: '실패 ' + id, readAt: null, domain: null,
  attemptId: id, entryId: null, occurredAt: '2026-12-15T20:00:00Z' });
let notify: (entries: Partial<IntersectionObserverEntry>[]) => void;
let pending: Partial<IntersectionObserverEntry>[];
function show(id: number, ratio = 1) {
  notify([{ target: screen.getByText('실패 ' + id).closest('li')!, isIntersecting: ratio > 0, intersectionRatio: ratio }]);
}
beforeEach(() => {
  pending = [];
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: typeof notify) { notify = callback; }
    observe = vi.fn();
    unobserve = vi.fn();
    takeRecords = () => pending.splice(0);
    disconnect = vi.fn();
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('화면에서 벗어난 오류와 숨겨진 탭은 제외하고 충분히 보인 건만 기록한다', async () => {
  const refresh = vi.fn(async () => {});
  const read = vi.spyOn(apiClient, 'readAdminErrors').mockResolvedValue(undefined);
  vi.spyOn(apiClient, 'listAdminErrors').mockResolvedValue({ errors: [makeError(1), makeError(2)], nextBefore: null });
  render(<AdminErrors feedId="geeknews" onRead={refresh} />);
  await screen.findByText('실패 1');
  vi.useFakeTimers();
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  show(1);
  await act(() => vi.advanceTimersByTimeAsync(800));
  expect(read).not.toHaveBeenCalled();
  hidden.mockReturnValue(false);
  fireEvent(document, new Event('visibilitychange'));
  notify([1, 2].map((id) => ({ target: screen.getByText('실패 ' + id).closest('li')!, intersectionRatio: 1, isIntersecting: true })));
  show(2, 0.5);
  await act(() => vi.advanceTimersByTimeAsync(699));
  expect(read).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(read).toHaveBeenCalledExactlyOnceWith('geeknews', [1]);
  expect(screen.getByText('읽음')).toBeTruthy();
  expect(screen.getByText('안 읽음')).toBeTruthy();
  expect(refresh).toHaveBeenCalledTimes(1);
});

it('두 페이지에서 동시에 확인한 오류를 20건씩 저장하고 실패한 묶음만 다시 시도한다', async () => {
  const ids = Array.from({ length: 20 }, (_, index) => 21 - index);
  vi.spyOn(apiClient, 'listAdminErrors')
    .mockResolvedValueOnce({ errors: ids.map(makeError), nextBefore: 2 })
    .mockResolvedValueOnce({ errors: [makeError(1)], nextBefore: null });
  const read = vi.spyOn(apiClient, 'readAdminErrors').mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error('offline')).mockResolvedValue(undefined);
  render(<AdminErrors feedId="geeknews" onRead={async () => {}} />);
  fireEvent.click(await screen.findByText('이전 오류 더 보기'));
  await screen.findByText('실패 1');
  vi.useFakeTimers();
  notify(screen.getAllByRole('listitem').map((target) => ({ target, isIntersecting: true, intersectionRatio: 1 })));
  await act(() => vi.advanceTimersByTimeAsync(700));
  expect(read).toHaveBeenNthCalledWith(1, 'geeknews', ids);
  expect(read).toHaveBeenNthCalledWith(2, 'geeknews', [1]);
  expect(screen.getAllByText('읽음')).toHaveLength(20);
  expect(screen.getByText('안 읽음')).toBeTruthy();
  fireEvent.click(screen.getByText('다시 시도'));
  show(1);
  await act(() => vi.advanceTimersByTimeAsync(700));
  expect(read).toHaveBeenCalledTimes(3);
  expect(read).toHaveBeenLastCalledWith('geeknews', [1]);
  expect(screen.getAllByText('읽음')).toHaveLength(21);
});

it('같은 오류의 진입과 이탈이 한 번에 전달되면 마지막 노출 상태를 따른다', async () => {
  const read = vi.spyOn(apiClient, 'readAdminErrors').mockResolvedValue(undefined);
  vi.spyOn(apiClient, 'listAdminErrors').mockResolvedValue({ errors: [makeError(1), makeError(2)], nextBefore: null });
  render(<AdminErrors feedId="geeknews" onRead={async () => {}} />);
  await screen.findByText('실패 1');
  vi.useFakeTimers();
  const first = screen.getByText('실패 1').closest('li')!;
  const second = screen.getByText('실패 2').closest('li')!;
  notify([
    { target: first, isIntersecting: true, intersectionRatio: 1 },
    { target: second, isIntersecting: true, intersectionRatio: 0.85 },
    { target: first, isIntersecting: true, intersectionRatio: 0.84 },
  ]);
  await act(() => vi.advanceTimersByTimeAsync(700));
  expect(read).toHaveBeenCalledExactlyOnceWith('geeknews', [2]);
});

it('먼저 본 오류를 저장하고 화면을 다시 그려도 다른 오류의 노출 시간은 이어진다', async () => {
  const read = vi.spyOn(apiClient, 'readAdminErrors').mockResolvedValue(undefined);
  vi.spyOn(apiClient, 'listAdminErrors').mockResolvedValue({ errors: [makeError(1), makeError(2)], nextBefore: null });
  const { rerender } = render(<AdminErrors feedId="geeknews" onRead={async () => {}} />);
  await screen.findByText('실패 1');
  vi.useFakeTimers();
  show(1);
  await act(() => vi.advanceTimersByTimeAsync(300));
  show(2);
  await act(() => vi.advanceTimersByTimeAsync(400));
  expect(read).toHaveBeenCalledExactlyOnceWith('geeknews', [1]);
  const refresh = vi.fn(async () => {});
  rerender(<AdminErrors feedId="geeknews" onRead={refresh} />);
  await act(() => vi.advanceTimersByTimeAsync(299));
  expect(read).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(read).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenLastCalledWith('geeknews', [2]);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(screen.getAllByText('읽음')).toHaveLength(2);
});

it('저장 직전까지 전달되지 않은 이탈도 확인하고 다시 보인 시점부터 700ms를 센다', async () => {
  const read = vi.spyOn(apiClient, 'readAdminErrors').mockResolvedValue(undefined);
  vi.spyOn(apiClient, 'listAdminErrors').mockResolvedValue({ errors: [makeError(1)], nextBefore: null });
  render(<AdminErrors feedId="geeknews" onRead={async () => {}} />);
  const target = (await screen.findByText('실패 1')).closest('li')!;
  vi.useFakeTimers();
  show(1);
  await act(() => vi.advanceTimersByTimeAsync(699));
  pending.push({ target, isIntersecting: false, intersectionRatio: 0 });
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(read).not.toHaveBeenCalled();
  show(1);
  await act(() => vi.advanceTimersByTimeAsync(699));
  expect(read).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(read).toHaveBeenCalledExactlyOnceWith('geeknews', [1]);
});

it('저장이 실패하면 알림을 유지하고 직접 재시도할 수 있다', async () => {
  vi.spyOn(apiClient, 'listAdminErrors').mockResolvedValue({ errors: [makeError(1)], nextBefore: null });
  const read = vi.spyOn(apiClient, 'readAdminErrors').mockRejectedValueOnce(new Error()).mockResolvedValue(undefined);
  render(<AdminErrors feedId="geeknews" onRead={async () => {}} />);
  await screen.findByText('실패 1');
  vi.useFakeTimers();
  show(1);
  await act(() => vi.advanceTimersByTimeAsync(700));
  expect(screen.getByRole('alert').textContent).toContain('저장하지 못했습니다');
  fireEvent.click(screen.getByText('다시 시도'));
  show(1);
  await act(() => vi.advanceTimersByTimeAsync(700));
  expect(read).toHaveBeenCalledTimes(2);
  expect(screen.getByText('읽음')).toBeTruthy();
});

it('오류 조회 재시도 후 이전 페이지를 붙이고 닫을 때 읽음 예약을 취소한다', async () => {
  const read = vi.spyOn(apiClient, 'readAdminErrors').mockResolvedValue(undefined);
  const list = vi.spyOn(apiClient, 'listAdminErrors').mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce({ errors: [makeError(2)], nextBefore: 2 })
    .mockResolvedValueOnce({ errors: [{ ...makeError(1), domain: 'example.org', entryId: 1, attemptId: null }], nextBefore: null });
  const { unmount } = render(<AdminErrors feedId="geeknews" onRead={async () => {}} />);
  fireEvent.click(await screen.findByText('다시 시도'));
  fireEvent.click(await screen.findByText('이전 오류 더 보기'));
  expect(await screen.findByText('example.org')).toBeTruthy();
  expect(list).toHaveBeenLastCalledWith('geeknews', 2);
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  vi.useFakeTimers();
  show(1);
  unmount();
  await act(() => vi.advanceTimersByTimeAsync(700));
  expect(read).not.toHaveBeenCalled();
});

it('과거 원문의 제목과 주소를 표시하고 접근할 수 없는 이유를 구별한다', async () => {
  const items = ([404, 410, 451] as const).map((status) => ({
    ...makeError(status), entryId: status, attemptId: null,
    original: { past: true, title: '제목 ' + status, url: status === 451 ? 'file:///etc/passwd' : 'https://example.org/' + status, unavailableStatus: status },
  }));
  vi.spyOn(apiClient, 'listAdminErrors').mockResolvedValue({ errors: items, nextBefore: null });
  render(<AdminErrors feedId="geeknews" onRead={async () => {}} />);
  expect(await screen.findByText('제목 404')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'https://example.org/410' }).getAttribute('href')).toBe('https://example.org/410');
  expect(screen.getAllByRole('link')).toHaveLength(2);
  expect(screen.getAllByText('과거 글 · 원문 접근 불가')).toHaveLength(3);
  expect(screen.getByText(/찾을 수 없습니다 \(404\)/)).toBeTruthy();
  expect(screen.getByText(/제공되지 않습니다 \(410\)/)).toBeTruthy();
  expect(screen.getByText(/법적 사유.*451/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: '본문 다시 수집' })).toBeNull();
});

it('추출 실패 재수집은 활성화된 Feed에서만 요청하고 실제 예약 건수를 알린다', async () => {
  const refresh = vi.fn(async () => {});
  vi.spyOn(apiClient, 'listAdminErrors').mockResolvedValue({ errors: [makeError(1)], nextBefore: null });
  const retry = vi.spyOn(apiClient, 'retryContentExtraction').mockRejectedValueOnce(new Error('예약 실패'))
    .mockResolvedValueOnce({ queued: 4 }).mockResolvedValueOnce({ queued: 0 });
  const props = { feedId: 'geeknews', onRead: refresh, extractionFailures: 5 };
  const { rerender } = render(<AdminErrors {...props} />);
  expect(await screen.findByText(/자동 저장을 켜면/)).toBeTruthy();
  expect(screen.queryByText('본문 다시 수집')).toBeNull();
  rerender(<AdminErrors {...props} enabled />);
  fireEvent.click(screen.getByText('본문 다시 수집'));
  expect(await screen.findByText('예약 실패')).toBeTruthy();
  fireEvent.click(screen.getByText('본문 다시 수집'));
  expect(await screen.findByText(/원문 4건을 다시 수집/)).toBeTruthy();
  expect(retry).toHaveBeenCalledWith('geeknews');
  expect(refresh).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('본문 다시 수집'));
  expect(await screen.findByText('다시 수집할 원문이 없습니다.')).toBeTruthy();
});
