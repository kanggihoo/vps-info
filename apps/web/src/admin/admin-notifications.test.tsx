// @vitest-environment jsdom
/** 관리자 알림 탭에서 실제 API 모듈을 통해 조회, 실패 확인과 재발송을 검증한다. */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import type { NotificationPage, NotificationView } from '@trendboda/api-types';
import { AdminNotifications } from './admin-notifications.tsx';
import { AdminPanel } from './admin-panel.tsx';
import { apiClient } from '@/api-client';

const createdAt = '2026-12-20T08:00:00Z';
const item: NotificationView = {
  id: 32, topic: 'vps-codex-reset', action: 'publish', feedId: 'codex-reset', entryId: 13, status: 'failed',
  title: '초기화 예고', message: '오늘 오전 9시까지 초기화 예정', url: 'https://example.org/',
  createdAt, expiresAt: '2099-12-22T08:00:00Z', requestDeadline: '2099-12-22T08:00:00Z',
  scheduledAt: null, nextAttemptAt: null, acceptedAt: null,
  acknowledgedAt: null, lastError: 'HTTP 403', attemptCount: 1,
};
const page: NotificationPage = {
  counts: { failed: 1, pending: 1, processing: 0, accepted: 0, expired: 0, cancelled: 0 },
  items: [item], nextBefore: null,
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('관리 탭에서 발송 실패 이유와 시도 내역을 보고 확인 처리와 재발송을 별도로 요청한다', async () => {
  const user = userEvent.setup();
  const calls: string[] = [];
  const row = { ...item };
  vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValue({
    feeds: [], unreadErrors: [], contentDomainCircuits: [], collector: { status: 'unknown', lastSeenAt: null, runningFeedId: null },
  });
  vi.spyOn(apiClient, 'listLlmModels').mockResolvedValue({ engines: [] });
  vi.spyOn(apiClient, 'getDeepLUsage').mockRejectedValue(new Error('연결 안 됨'));
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    calls.push((init.method ?? 'GET') + ' ' + path);
    if (path.endsWith('attempts')) return Response.json([
      { id: 1, action: 'publish', startedAt: createdAt, finishedAt: '2026-12-20T08:00:01Z', statusCode: 403, error: '권한 오류' },
    ]);
    if (path.endsWith('acknowledge')) row.acknowledgedAt = createdAt;
    if (path.endsWith('retry')) { row.status = 'pending'; row.attemptCount = 0; row.nextAttemptAt = createdAt; }
    if (init.method) return new Response(null, { status: 204 });
    return Response.json({ ...page, items: [row] });
  });
  render(<AdminPanel />);
  await user.click(screen.getByRole('button', { name: '알림 발송' }));
  await screen.findByText('HTTP 403');
  await user.click(screen.getByRole('button', { name: '초기화 예고' }));
  expect(await screen.findByText('권한 오류')).toBeTruthy();
  expect(screen.getByText('1000 ms')).toBeTruthy();
  expect(screen.getByRole('link', { name: '원문 열기' }).getAttribute('href')).toBe(item.url);
  await user.click(screen.getByRole('button', { name: '실패 확인' }));
  await screen.findByText(/^확인함/);
  await user.click(screen.getByRole('button', { name: '재발송' }));
  await user.click(screen.getByRole('button', { name: '취소' }));
  expect(calls.some((path) => path.endsWith('retry'))).toBe(false);
  await user.click(screen.getByRole('button', { name: '재발송' }));
  await user.click(screen.getByRole('button', { name: '재발송 요청' }));
  await screen.findByText(/다음 시도/);
  expect(calls).toContain('POST /api/admin/notifications/32/acknowledge');
  expect(calls).toContain('POST /api/admin/notifications/32/retry');
  expect(calls).toContain('GET /api/admin/notifications/32/attempts');
});

it('필터, 이전과 다음 페이지 및 조회 오류 복구를 지원한다', async () => {
  const user = userEvent.setup();
  const fetch = vi.fn(async (path: string) => Response.json(path.includes('before') ? { ...page, items: [], nextBefore: null } :
    { ...page, nextBefore: 31 })).mockRejectedValueOnce(new Error('조회 실패'));
  vi.stubGlobal('fetch', fetch);
  render(<AdminNotifications />);
  await screen.findByRole('alert');
  await user.click(screen.getByRole('button', { name: '다시 시도' }));
  await screen.findByText('초기화 예고');
  await user.click(screen.getByRole('button', { name: /^실패/ }));
  await user.click(await screen.findByRole('button', { name: '다음' }));
  expect(await screen.findByText(/조건에 맞는 알림/)).toBeTruthy();
  expect(fetch.mock.calls.map(([path]) => path)).toContain('/api/admin/notifications?status=failed&before=31');
  await user.click(screen.getByRole('button', { name: '이전' }));
  await screen.findByText('초기화 예고');
  fetch.mockRejectedValueOnce(new Error('갱신 실패'));
  await user.click(screen.getByRole('button', { name: '새로고침' }));
  await screen.findByText('갱신 실패');
  expect(screen.getByText('초기화 예고')).toBeTruthy();
});

it('예약 시각이 남아 있어도 확인 중 요청 기한에 도달하면 재발송하지 않는다', async () => {
  const scheduledAt = '2026-12-20T09:00:00Z';
  const requestDeadline = '2026-12-20T08:59:50Z';
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(requestDeadline) - 1);
  vi.spyOn(apiClient, 'listNotifications').mockResolvedValue({ ...page, items: [
    { ...item, action: 'schedule', scheduledAt, expiresAt: scheduledAt, requestDeadline },
  ] });
  vi.spyOn(apiClient, 'listNotificationAttempts').mockResolvedValue([]);
  const send = vi.spyOn(apiClient, 'retryNotification').mockResolvedValue(undefined);
  render(<AdminNotifications />);
  await userEvent.click(await screen.findByText('초기화 예고'));
  expect(screen.getByText(/:\d{2}:50$/).getAttribute('datetime')).toBe(requestDeadline);
  await userEvent.click(screen.getByRole('button', { name: '재발송' }));
  clock.mockReturnValue(Date.parse(requestDeadline));
  await userEvent.click(screen.getByRole('button', { name: '재발송 요청' }));
  expect(send).not.toHaveBeenCalled();
  expect(screen.getByText('요청 기한이 지났습니다.')).toBeTruthy();
  expect(screen.getByRole('button', { name: '실패 확인' })).toBeTruthy();
});

it('재발송 요청을 보낸 뒤 기한이 지나면 서버의 거절 사유를 표시하고 재요청을 막는다', async () => {
  const deadline = Date.parse(item.requestDeadline);
  const clock = vi.spyOn(Date, 'now').mockReturnValue(deadline - 1);
  vi.spyOn(apiClient, 'listNotifications').mockResolvedValue(page);
  vi.spyOn(apiClient, 'listNotificationAttempts').mockResolvedValue([]);
  vi.spyOn(apiClient, 'retryNotification').mockImplementation(async () => {
    clock.mockReturnValue(deadline);
    throw new Error('기한이 남아 있는 최종 실패만 재발송할 수 있습니다.');
  });
  render(<AdminNotifications />);
  await userEvent.click(await screen.findByText('초기화 예고'));
  await userEvent.click(screen.getByRole('button', { name: '재발송' }));
  await userEvent.click(screen.getByRole('button', { name: '재발송 요청' }));
  expect((await screen.findByRole('alert')).textContent).toContain('최종 실패만');
  expect(screen.queryByRole('button', { name: /재발송/ })).toBeNull();
  expect(screen.getByText('요청 기한이 지났습니다.')).toBeTruthy();
});

it('기한이 지난 실패는 재발송하지 않고 상세 조회 장애를 별도로 표시한다', async () => {
  const expired = '2000-01-01T00:00:00Z';
  vi.spyOn(apiClient, 'listNotifications').mockResolvedValue({ ...page, items: [{ ...item, expiresAt: expired, requestDeadline: expired }] });
  vi.spyOn(apiClient, 'listNotificationAttempts').mockRejectedValueOnce(new Error('오류')).mockResolvedValue([]);
  render(<AdminNotifications />);
  await userEvent.click(await screen.findByText('초기화 예고'));
  await screen.findByRole('alert');
  expect(screen.queryByRole('button', { name: '재발송' })).toBeNull();
  await userEvent.click(screen.getByText('다시 조회'));
  await waitFor(() => expect(screen.getByText('아직 발송 시도가 없습니다.')).toBeTruthy());
});
