/**
 * API 응답 타입. 서버(`apps/backend`)와 화면(`apps/web`)이 함께 import해서 두 쪽의 계약이 어긋나지 않게 한다.
 * 날짜는 JSON으로 오가므로 ISO 8601 문자열이다.
 */

/** Feed 종류(ADR-0009). Standard Feed는 시간순 타임라인, Ranked Feed는 순위표로 본다. */
export type FeedKind = 'standard' | 'ranked';

/** Feed Navigation Order의 한 줄. Feed Group은 통째로 배치한다(ADR-0016). */
export type FeedNavigationItem = { kind: 'feed' | 'group'; id: string };

/** 조회·수정 API가 공유하는 개인용 공통 순서(ADR-0016). 배열 순서가 화면 순서다. */
export type FeedNavigationOrder = { standard: FeedNavigationItem[]; ranked: FeedNavigationItem[] };

/** Feed Group의 축 하나(기간, 언어, 구역). `values`의 순서가 화면의 탭·선택지 순서다(ADR-0010). */
export type FeedGroupAxis = {
  key: string;
  /** 화면에 보이는 축 이름(`기간`). */
  title: string;
  values: { value: string; title: string }[];
};

/**
 * `GET /api/feed-groups`의 항목 하나. 한 정보원의 여러 Feed를 화면에서 한 줄로 묶는다(ADR-0010).
 * 첫 번째 축은 탭으로, 나머지 축은 드롭다운으로 고른다.
 */
export type FeedGroupView = {
  id: string;
  /** 왼쪽 목록에 보이는 이름(`Trendshift`). */
  title: string;
  axes: FeedGroupAxis[];
};

/** Feed가 어느 Feed Group의 어느 변형인지. `variant`는 축 key → 값이다(`{ period: 'weekly', language: 'all' }`). */
export type FeedGroupMembership = {
  id: string;
  variant: Record<string, string>;
};

/** `GET /api/feeds`의 항목 하나. */
export type FeedSummary = {
  id: string;
  /** 화면에 보이는 이름. 코드의 Feed 선언에서 온다. Group에 든 Feed도 변형까지 적은 전체 이름이다. */
  title: string;
  kind: FeedKind;
  /** 속한 Feed Group. 없으면 `null`이고 왼쪽 목록에 혼자 한 줄로 보인다. */
  group: FeedGroupMembership | null;
  /** Read Cursor보다 새로운 Entry 수. Ranked Feed는 Read Cursor가 없어서 항상 0이다. */
  unreadCount: number;
  /** 마지막으로 본 순위표 뒤에 새로 들어온 Entry 수. 순위표를 보면 0이 된다. 한 번도 보지 않은 순위표와 Standard Feed는 0이다(ADR-0022). */
  rankSnapshotNewCount: number;
  /** Read Cursor. 마지막으로 지나간 Entry의 id. 한 번도 읽지 않았으면 `null`. */
  readCursorEntryId: number | null;
  /** 이 Feed에서 가장 최근에 저장된 Entry의 id. Entry가 없으면 `null`. */
  latestEntryId: number | null;
  /** 연속 실패 수. 0보다 크면 화면에 경고를 띄운다(ADR-0005). */
  consecutiveFailures: number;
  nextRunAt: string;
};

/**
 * 화면에 보내는 Entry. 정보원 원본(`raw`)은 포함하지 않는다(ADR-0003).
 */
export type EntryView = {
  id: number;
  feedId: string;
  url: string;
  title: string;
  publishedAt: string | null;
  author: string | null;
  summary: string | null;
  /** Feed마다 다른 필드(HN의 `score`, `commentCount`, `commentsUrl` 등). */
  extra: Record<string, unknown> | null;
  firstSeenAt: string;
  openedAt: string | null;
  bookmarkedAt: string | null;
  /** 원문 상태만 제공한다. Markdown은 Reader API에서만 받는다(ADR-0023). */
  contentStatus: EntryContentStatus | null;
  /** 제목의 한국어 번역. 번역 버튼을 누른 적이 없으면 `null`(ADR-0011). */
  translatedTitle: string | null;
  /** 요약의 한국어 번역. 번역하지 않았거나 원문 요약이 없으면 `null`. */
  translatedSummary: string | null;
};

/**
 * Rank Snapshot 안에서 Entry가 비교 기준(Rank Baseline)과 비교해 어떤 상태인지(ADR-0022).
 * - `new`: 기준에 없었고, 기준을 수집한 뒤에 처음 발견했다
 * - `reentered`: 기준에 없었지만 그전에 발견한 적이 있다
 * - `stayed`: 기준에도 있었다. 순위 변동은 `previousRank`와 비교한다
 */
export type RankMovement = 'new' | 'reentered' | 'stayed';

/** 최신 Rank Snapshot의 한 줄. */
export type RankedEntryView = EntryView & {
  rank: number;
  /** 이번 수집의 수치(HN의 `score`, `commentCount` 등). */
  metrics: Record<string, unknown> | null;
  /** 기준 Snapshot의 순위. 기준에 없었으면 `null`. */
  previousRank: number | null;
  previousMetrics: Record<string, unknown> | null;
  /** 비교할 Snapshot이 없으면(첫 Snapshot) `null`이다. */
  movement: RankMovement | null;
};

/** 기준 Snapshot에는 있었는데 최신 Snapshot에서 빠진 Entry. */
export type DroppedEntryView = EntryView & { previousRank: number };

/** `GET /api/feeds/:feedId/rank-snapshot`의 응답. */
export type RankSnapshotView = {
  /** 최신 Snapshot의 id. 화면이 이 순위표를 봤다고 기록할 때 보낸다. 아직 Snapshot이 없으면 `null`. */
  snapshotId: number | null;
  /** 최신 Snapshot을 만든 수집의 시작 시각. 아직 Snapshot이 없으면 `null`. */
  takenAt: string | null;
  /** 비교 기준으로 쓴 Snapshot의 수집 시각. 없으면 `null`. */
  previousTakenAt: string | null;
  /** 기준 Snapshot을 사용자가 마지막으로 본 시각. `null`이면 본 것이 아니라 직전 수집과 비교했다(처음 보는 순위표, ADR-0022). */
  previousViewedAt: string | null;
  /** 순위순. */
  entries: RankedEntryView[];
  /** 기준에서의 순위순. */
  droppedEntries: DroppedEntryView[];
};

/** Feed 이름을 함께 준 Entry. 여러 Feed가 섞이거나(Bookmark 목록) Entry 하나만 조회할 때 쓴다. */
export type FeedTitledEntryView = EntryView & { feedTitle: string };

/** `GET /api/bookmarks`의 항목 하나. */
export type BookmarkedEntryView = FeedTitledEntryView;

/** `nextAfterId`를 다음 페이지의 `afterId`로 쓴다. /api/published-entries는 마지막 글의 게시일(없으면 First Seen)을 `afterDate`로 함께 보낸다. */
export type EntryRangePage = {
  entries: FeedTitledEntryView[];
  nextAfterId: number | null;
};

/** 로컬 작업자에게 전달할 미저장 원문 한 건. */
export type MissingEntry = Pick<EntryView, 'id' | 'feedId' | 'url' | 'summary'>;

/** 미저장 원문은 최신 id부터 읽고 이전 페이지의 마지막 id를 afterId로 보낸다. */
export type MissingPage = { contentStatus: 'missing'; entries: MissingEntry[]; nextAfterId: number | null };

/** `GET /api/entries/:entryId/reader`의 성공 응답. 저장본 또는 새로 추출한 원문 본문이다(ADR-0023). */
export type ReaderView = {
  /** 원문 페이지의 제목. 페이지에서 찾지 못하면 `null`. */
  title: string | null;
  /** 본문 Markdown. HTML이 섞여 있을 수 있어 화면이 허용 목록으로 걸러 그린다. */
  markdown: string;
  siteName: string | null;
  byline: string | null;
  /**
   * 정보원이 공고에 준 마감일(`YYYY-MM-DD`). 채용 공고에서 마감이 있을 때만 준다.
   * 서버가 Entry의 `extra.deadline`에도 저장하므로 다음부터는 목록 카드에 보인다(ADR-0013).
   */
  deadline?: string;
};

/**
 * 원문 읽기 실패 이유(502 응답의 `reason`).
 * - `upstream-status`: 원문 페이지가 200이 아닌 상태로 응답했다
 * - `timeout`: 15초 안에 받지 못했다
 * - `too-large`: 5MB를 넘었다
 * - `not-html`: HTML이 아니다(PDF 등)
 * - `unreachable`: 연결하지 못했다(주소 오류, 내부망 주소 등)
 * - `encoding`: HTTP 압축을 해제할 수 없다
 * - `empty`: 받았지만 뽑은 본문이 비었다
 */
export type ReaderFailureReason = 'upstream-status' | 'timeout' | 'too-large' | 'not-html' | 'unreachable' | 'encoding' | 'empty';

/** `POST /api/entries/:entryId/translation`의 성공 응답. */
export type TranslationView = {
  translatedTitle: string;
  translatedSummary: string | null;
};

/**
 * 번역 실패 이유(503·502 응답의 `reason`).
 * - `translation-disabled`: 서버에 DeepL 키가 없다
 * - `translation-auth`: DeepL이 키를 거부했다
 * - `translation-quota`: 이번 달 DeepL 한도를 다 썼다
 * - `translation-busy`: DeepL에 요청이 몰렸다. 잠시 뒤 다시 시도한다
 * - `translation-failed`: 그 밖의 실패
 */
export type TranslationFailureReason = 'translation-disabled' | 'translation-auth' | 'translation-quota' | 'translation-busy' | 'translation-failed';

/** Entry 대화를 만드는 엔진(ADR-0018). 값은 pi-ai provider id다. Claude·OpenAI는 구독으로, OpenRouter는 API 키로 인증한다. */
export type LlmEngine = 'anthropic' | 'openai' | 'openrouter';

/** 엔진 하나와 고를 수 있는 모델. */
export type LlmEngineView = {
  engine: LlmEngine;
  /** 화면에 보이는 이름(`Claude`). */
  title: string;
  /** 서버에 이 엔진의 인증 정보가 있는지. 없으면 화면에서 고를 수 없다. */
  available: boolean;
  /** `value`는 pi-ai 모델 id, `title`은 화면에 보이는 이름이다. */
  models: { value: string; title: string }[];
};

/** `GET /api/llm/models`의 응답. */
export type LlmModelsView = {
  engines: LlmEngineView[];
};

/** `POST /api/entries/:entryId/conversation`의 요청 본문. 대화 기록은 `llm` 서비스가 메모리에 들고 있다(ADR-0018). */
export type EntryConversationTurnRequest = {
  question: string;
  /** 이어 갈 대화. 첫 질문이면 `null`이고, 그때 Entry와 원문 본문이 함께 들어간다. */
  sessionId: string | null;
  /** 첫 질문에서만 쓴다. 이어 가는 대화는 처음 고른 엔진·모델을 그대로 쓴다. */
  engine: LlmEngine;
  model: string;
  /** 화면이 원문 읽기로 받아 둔 본문 Markdown. 첫 질문에서만 쓰며, 없으면 제목·요약만으로 답한다. */
  original: string | null;
};

/** `POST /api/entries/:entryId/conversation`의 성공 응답. */
export type EntryConversationTurnView = {
  sessionId: string;
  /** 답 Markdown. 화면은 HTML과 이미지를 그리지 않는다(ADR-0015). */
  answer: string;
};

/**
 * `app` 서버가 `llm` 서비스의 `POST /turns`에 보내는 본문. 화면은 쓰지 않는다.
 * Entry의 제목·주소·요약은 화면이 아니라 서버가 DB에서 채운다.
 */
export type LlmTurnRequest = Omit<EntryConversationTurnRequest, 'original'> & {
  /** 첫 질문에서만 있다. */
  entry: { title: string; url: string; summary: string | null; original: string | null } | null;
};

/**
 * Entry 대화 실패 이유(502·503·504 응답의 `reason`).
 * - `llm-disabled`: 서버에 `llm` 서비스 주소가 없다
 * - `llm-unreachable`: `llm` 서비스에 연결하지 못했다
 * - `llm-unavailable`: 고른 엔진의 인증 정보가 없다
 * - `conversation-expired`: `llm` 서비스가 재시작되어 대화 세션이 사라졌다
 * - `llm-timeout`: 답을 제때 받지 못했다
 * - `llm-failed`: 그 밖의 실패(사용 한도 초과 포함)
 */
export type ConversationFailureReason = 'llm-disabled' | 'llm-unreachable' | 'llm-unavailable' | 'conversation-expired' | 'llm-timeout' | 'llm-failed';

/** API 오류 응답 본문. `reason`은 화면이 안내 문구를 고를 때 쓴다. */
export type ApiErrorBody = {
  message: string;
  reason?: ReaderFailureReason | TranslationFailureReason | ConversationFailureReason;
};

/** `PUT /api/feeds/:feedId/read-cursor`의 요청 본문. */
export type MoveReadCursorRequest = {
  /** 화면에서 마지막으로 지나간 Entry의 id. 현재 커서보다 작으면 무시된다. */
  entryId: number;
};

/** `PUT /api/feeds/:feedId/rank-view`의 요청 본문. 화면에 나타난 순위표를 본 것으로 기록한다(ADR-0022). */
export type RecordRankViewRequest = {
  /** `RankSnapshotView.snapshotId`. 이미 기록한 것보다 오래되면 무시된다. */
  snapshotId: number;
};

/** 관리자 화면에 보내는 수집 시도. raw나 Entry 본문은 포함하지 않는다(ADR-0017). */
export type AdminFetchAttempt = {
  /** 이 실패와 연결된 미확인 오류. */
  unreadErrorId?: number | null;
  id: number;
  feedId: string;
  status: 'running' | 'success' | 'failed';
  startedAt: string;
  finishedAt: string | null;
  insertedEntryCount: number | null;
  errorMessage: string | null;
};

/** 운영 값과 최근 수집 상태. 외부가 수집을 깨우는 Feed(`scheduledExternally`)는 주기 변경과 일시정지를 지원하지 않는다(ADR-0014, ADR-0017). */
export type AdminFeed = {
  id: string;
  title: string;
  kind: FeedKind;
  rss: boolean;
  /** 수집을 VPS가 아니라 외부(맥)가 깨우는 Feed. 주기 편집과 일시정지를 제공하지 않는다. */
  scheduledExternally: boolean;
  prefetchContent: boolean;
  /** 원티드와 원문 읽기 미지원 Feed는 false다. */
  prefetchContentSupported: boolean;
  /** 저장 현황과 삭제 전 확인에 쓰는 해당 Feed의 건수. */
  entryCount: number;
  storedCount: number;
  /** 현재 본문 추출 또는 압축 해제 실패로 다시 예약할 수 있는 원문 수. */
  extractionFailureCount: number;
  bookmarkCount: number;
  intervalMinutes: number;
  nextRunAt: string;
  paused: boolean;
  manualRequestedAt: string | null;
  consecutiveFailures: number;
  lastSuccessAt: string | null;
  latestAttempt: AdminFetchAttempt | null;
};

/** 삭제 직전에 사용자가 확인한 Feed와 삭제 범위. */
export type DeleteFeedRequest = Pick<AdminFeed, 'id' | 'entryCount' | 'bookmarkCount'>;

/** 수집기 응답과 현재 실행 상태. stale은 프로세스 종료를 확정하지 않는다. */
export type CollectorStatus = {
  status: 'unknown' | 'alive' | 'stale' | 'stopped';
  lastSeenAt: string | null;
  runningFeedId: string | null;
};

/** 자동 원문 수집 중 차단되거나 사이트 오류가 누적된 도메인(ADR-0023). */
export type AdminContentDomainCircuit = {
  domain: string;
  state: ContentDomainCircuitState;
  consecutiveFailures: number;
  /** 다음 요청 가능 시각. closed 상태에서도 Retry-After에 따라 기다릴 수 있다. */
  openedUntil: string | null;
  lastError: string | null;
  updatedAt: string;
};

/** 수집 시도 또는 원문 저장에서 발생한 오류 한 건. */
export type AdminCollectionError = {
  /** 원문 저장 오류일 때만 제공한다. */
  original?: { title: string; url: string; past: boolean; unavailableStatus: 404 | 410 | 451 | null };
  id: number;
  feedId: string;
  attemptId: number | null;
  entryId: number | null;
  domain: string | null;
  message: string;
  occurredAt: string;
  readAt: string | null;
};

/** 미확인 오류를 Feed와 오류 종류별로 집계하고 가장 최근 사례를 보낸다. */
export type AdminErrorSummary = AdminCollectionError & { count: number };
export type AdminErrorPage = { errors: AdminCollectionError[]; nextBefore: number | null };

/** 관리자 화면 진입·복귀·새로고침·변경 직후의 상태. */
export type AdminOverview = { unreadErrors: AdminErrorSummary[]; feeds: AdminFeed[]; collector: CollectorStatus; contentDomainCircuits: AdminContentDomainCircuit[] };

/** 한 Feed의 이력 페이지. nextBefore가 있으면 그 id 이전을 요청한다. */
export type AdminAttemptPage = { attempts: AdminFetchAttempt[]; nextBefore: number | null };

/** Feed의 운영 값을 변경한다. 원티드에는 사용할 수 없다. */
export type UpdateAdminFeedRequest = { intervalMinutes?: number; paused?: boolean; prefetchContent?: boolean };

/** DeepL 공식 사용량. account와 API key 값을 구분하며 한도 미설정은 null이다. */
export type DeepLUsageView = {
  characterCount: number;
  characterLimit: number | null;
  apiKeyCharacterCount: number | null;
  apiKeyCharacterLimit: number | null;
  periodStart: string | null;
  periodEnd: string | null;
  checkedAt: string;
};

/** 외부 워커가 적재하는 브리핑 스냅샷의 종류. */
export type BriefingKind = 'briefing.daily' | 'briefing.last30days';

/** `POST /api/ingest`가 지원하는 전체 payload 종류. */
export type IngestKind = BriefingKind | 'feed.entries' | 'entry.content';

/** 외부 워커의 출처 메타데이터. */
export type IngestSource = {
  workerId: string;
  generatedAt: string;
};

/** 브리핑 항목에 달리는 근거 링크. 기존 `entry`에 연결되면 `entryId`를 함께 적는다. */
export type BriefingLink = {
  title: string;
  url: string;
  entryId?: number | null;
};

/** 브리핑 안의 주제/트렌드 카드 한 건. */
export type BriefingItem = {
  title: string;
  summary: string;
  tags?: string[];
  links: BriefingLink[];
  extra?: Record<string, unknown>;
};

/** `briefing.daily` / `briefing.last30days` 적재 본문. */
export type BriefingPayload = {
  title: string;
  summary: string;
  windowStart: string | null;
  windowEnd: string | null;
  items: BriefingItem[];
  extra?: Record<string, unknown>;
};

/** `feed.entries`로 들어오는 개별 Entry 초안. 서버가 `EntryDraft`로 변환해 `planFetchResult`에 넘긴다. */
export type IngestEntryDraftInput = {
  url: string;
  title: string;
  externalId?: string;
  publishedAt?: string;
  author?: string;
  summary?: string;
  extra?: Record<string, unknown>;
  metrics?: Record<string, unknown>;
  raw: unknown;
};

/** `feed.entries` 적재 본문. */
export type FeedEntriesPayload = {
  feedId: string;
  entries: IngestEntryDraftInput[];
};

/** 이미 수집한 Entry의 원문이다. 저장할 때 Feed와 원문 URL도 대조한다. `overwrite`가 true일 때만 ready 본문을 교체한다. */
export type EntryContentPayload = Pick<ReaderView, 'markdown' | 'title' | 'siteName' | 'byline'> & {
  entryId: number;
  feedId: string;
  url: string;
  overwrite?: boolean;
};

/** `POST /api/ingest` 공통 Envelope. 바깥 스키마는 고정하고 안쪽 `payload`만 `kind`로 분기한다. */
export type IngestRequest =
  | {
      schemaVersion: 1;
      idempotencyKey: string;
      source: IngestSource;
      kind: 'entry.content';
      payload: EntryContentPayload;
    }
  | {
      schemaVersion: 1;
      idempotencyKey: string;
      source: IngestSource;
      kind: BriefingKind;
      payload: BriefingPayload;
    }
  | {
      schemaVersion: 1;
      idempotencyKey: string;
      source: IngestSource;
      kind: 'feed.entries';
      payload: FeedEntriesPayload;
    };

/** `POST /api/ingest` 응답. */
export type IngestResponse = {
  status: 'accepted' | 'duplicate';
  idempotencyKey: string;
  kind: IngestKind;
  briefingId?: number;
  insertedCount?: number;
};

/** 화면과 워커가 조회하는 불변 브리핑 스냅샷. */
export type BriefingView = {
  id: number;
  kind: BriefingKind;
  idempotencyKey: string;
  workerId: string;
  generatedAt: string;
  receivedAt: string;
  title: string;
  summary: string;
  windowStart: string | null;
  windowEnd: string | null;
  items: BriefingItem[];
  extra: Record<string, unknown> | null;
};

/** `GET /api/briefings` 응답. */
export type BriefingListView = {
  briefings: BriefingView[];
};

/** 원문 저장 성공, 최종 실패, 재시도 대기 상태를 구분한다(ADR-0023). */
export type EntryContentStatus = 'ready' | 'failed' | 'deferred';

/** 원문 미리 수집의 도메인별 서킷 상태(ADR-0023). */
export type ContentDomainCircuitState = 'closed' | 'open' | 'half_open';

/** ntfy의 접수와 실제 사용자 수신을 구분한다(ADR-0026). */
export type NotificationStatus = 'pending' | 'processing' | 'accepted' | 'failed' | 'expired' | 'cancelled';
/** 같은 예약을 교체하거나 취소할 때도 HTTP 시도별 작업 종류를 보존한다. */
export type NotificationAction = 'publish' | 'schedule' | 'cancel';
/** 관리자 화면에 노출하는 한 번의 전송 시도. 응답 본문과 헤더는 저장하지 않는다. */
export type NotificationAttemptView = {
  id: number; action: NotificationAction; startedAt: string; finishedAt: string | null;
  scheduledAt: string | null; statusCode: number | null; error: string | null;
};
/** 개별 Entry의 알림과 현재 전송 상태. */
export type NotificationView = {
  id: number; feedId: string; entryId: number; topic: string; action: NotificationAction; status: NotificationStatus;
  title: string; message: string; url: string; createdAt: string; scheduledAt: string | null; expiresAt: string;
  /** 이 시각부터 발송 요청을 받지 않는다. 예약 발송만 만료 시각보다 10초 앞선다(ADR-0026). */
  requestDeadline: string;
  nextAttemptAt: string | null; acceptedAt: string | null; acknowledgedAt: string | null;
  lastError: string | null; attemptCount: number;
};
/** 전체 상태별 건수와 id 역순 페이지. */
export type NotificationPage = {
  counts: Record<NotificationStatus, number>; items: NotificationView[]; nextBefore: number | null;
};
