/** 신호 합치기, 재시도 타이머, 종료와 네트워크 오류 분류를 실제 대기 없이 확인한다. */
import { afterEach, expect, it, vi } from 'vitest';
import { sendToNtfy, type Delivery } from './ntfy.ts';
import { notificationEvents } from './outbox.ts';
import { startNotificationWorker, startPublisher } from './worker.ts';

vi.mock('./delivery.ts', () => ({ deliverNext: vi.fn(), nextDeliveryTime: vi.fn() }));

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it('유휴 시간에는 조회하지 않고 신호와 가장 이른 타이머, 시간 단위 복구 확인에서만 작업한다', async () => {
  vi.useFakeTimers();
  expect(startPublisher('')).toBeUndefined();
  const run = vi.fn(async () => false);
  const nextTime = vi.fn(async (): Promise<Date | undefined> => undefined)
    .mockResolvedValueOnce(new Date(Date.now() + 30_000));
  const stop = startNotificationWorker(run, nextTime);
  await vi.advanceTimersByTimeAsync(29_999);
  expect(run).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(run).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(50 * 60_000);
  expect(run).toHaveBeenCalledTimes(2);
  notificationEvents.emit('ready');
  await vi.advanceTimersByTimeAsync(1);
  expect(run).toHaveBeenCalledTimes(3);
  await vi.advanceTimersByTimeAsync(3_600_000);
  expect(run).toHaveBeenCalledTimes(4);
  await stop();
  expect(vi.getTimerCount()).toBe(0);
  expect(notificationEvents.listenerCount('ready')).toBe(0);
});

it('실행 중 신호는 한 번 더 조회하며 실패 후에도 다시 처리하고 종료 시 진행 중 요청을 기다린다', async () => {
  vi.useFakeTimers();
  let complete!: (value: boolean) => void;
  const run = vi.fn(async () => false).mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('DB 오류'))
    .mockImplementationOnce(() => new Promise<boolean>((resolve) => { complete = resolve; }));
  const stop = startNotificationWorker(run, async () => undefined);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(run).toHaveBeenCalledTimes(3);
  notificationEvents.emit('ready');
  notificationEvents.emit('ready');
  expect(run).toHaveBeenCalledTimes(3);
  complete(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(run).toHaveBeenCalledTimes(4);
  run.mockImplementationOnce(() => new Promise<boolean>((resolve) => { complete = resolve; }));
  notificationEvents.emit('ready');
  const stopped = stop();
  complete(true);
  await stopped;
  expect(vi.getTimerCount()).toBe(0);
});

const job: Delivery = {
  title: '예고', topic: 'vps-codex-reset', action: 'publish', sequenceId: 'abc', priority: 4,
  message: '알림', url: 'https://example.org', scheduledAt: null,
};

it('재시도 응답 시각을 읽고 헤더, 예외, 서버 본문을 결과에 포함하지 않는다', async () => {
  vi.useFakeTimers();
  const result = await sendToNtfy(job, 'example', async (url, options) => {
    expect(url).toEqual(new URL('http://ntfy/'));
    expect(options).toMatchObject({ redirect: 'error', headers: { Authorization: 'Bearer example' } });
    return new Response('private', { status: 429, headers: { 'Retry-After': '180' } });
  });
  expect(result).toEqual({ error: 'HTTP 429', statusCode: 429, retryAfter: Date.now() + 180_000, retryable: true });
  const at = new Date(Date.now() + 60_000).toUTCString();
  expect(await sendToNtfy(job, 'example', async () =>
    new Response('', { status: 503, headers: { 'Retry-After': at } }))).toMatchObject({ retryable: true, retryAfter: Date.parse(at) });
  expect(await sendToNtfy(job, 'example', async () => new Response('', { status: 403 })))
    .toMatchObject({ retryable: false, error: 'HTTP 403' });
  expect(await sendToNtfy(job, 'example', async () => { throw new Error('private'); }))
    .toEqual({ retryable: true, error: 'ntfy 연결 실패', statusCode: null });
  expect(await sendToNtfy(job, 'example', async () => { throw new DOMException('private', 'TimeoutError'); }))
    .toMatchObject({ retryable: true, error: '요청 시간 초과' });
});
