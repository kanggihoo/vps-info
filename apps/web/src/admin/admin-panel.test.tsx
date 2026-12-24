// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AdminFeed, AdminOverview, DeepLUsageView, LlmModelsView } from '@trendboda/api-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatAdminDate } from './admin-display.ts';
import { AdminPanel } from './admin-panel.tsx';
import { apiClient } from '@/api-client';

function makeAdminFeed(id: string, title: string, overrides: Partial<AdminFeed> = {}): AdminFeed {
  return {
    id,
    title,
    kind: 'standard',
    scheduledExternally: false, rss: false,
    prefetchContent: false, prefetchContentSupported: true, entryCount: 0, storedCount: 0, extractionFailureCount: 0, bookmarkCount: 0,
    intervalMinutes: 60,
    nextRunAt: '2026-11-18T03:00:00.000Z',
    paused: false,
    manualRequestedAt: null,
    consecutiveFailures: 0,
    lastSuccessAt: '2026-11-18T02:00:00.000Z',
    latestAttempt: null,
    ...overrides,
  };
}

function makeOverview(feeds: AdminFeed[], runningFeedId: string | null = null): AdminOverview {
  return { feeds, unreadErrors: [], contentDomainCircuits: [], collector: { status: 'alive', lastSeenAt: '2026-11-18T02:59:00.000Z', runningFeedId } };
}

const llmModels: LlmModelsView = { engines: [{ engine: 'anthropic', title: 'Claude', available: true, models: [{ value: 'claude-sonnet', title: 'Sonnet' }] }] };
const deepLUsage: DeepLUsageView = {
  characterCount: 1500,
  characterLimit: 500000,
  apiKeyCharacterCount: null,
  apiKeyCharacterLimit: null,
  periodStart: null,
  periodEnd: null,
  checkedAt: '2026-11-18T02:59:00.000Z',
};

/** 테스트가 직접 끝내는 요청. 응답이 도착하는 순서를 조절할 때 쓴다. */
function makeDeferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Value>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function mockIntegrations() {
  vi.spyOn(apiClient, 'listLlmModels').mockResolvedValue(llmModels);
  vi.spyOn(apiClient, 'getDeepLUsage').mockResolvedValue(deepLUsage);
}

const scrollTo = vi.fn();

beforeEach(() => {
  // 상세를 열어도 보고 있던 목록을 강제로 스크롤하지 않는다.
  scrollTo.mockClear();
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { value: scrollTo, configurable: true, writable: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('AdminPanel 관리 상태', () => {
  it('받기 전에는 불러오는 중 표시를, 받으면 자동 수집 상태와 Feed 표를 보여 준다', async () => {
    vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValue(
      makeOverview([makeAdminFeed('hn-best', 'Hacker News Best'), makeAdminFeed('wanted-backend', '원티드 백엔드', { scheduledExternally: true })], 'hn-best'),
    );
    mockIntegrations();
    render(<AdminPanel />);

    expect(screen.getByLabelText('Feed 상태 불러오는 중')).toBeTruthy();
    const operations = within(await screen.findByRole('region', { name: 'Feed별 수집 현황' }));
    expect(operations.getByText('Hacker News Best')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: '원티드' })).getByText('원티드 백엔드')).toBeTruthy();
    const collector = within(screen.getByRole('region', { name: '자동 수집 상태' }));
    expect(collector.getByText('응답 중')).toBeTruthy();
    expect(collector.getByText('Hacker News Best 수집 중')).toBeTruthy();
    expect(screen.queryByLabelText('Feed 상태 불러오는 중')).toBeNull();
  });

  it('조회에 실패하면 오류를 보이고, 다시 시도해서 성공하면 오류를 지우고 표를 보여 준다', async () => {
    const getAdminOverview = vi
      .spyOn(apiClient, 'getAdminOverview')
      .mockRejectedValueOnce(new Error('관리 API 오류'))
      .mockResolvedValueOnce(makeOverview([makeAdminFeed('hn-best', 'Hacker News Best')]));
    mockIntegrations();
    render(<AdminPanel />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('관리 API 오류');

    await userEvent.click(within(alert).getByRole('button', { name: '다시 시도' }));

    await screen.findByRole('region', { name: 'Feed별 수집 현황' });
    expect(screen.queryByText('관리 API 오류')).toBeNull();
    expect(getAdminOverview).toHaveBeenCalledTimes(2);
  });

  it('Error가 아닌 값으로 실패하면 기본 오류 문구를 보여 준다', async () => {
    vi.spyOn(apiClient, 'getAdminOverview').mockRejectedValue('문자열 오류');
    mockIntegrations();
    render(<AdminPanel />);

    expect((await screen.findByRole('alert')).textContent).toContain('관리 상태를 불러오지 못했습니다.');
  });

  it('새로고침을 연달아 눌러도 먼저 보낸 요청의 늦은 응답이 최신 응답을 덮어쓰지 않는다', async () => {
    const firstRequest = makeDeferred<AdminOverview>();
    const secondRequest = makeDeferred<AdminOverview>();
    vi.spyOn(apiClient, 'getAdminOverview')
      .mockReturnValueOnce(firstRequest.promise)
      .mockReturnValueOnce(secondRequest.promise);
    mockIntegrations();
    render(<AdminPanel />);

    await userEvent.click(screen.getByRole('button', { name: '수집 상태 새로고침' }));
    await act(async () => secondRequest.resolve(makeOverview([makeAdminFeed('new-feed', '새 응답 Feed')])));
    await act(async () => firstRequest.resolve(makeOverview([makeAdminFeed('old-feed', '오래된 응답 Feed')])));

    expect(screen.getByRole('button', { name: '새 응답 Feed 상세 보기' })).toBeTruthy();
    expect(screen.queryByText('오래된 응답 Feed')).toBeNull();
  });

  it('먼저 보낸 요청이 늦게 실패해도 최신 응답 위에 오류를 띄우지 않는다', async () => {
    const firstRequest = makeDeferred<AdminOverview>();
    const secondRequest = makeDeferred<AdminOverview>();
    vi.spyOn(apiClient, 'getAdminOverview')
      .mockReturnValueOnce(firstRequest.promise)
      .mockReturnValueOnce(secondRequest.promise);
    mockIntegrations();
    render(<AdminPanel />);

    await userEvent.click(screen.getByRole('button', { name: '수집 상태 새로고침' }));
    await act(async () => secondRequest.resolve(makeOverview([makeAdminFeed('new-feed', '새 응답 Feed')])));
    await act(async () => firstRequest.reject(new Error('늦게 온 오류')));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: '새 응답 Feed 상세 보기' })).toBeTruthy();
  });

  it('주기적으로 조회하지 않고 탭에 복귀할 때 한 번만 다시 읽는다', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const getAdminOverview = vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValue(makeOverview([makeAdminFeed('hn-best', 'Hacker News Best')]));
    mockIntegrations();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    const { unmount } = render(<AdminPanel />);
    await screen.findByRole('region', { name: 'Feed별 수집 현황' });
    expect(getAdminOverview).toHaveBeenCalledTimes(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(getAdminOverview).toHaveBeenCalledTimes(1);
    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(getAdminOverview).toHaveBeenCalledTimes(1);
    visibility.mockReturnValue('visible');
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(getAdminOverview).toHaveBeenCalledTimes(2);
    unmount();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(getAdminOverview).toHaveBeenCalledTimes(2);
  });
});

describe('AdminPanel Feed 조치와 이력', () => {
  it('Feed 조치가 끝나면 관리 상태를 다시 읽어 표에 반영한다', async () => {
    const getAdminOverview = vi
      .spyOn(apiClient, 'getAdminOverview')
      .mockResolvedValueOnce(makeOverview([makeAdminFeed('hn-best', 'Hacker News Best')]))
      .mockResolvedValueOnce(makeOverview([makeAdminFeed('hn-best', 'Hacker News Best', { manualRequestedAt: '2026-11-18T03:00:00.000Z' })]));
    const requestFeedFetch = vi.spyOn(apiClient, 'requestFeedFetch').mockResolvedValue(undefined as never);
    mockIntegrations();
    render(<AdminPanel />);
    const operations = within(await screen.findByRole('region', { name: 'Feed별 수집 현황' }));

    vi.spyOn(apiClient, 'listAdminAttempts').mockResolvedValue({ attempts: [], nextBefore: null });
    await userEvent.click(operations.getByRole('button', { name: 'Hacker News Best 상세 보기' }));
    const drawer = within(await screen.findByRole('dialog'));
    await userEvent.click(drawer.getByRole('button', { name: '지금 수집' }));

    await waitFor(() => expect(drawer.getByRole('button', { name: '요청됨' })).toBeTruthy());
    expect(requestFeedFetch).toHaveBeenCalledWith('hn-best');
    expect(getAdminOverview).toHaveBeenCalledTimes(2);
    expect(drawer.getByText('수집을 요청했습니다. 차례가 되면 시작합니다.')).toBeTruthy();
  });

  it('Feed 상세를 열 때 목록을 이동하지 않고 Esc로 닫으면 원래 행으로 돌아온다', async () => {
    vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValue(makeOverview([makeAdminFeed('hn-best', 'Hacker News Best')]));
    const listAdminAttempts = vi.spyOn(apiClient, 'listAdminAttempts').mockResolvedValue({ attempts: [], nextBefore: null });
    mockIntegrations();
    render(<AdminPanel />);
    expect(screen.queryByRole('region', { name: 'Hacker News Best 수집 기록' })).toBeNull();

    await userEvent.click(await screen.findByRole('button', { name: 'Hacker News Best 상세 보기' }));

    await screen.findByRole('region', { name: 'Hacker News Best 수집 기록' });
    expect(listAdminAttempts).toHaveBeenCalledWith('hn-best', undefined, undefined);
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Hacker News Best' }));
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '수집 기록' }));
    expect(scrollTo).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Hacker News Best 상세 보기' }));
  });
});

describe('AdminPanel 외부 연동 상태', () => {
  it('LLM과 DeepL 상태를 불러와 보여 준다', async () => {
    vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValue(makeOverview([]));
    mockIntegrations();
    render(<AdminPanel />);

    const llm = within(screen.getByRole('region', { name: 'LLM 연결 상태' }));
    expect(await llm.findByText('서비스 연결됨')).toBeTruthy();
    expect(llm.getByText('Claude: 인증 정보 있음')).toBeTruthy();
    const deepL = within(screen.getByRole('region', { name: 'DeepL 사용량' }));
    expect(deepL.getByText('1,500 / 500,000 문자')).toBeTruthy();
    expect(deepL.getByText('0.3% 사용')).toBeTruthy();
  });

  it('한쪽만 실패하면 실패한 쪽에만 오류를 보이고 다른 쪽은 그대로 보여 준다', async () => {
    vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValue(makeOverview([]));
    vi.spyOn(apiClient, 'listLlmModels').mockRejectedValue(new Error('LLM 서비스 응답 없음'));
    vi.spyOn(apiClient, 'getDeepLUsage').mockResolvedValue(deepLUsage);
    render(<AdminPanel />);

    const llm = within(screen.getByRole('region', { name: 'LLM 연결 상태' }));
    expect((await llm.findByRole('alert')).textContent).toBe('LLM 서비스 응답 없음');
    expect(within(screen.getByRole('region', { name: 'DeepL 사용량' })).getByText('1,500 / 500,000 문자')).toBeTruthy();
  });

  it('Error가 아닌 값으로 실패하면 연동별 기본 오류 문구를 보여 준다', async () => {
    vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValue(makeOverview([]));
    vi.spyOn(apiClient, 'listLlmModels').mockRejectedValue('문자열');
    vi.spyOn(apiClient, 'getDeepLUsage').mockRejectedValue('문자열');
    render(<AdminPanel />);

    expect((await within(screen.getByRole('region', { name: 'LLM 연결 상태' })).findByRole('alert')).textContent).toBe('LLM에 연결하지 못했습니다.');
    expect((await within(screen.getByRole('region', { name: 'DeepL 사용량' })).findByRole('alert')).textContent).toBe('DeepL 사용량을 조회하지 못했습니다.');
  });

  it('새로고침을 누르면 두 연동을 다시 조회하는 동안 버튼을 막고, 성공하면 오류를 지운다', async () => {
    vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValue(makeOverview([]));
    const refreshedModels = makeDeferred<LlmModelsView>();
    const listLlmModels = vi
      .spyOn(apiClient, 'listLlmModels')
      .mockRejectedValueOnce(new Error('LLM 서비스 응답 없음'))
      .mockReturnValueOnce(refreshedModels.promise);
    const getDeepLUsage = vi.spyOn(apiClient, 'getDeepLUsage').mockResolvedValue(deepLUsage);
    render(<AdminPanel />);
    const llm = within(screen.getByRole('region', { name: 'LLM 연결 상태' }));
    await llm.findByRole('alert');

    await userEvent.click(llm.getByRole('button', { name: '새로고침' }));

    expect(llm.queryByRole('alert')).toBeNull();
    expect((llm.getByRole('button', { name: '새로고침' }) as HTMLButtonElement).disabled).toBe(true);
    expect((within(screen.getByRole('region', { name: 'DeepL 사용량' })).getByRole('button', { name: '새로고침' }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => refreshedModels.resolve(llmModels));
    expect(llm.getByText('서비스 연결됨')).toBeTruthy();
    expect((llm.getByRole('button', { name: '새로고침' }) as HTMLButtonElement).disabled).toBe(false);
    expect(listLlmModels).toHaveBeenCalledTimes(2);
    expect(getDeepLUsage).toHaveBeenCalledTimes(2);
  });

  it('DeepL 새로고침 버튼도 두 연동을 함께 다시 조회한다', async () => {
    vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValue(makeOverview([]));
    const listLlmModels = vi.spyOn(apiClient, 'listLlmModels').mockResolvedValue(llmModels);
    const getDeepLUsage = vi.spyOn(apiClient, 'getDeepLUsage').mockResolvedValue(deepLUsage);
    render(<AdminPanel />);
    const deepL = within(screen.getByRole('region', { name: 'DeepL 사용량' }));
    await deepL.findByText('1,500 / 500,000 문자');

    await userEvent.click(deepL.getByRole('button', { name: '새로고침' }));

    await waitFor(() => expect(getDeepLUsage).toHaveBeenCalledTimes(2));
    expect(listLlmModels).toHaveBeenCalledTimes(2);
    expect((await deepL.findByText('1,500 / 500,000 문자'))).toBeTruthy();
  });
});

it('장애 도메인의 다음 확인 시각과 오류를 읽기 전용으로 표시하고 원티드 설정을 막는다', async () => {
  mockIntegrations();
  const updatedAt = '2026-12-14T01:00:00Z';
  const overview = makeOverview([makeAdminFeed('wanted-backend', '원티드', { scheduledExternally: true, prefetchContentSupported: false })]);
  overview.contentDomainCircuits = [
    { domain: 'blocked.org', state: 'open', consecutiveFailures: 3, openedUntil: '2026-12-14T02:00:00Z', lastError: 'HTTP 429', updatedAt },
    { domain: 'probe.org', state: 'half_open', consecutiveFailures: 4, openedUntil: null, lastError: '시간 초과', updatedAt },
    { domain: 'slow.org', state: 'closed', consecutiveFailures: 1, openedUntil: null, lastError: null, updatedAt },
  ];
  vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValue(overview);
  render(<AdminPanel />);
  const region = within(await screen.findByRole('region', { name: '원문 사이트 기록' }));
  expect(region.getByRole('row', { name: /blocked.org.*차단.*3.*12.*14.*:00.*HTTP 429/ })).toBeTruthy();
  expect(region.getByRole('row', { name: /probe.org.*복구 확인.*4.*시간 초과/ })).toBeTruthy();
  expect(region.getByRole('row', { name: /slow.org.*지난 실패.*1/ })).toBeTruthy();
  expect(region.queryByRole('button')).toBeNull();
  vi.spyOn(apiClient, 'listAdminAttempts').mockResolvedValue({ attempts: [], nextBefore: null });
  await userEvent.click(screen.getByRole('button', { name: '원티드 상세 보기' }));
  await userEvent.click(screen.getByRole('button', { name: '설정' }));
  expect(screen.getByRole<HTMLButtonElement>('button', { name: '원티드 원문 자동 저장' }).disabled).toBe(true);
});

it('장애가 없으면 어떤 도메인이 목록에 나타나는지 안내한다', async () => {
  mockIntegrations();
  vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValue(makeOverview([]));
  render(<AdminPanel />);
  expect(await screen.findByText('원문 사이트에 연결하지 못하거나 요청이 차단되면 여기에 최근 오류가 표시됩니다.')).toBeTruthy();
});

it('같은 분의 수집 대상과 검색 결과를 필터링하고 상세에서 앞뒤로 이동한다', async () => {
  const time = new Date(Date.now() + 60_000).toISOString();
  const overview = makeOverview([
    makeAdminFeed('geeknews', 'GeekNews', { nextRunAt: time, rss: true }),
    makeAdminFeed('openai-news', 'OpenAI News', { nextRunAt: time }),
    makeAdminFeed('hn-best', 'Hacker News Best', { paused: true, nextRunAt: time }),
  ]);
  vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValue(overview);
  vi.spyOn(apiClient, 'listAdminAttempts').mockResolvedValue({ attempts: [], nextBefore: null });
  mockIntegrations();
  render(<AdminPanel />);
  await userEvent.click(await screen.findByRole('button', { name: 'GeekNews 외 1개' }));
  expect(screen.queryByRole('button', { name: 'Hacker News Best 상세 보기' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'GeekNews 상세 보기' }));
  expect(screen.getByRole('dialog').textContent).toContain('RSS');
  await userEvent.click(screen.getByRole('button', { name: '다음 Feed' }));
  expect(screen.getByRole('dialog', { name: 'OpenAI News' })).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: '이전 Feed' }));
  expect(screen.getByRole('dialog', { name: 'GeekNews' })).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: '닫기' }));
  await userEvent.click(await screen.findByText('전체 보기'));
  await userEvent.click(screen.getByRole('button', { name: '일시정지 1' }));
  expect(screen.queryByRole('button', { name: 'GeekNews 상세 보기' })).toBeNull();
  await userEvent.type(screen.getByRole('searchbox'), 'openai');
  expect(screen.getByText('조건에 맞는 Feed가 없습니다.')).toBeTruthy();
  await userEvent.click(screen.getByText('전체 보기'));
  expect(screen.getByRole('button', { name: 'Hacker News Best 상세 보기' })).toBeTruthy();
});

it('최신 수집에 성공해도 이전 오류를 종류별로 보여주며 종을 누르면 오류 탭을 연다', async () => {
  const overview = makeOverview([makeAdminFeed('geeknews', 'GeekNews', { nextRunAt: new Date(Date.now() + 600_000).toISOString() })]);
  const issue = { id: 1, feedId: 'geeknews', attemptId: 1, entryId: null, domain: null, message: '연결 실패', readAt: null, occurredAt: '2026-12-16T05:00:00Z', count: 3 };
  overview.unreadErrors = [issue, { ...issue, id: 2, attemptId: null, entryId: 5, count: 1, message: '15초 초과' }];
  vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValue(overview);
  const list = vi.spyOn(apiClient, 'listAdminErrors').mockResolvedValue({ errors: [], nextBefore: null });
  mockIntegrations();
  render(<AdminPanel />);
  expect(await screen.findByText(/미확인 오류 4건/)).toBeTruthy();
  expect(screen.getByText(/3건 중 최근 오류/)).toBeTruthy();
  expect(screen.getByText(/원문 저장 실패.*15초 초과/)).toBeTruthy();
  expect(screen.getByText('정상')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'GeekNews 미확인 오류 4건' }));
  expect(await screen.findByText('아직 발생한 오류가 없습니다.')).toBeTruthy();
  expect(list).toHaveBeenCalledWith('geeknews', undefined);
  expect(screen.getByRole('button', { name: '오류 4' }).getAttribute('aria-pressed')).toBe('true');
});

it('실패가 계속되면 미확인 요약과 중복하지 않고 읽은 뒤에도 원인을 보여준다', async () => {
  const startedAt = new Date().toISOString();
  const latestAttempt = { id: 10, status: 'failed' as const, startedAt, finishedAt: startedAt, feedId: 'geeknews', insertedEntryCount: null, errorMessage: 'RSS 실패' };
  const overview = makeOverview([makeAdminFeed('geeknews', 'GeekNews', { nextRunAt: new Date(Date.now() + 60_000).toISOString(), latestAttempt })]);
  const issue = { id: 2, count: 3, feedId: 'geeknews', attemptId: 10, entryId: null, domain: null, message: 'RSS 실패', occurredAt: startedAt, readAt: null };
  vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValueOnce({ ...overview, unreadErrors: [issue] }).mockResolvedValue(overview);
  mockIntegrations();
  render(<AdminPanel />);
  const summary = within(await screen.findByRole('region', { name: '수집 일정과 미확인 오류' }));
  expect(summary.getAllByText('RSS 실패')).toHaveLength(1);
  expect(summary.getByText('미확인 3건')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: '수집 상태 새로고침' }));
  await waitFor(() => expect(summary.queryByText('미확인 3건')).toBeNull());
  expect(summary.getByText('RSS 실패')).toBeTruthy();
});

it('다음 수집에는 예정 시각과 대상만 표시하고 시각이 지나도 타이머로 갱신하지 않는다', async () => {
  const nextRunAt = new Date(Date.now() + 120_000).toISOString();
  const get = vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValue(makeOverview([makeAdminFeed('geeknews', 'GeekNews', { nextRunAt })]));
  mockIntegrations();
  vi.useFakeTimers();
  render(<AdminPanel />);
  await act(() => vi.advanceTimersByTimeAsync(0));
  const summary = screen.getByRole('region', { name: '수집 일정과 미확인 오류' });
  expect(summary.textContent).toBe('다음 수집' + formatAdminDate(nextRunAt) + 'GeekNews');
  const initial = summary.textContent;
  await act(() => vi.advanceTimersByTimeAsync(8 * 60_000));
  expect(summary.textContent).toBe(initial);
  expect(get).toHaveBeenCalledTimes(1);
});

describe('Feed 표에서 바로 관리', () => {
  const row = makeAdminFeed('geeknews', 'GeekNews', { entryCount: 1200, storedCount: 850, bookmarkCount: 7 });
  const openMenu = async () => userEvent.click(await screen.findByRole('button', { name: 'GeekNews 관리' }));

  it('행을 열지 않고 두 설정만 각각 바꾸고 대기·저장 현황과 오류를 표시한다', async () => {
    mockIntegrations();
    const paused = { ...row, paused: true };
    vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValueOnce(makeOverview([row]))
      .mockResolvedValueOnce(makeOverview([paused])).mockResolvedValue(makeOverview([{ ...paused, prefetchContent: true }]));
    const update = vi.spyOn(apiClient, 'updateAdminFeed').mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined)
      .mockRejectedValue(new Error('설정 저장 실패'));
    render(<AdminPanel />);
    const auto = await screen.findByRole('switch', { name: 'GeekNews 자동 수집' });
    const content = screen.getByRole('switch', { name: 'GeekNews 원문 자동 저장' });
    expect(screen.getByText('850 / 1,200')).toBeTruthy();
    expect(auto.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(auto);
    expect(update).toHaveBeenCalledWith('geeknews', { paused: true });
    expect(auto.getAttribute('aria-checked')).toBe('false');
    await userEvent.click(content);
    expect(update).toHaveBeenCalledWith('geeknews', { prefetchContent: true });
    expect(screen.getByText('켜짐 · 대기')).toBeTruthy();
    await userEvent.click(content);
    expect((await screen.findByRole('alert')).textContent).toContain('설정 저장 실패');
    expect(content.getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('관리 메뉴에서 지금 수집과 상세 설정을 연다', async () => {
    mockIntegrations();
    vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValue(makeOverview([row]));
    const request = vi.spyOn(apiClient, 'requestFeedFetch').mockResolvedValue({ message: '요청됨' });
    render(<AdminPanel />);
    await openMenu();
    await userEvent.click(await screen.findByRole('menuitem', { name: '지금 수집' }));
    expect(request).toHaveBeenCalledWith('geeknews');
    expect(screen.queryByRole('dialog')).toBeNull();
    await openMenu();
    await userEvent.click(await screen.findByRole('menuitem', { name: '상세 설정' }));
    expect(within(await screen.findByRole('dialog')).getByRole('spinbutton')).toBeTruthy();
  });

  it('삭제 범위를 확인하고 취소·실패·재시도 후 성공했을 때만 목록에서 제거한다', async () => {
    mockIntegrations();
    const get = vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValue(makeOverview([row]));
    const remove = vi.spyOn(apiClient, 'deleteAdminFeed').mockRejectedValueOnce(new Error('수집 중')).mockResolvedValue(undefined);
    const deleted = vi.fn();
    render(<AdminPanel onDeleted={deleted} />);
    const confirm = async () => {
      await openMenu();
      await userEvent.click(await screen.findByRole('menuitem', { name: '완전 삭제' }));
      return within(await screen.findByRole('dialog'));
    };
    const dialog = await confirm();
    expect(dialog.getByText(/Entry 1,200개.*850개.*Bookmark 7개/)).toBeTruthy();
    await userEvent.click(dialog.getByRole('button', { name: '취소' }));
    expect(remove).not.toHaveBeenCalled();
    const again = await confirm();
    await userEvent.click(again.getByRole('button', { name: '완전 삭제' }));
    expect((await again.findByRole('alert')).textContent).toBe('수집 중');
    expect(deleted).not.toHaveBeenCalled();
    get.mockResolvedValue(makeOverview([]));
    await userEvent.click(again.getByRole('button', { name: '완전 삭제' }));
    expect(remove).toHaveBeenCalledWith({ id: 'geeknews', entryCount: 1200, bookmarkCount: 7 });
    expect(deleted).toHaveBeenCalledWith('geeknews');
    expect(screen.queryByRole('button', { name: 'GeekNews 상세 보기' })).toBeNull();
  });
});

it('과거 글의 404 알림을 한 줄에 모으고 같은 Feed의 추출 실패 건수로 다시 수집한다', async () => {
  vi.stubGlobal('IntersectionObserver', class {
    observe = vi.fn();
    disconnect = vi.fn();
    takeRecords = () => [];
  });
  const overview = makeOverview([makeAdminFeed('geeknews', 'GeekNews', {
    prefetchContent: true, extractionFailureCount: 5, nextRunAt: new Date(Date.now() + 600_000).toISOString(),
  })]);
  overview.unreadErrors = [{ id: 1, feedId: 'geeknews', attemptId: null, entryId: 5, domain: 'example.org', message: 'HTTP 404',
    original: { title: '글', url: 'https://example.org/', past: true, unavailableStatus: 404 },
    readAt: null, occurredAt: '2026-12-16T05:00:00Z', count: 35 }];
  vi.spyOn(apiClient, 'getAdminOverview').mockResolvedValue(overview);
  vi.spyOn(apiClient, 'listAdminErrors').mockResolvedValue({ errors: overview.unreadErrors, nextBefore: null });
  const retry = vi.spyOn(apiClient, 'retryContentExtraction').mockResolvedValue({ queued: 5 });
  mockIntegrations();
  render(<AdminPanel />);
  expect(await screen.findByText(/과거 글 35건.*404/)).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'GeekNews 미확인 오류 35건' }));
  expect(await screen.findByText('본문 추출 실패 5건')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: '본문 다시 수집' }));
  expect(retry).toHaveBeenCalledWith('geeknews');
});
