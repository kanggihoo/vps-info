/**
 * 화면에서 부르는 API 모음. 브라우저의 HTTP 호출은 모두 이 파일을 거친다.
 * 요청 경로는 상대 `/api`라서 운영(같은 서버)과 로컬(Vite 프록시)에서 똑같이 동작한다.
 */
import type {
  AdminAttemptPage, NotificationAttemptView, NotificationPage, NotificationStatus,
  AdminErrorPage,
  AdminOverview,
  DeleteFeedRequest,
  DeepLUsageView,
  UpdateAdminFeedRequest,
  ApiErrorBody,
  BookmarkedEntryView,
  EntryConversationTurnRequest,
  EntryRangePage,
  EntryConversationTurnView,
  EntryView,
  FeedGroupView,
  FeedNavigationOrder,
  FeedSummary,
  FeedTitledEntryView,
  LlmModelsView,
  MoveReadCursorRequest,
  RankSnapshotView,
  RecordRankViewRequest,
  ReaderView,
  TranslationView,
} from '@trendboda/api-types';

/** 실패 응답. 서버가 실패 이유(`reason`)를 주면 화면이 안내 문구를 고를 때 쓴다. */
export class ApiError extends Error {
  readonly status: number;
  readonly reason: ApiErrorBody['reason'];

  constructor(message: string, status: number, reason: ApiErrorBody['reason']) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

/** 실패 응답의 안내 문구와 이유를 읽는다. JSON이 아니면 기본 안내를 쓴다. */
async function readFailureBody(response: Response): Promise<Partial<ApiErrorBody>> {
  try {
    const body: unknown = await response.json();
    return body && typeof body === 'object' ? body as Partial<ApiErrorBody> : {};
  } catch {
    return {};
  }
}

/**
 * JSON API를 호출한다. 실패 응답이면 `ApiError`를 던진다.
 *
 * @param keepalive - 페이지를 떠나는 중에도 요청이 끝까지 가게 한다(Read Cursor 저장, Opened At 기록).
 */
async function requestApi<Response>(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(`/api${path}`, {
    ...init,
    headers: init.body ? { 'content-type': 'application/json' } : undefined,
  });
  if (!response.ok) {
    const failure = await readFailureBody(response);
    throw new ApiError(failure.message ?? `${init.method ?? 'GET'} ${path} 실패: ${response.status}`, response.status, failure.reason);
  }
  return (response.status === 204 ? undefined : await response.json()) as Response;
}

export const apiClient = {
  /** 발송 내역과 상태별 건수를 조회한다. */
  listNotifications: (status?: NotificationStatus, before?: number) => {
    const query = new URLSearchParams();
    if (status) query.set('status', status);
    if (before) query.set('before', String(before));
    return requestApi<NotificationPage>('/admin/notifications' + (query.size ? '?' + query.toString() : ''));
  },
  /** 수동 재발송 이전을 포함한 HTTP 이력을 조회한다. */
  listNotificationAttempts: (id: number) => requestApi<NotificationAttemptView[]>('/admin/notifications/' + id + '/attempts'),
  /** 실패 확인은 재발송과 별개다. */
  acknowledgeNotification: (id: number) => requestApi<void>('/admin/notifications/' + id + '/acknowledge', { method: 'POST' }),
  /** 원래 알림을 다시 대기열에 넣는다. */
  retryNotification: (id: number) => requestApi<void>('/admin/notifications/' + id + '/retry', { method: 'POST' }),
  /** 수집기 응답과 Feed 운영 값을 함께 받는다(ADR-0017). */
  getAdminOverview: () => requestApi<AdminOverview>('/admin/overview'),
  /** Feed 주기·일시정지를 변경한다. */
  updateAdminFeed: (feedId: string, changes: UpdateAdminFeedRequest) => requestApi<void>(`/admin/feeds/${encodeURIComponent(feedId)}`, {
    method: 'PATCH', body: JSON.stringify(changes),
  }),
  /** 확인한 Feed와 건수를 함께 전송해 오래된 화면에서의 삭제를 막는다. */
  deleteAdminFeed: (scope: DeleteFeedRequest) => requestApi<void>(`/admin/feeds/${encodeURIComponent(scope.id)}`, {
    method: 'DELETE', body: JSON.stringify(scope),
  }),
  /** 수집은 collector에 맡긴다. */
  requestFeedFetch: (feedId: string) => requestApi<{ message: string }>(`/admin/feeds/${encodeURIComponent(feedId)}/fetch`, { method: 'POST' }),
  /** 해당 Feed에서 추출에 실패한 원문만 collector에 다시 예약한다. */
  retryContentExtraction: (feedId: string) => requestApi<{ queued: number }>(
    `/admin/feeds/${encodeURIComponent(feedId)}/retry-extraction`, { method: 'POST' }),
  /** 실패한 수집과 원문 저장 오류를 최신순으로 조회한다. */
  listAdminErrors: (feedId: string, before?: number) => requestApi<AdminErrorPage>(
    `/admin/feeds/${encodeURIComponent(feedId)}/errors${before ? '?before=' + before : ''}`),
  /** 화면에서 확인한 오류만 읽음으로 기록한다. */
  readAdminErrors: (feedId: string, ids: number[]) => requestApi<void>(`/admin/feeds/${encodeURIComponent(feedId)}/errors/read`, {
    method: 'POST', body: JSON.stringify({ ids }),
  }),
  /** 한 Feed의 수집 이력 페이지. */
  listAdminAttempts: (feedId: string, status?: 'success' | 'failed', before?: number) => {
    const query = new URLSearchParams({ limit: '3' });
    if (status) query.set('status', status);
    if (before !== undefined) query.set('before', String(before));
    return requestApi<AdminAttemptPage>(`/admin/feeds/${encodeURIComponent(feedId)}/attempts?${query}`);
  },
  /** 서버의 DeepL 키로 조회한 계정·키별 사용량. */
  getDeepLUsage: () => requestApi<DeepLUsageView>('/admin/deepl/usage'),
  /** 개인용 공통 Feed 배치(ADR-0016). */
  getFeedNavigationOrder: () => requestApi<FeedNavigationOrder>('/feed-navigation-order'),
  /** 두 구역의 전체 순서를 원자적으로 교체한다. */
  saveFeedNavigationOrder: (order: FeedNavigationOrder) => requestApi<FeedNavigationOrder>('/feed-navigation-order', { method: 'PUT', body: JSON.stringify(order) }),
  /** 선택한 Entry의 저장본만 읽는다. 보관하지 않은 글은 요약으로 표시한다. */
  storedBody: (entryId: number, signal: AbortSignal) =>
    requestApi<{ markdown: string | null }>(`/entries/${entryId}/stored-body`, { signal }),

  /** 전체 글에서 First Seen 기준 날짜 구간을 이어 읽는다. */
  listRange: (from: string, to: string, afterId?: number) => {
    const query = new URLSearchParams({ from, to, limit: '500' });
    if (afterId !== undefined) query.set('afterId', String(afterId));
    return requestApi<EntryRangePage>(`/entries?${query}`);
  },
  listFeeds: () => requestApi<FeedSummary[]>('/feeds'),

  /** Feed Group 선언(ADR-0010). 코드에만 있는 값이라 배포 사이에는 바뀌지 않는다. */
  listFeedGroups: () => requestApi<FeedGroupView[]>('/feed-groups'),

  /** 이 id보다 새로운 Entry를 오래된 것부터. */
  listEntriesAfter: (feedId: string, afterEntryId: number, limit: number) =>
    requestApi<EntryView[]>(`/feeds/${encodeURIComponent(feedId)}/entries?after=${afterEntryId}&limit=${limit}`),

  /** 이 id보다 오래된 Entry 중 가장 가까운 것들을 오래된 것부터. */
  listEntriesBefore: (feedId: string, beforeEntryId: number, limit: number) =>
    requestApi<EntryView[]>(`/feeds/${encodeURIComponent(feedId)}/entries?before=${beforeEntryId}&limit=${limit}`),

  /** Entry 하나와 Feed 이름. 화면 주소로 Entry를 바로 펼칠 때 쓴다. */
  getEntry: (entryId: number) => requestApi<FeedTitledEntryView>(`/entries/${entryId}`),

  /** Ranked Feed의 최신 Rank Snapshot과 지난번에 본 순위표 대비 변동(ADR-0022). */
  getRankSnapshot: (feedId: string) => requestApi<RankSnapshotView>(`/feeds/${encodeURIComponent(feedId)}/rank-snapshot`),

  /** 순위표를 본 것을 기록한다. 다음 순위표부터 이 Snapshot과 비교한다(ADR-0022). */
  recordRankView: (feedId: string, snapshotId: number) =>
    requestApi<void>(`/feeds/${encodeURIComponent(feedId)}/rank-view`, { method: 'PUT', body: JSON.stringify({ snapshotId } satisfies RecordRankViewRequest) }),

  moveReadCursor: (feedId: string, entryId: number) =>
    requestApi<{ readCursorEntryId: number }>(`/feeds/${encodeURIComponent(feedId)}/read-cursor`, {
      method: 'PUT',
      body: JSON.stringify({ entryId } satisfies MoveReadCursorRequest),
      keepalive: true,
    }),

  markOpened: (entryId: number) => requestApi<void>(`/entries/${entryId}/open`, { method: 'POST', keepalive: true }),

  setBookmarked: (entryId: number, bookmarked: boolean) =>
    requestApi<void>(`/entries/${entryId}/bookmark`, { method: bookmarked ? 'PUT' : 'DELETE' }),

  listBookmarks: () => requestApi<BookmarkedEntryView[]>('/bookmarks'),

  /** 저장된 본문을 우선 요청한다. refresh는 원문 사이트에 다시 요청한다(ADR-0023). */
  readOriginal: (entryId: number, options: { refresh?: boolean; signal?: AbortSignal } | AbortSignal = {}) => {
    const { refresh, signal } = options instanceof AbortSignal ? { signal: options, refresh: false } : options;
    return requestApi<ReaderView>(`/entries/${entryId}/reader${refresh ? '?refresh=1' : ''}`, { signal });
  },

  /** 제목·요약의 한국어 번역. 이미 번역이 있으면 서버가 DeepL을 부르지 않고 저장된 것을 준다. */
  translateEntry: (entryId: number) => requestApi<TranslationView>(`/entries/${entryId}/translation`, { method: 'POST' }),

  /** Entry 대화에 쓸 수 있는 엔진과 모델(ADR-0015). */
  listLlmModels: () => requestApi<LlmModelsView>('/llm/models'),

  /** Entry 대화 한 턴. 답이 다 만들어질 때까지 기다리므로 수십 초 걸릴 수 있다. */
  sendConversationTurn: (entryId: number, turn: EntryConversationTurnRequest) =>
    requestApi<EntryConversationTurnView>(`/entries/${entryId}/conversation`, { method: 'POST', body: JSON.stringify(turn) }),
};
