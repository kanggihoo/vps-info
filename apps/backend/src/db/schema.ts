/**
 * DB 테이블 정의. 서버와 수집기가 함께 쓴다.
 * 이 파일을 바꾼 뒤에는 `npm run db:generate`로 마이그레이션 SQL을 만든다.
 */
import { sql } from 'drizzle-orm';
import type { NotificationAction, NotificationStatus, ContentDomainCircuitState, EntryContentStatus, BriefingItem, BriefingKind, FeedNavigationItem } from '@trendboda/api-types';
import { bigint, boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique } from 'drizzle-orm/pg-core';

/** 관리자가 지운 Feed의 자동 재등록을 막는 ID만 보존한다(ADR-0017). */
export const deletedFeed = pgTable('deleted_feed', {
  id: text('id').primaryKey(),
});

/** 개인용 공통 Feed Navigation Order. Group 정의는 코드에 있고 배치만 저장한다(ADR-0016). */
export const feedNavigationOrder = pgTable('feed_navigation_order', {
  id: integer('id').primaryKey().default(1),
  standardOrder: jsonb('stream_order').$type<FeedNavigationItem[]>().notNull(),
  rankedOrder: jsonb('ranked_order').$type<FeedNavigationItem[]>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check('feed_navigation_order_singleton', sql`${table.id} = 1`),
  check('feed_navigation_order_arrays', sql`jsonb_typeof(${table.standardOrder}) = 'array' and jsonb_typeof(${table.rankedOrder}) = 'array'`),
]);

/**
 * Feed의 실행 상태와 운영 값.
 *
 * Feed의 정의(Handler, 파라미터, 제목)는 코드(`src/feed-definitions.ts`)에 있고, 여기에는 두지 않는다.
 * 수집 주기처럼 운영하면서 바꾸는 값만 DB가 소유한다(ADR-0004, ADR-0009).
 */
export const feed = pgTable('feed', {
  /** 코드의 Feed 정의와 같은 식별자. 한 번 정하면 바꾸지 않는다. */
  id: text('id').primaryKey(),
  /** 수집 주기(분). 처음 한 번만 코드 값으로 채우고, 이후에는 DB에서 바꾼다. */
  intervalMinutes: integer('interval_minutes').notNull(),
  /** 다음 수집 예정 시각. 수집기는 이 값이 지난 Feed를 실행한다. */
  nextRunAt: timestamp('next_run_at', { withTimezone: true }).notNull().defaultNow(),
  /** 연속으로 실패한 Fetch Attempt 수. 성공하면 0이 된다(ADR-0005). */
  consecutiveFailures: integer('consecutive_failures').notNull().default(0),
  /** Read Cursor. 마지막으로 지나간 Entry의 id이며, 이보다 큰 id가 안 읽음이다. Standard Feed만 쓴다. */
  readCursorEntryId: bigint('read_cursor_entry_id', { mode: 'number' }),
  /** Ranked Feed가 한 번에 가져올 순위 수. Standard Feed는 비어 있다. 처음 한 번만 코드 값으로 채운다(ADR-0009). */
  rankLimit: integer('rank_limit'),
  /** 목록 수집과 독립적으로 미수집 Entry의 원문을 미리 수집한다(ADR-0023). */
  prefetchContent: boolean('prefetch_content').notNull().default(false),
  /** 자동 수집·재시도를 쉬는 상태. 수동 요청은 허용한다(ADR-0017). */
  paused: boolean('paused').notNull().default(false),
  /** 아직 시작하지 않은 수동 수집 요청 시각. 수집 시작과 함께 소비한다. */
  manualRequestedAt: timestamp('manual_requested_at', { withTimezone: true }),
  /** 수집 중 변경한 스케줄을 완료 처리가 덮어쓰지 않게 하는 버전. */
  scheduleRevision: integer('schedule_revision').notNull().default(0),
});

/** 수집기 하나의 마지막 응답. 실행 중 Feed는 running Fetch Attempt에서 조회한다. */
export const collectorHeartbeat = pgTable('collector_heartbeat', {
  /** 항상 main. ADR-0004의 수집기 하나를 나타낸다. */
  id: text('id').primaryKey(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull(),
  /** 정상 종료 때 기록해 heartbeat가 오래되기 전에도 중단 상태를 알린다. */
  stoppedAt: timestamp('stopped_at', { withTimezone: true }),
  /** 다른 프로세스의 발송 요청도 기존 heartbeat 응답으로 감지한다. */
  notificationRevision: bigint('notification_revision', { mode: 'number' }).notNull().default(0),
});

/**
 * Feed에서 발견한 항목 하나.
 *
 * `id`는 저장 순서대로 커지고, 화면의 정렬 순서이자 Read Cursor의 기준이다.
 * 수집기가 하나뿐이고 Fetch Attempt 안에서 게시 시각순으로 저장하므로, id 순서가
 * "First Seen → 게시 시각" 순서와 같다.
 */
export const entry = pgTable(
  'entry',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    feedId: text('feed_id').notNull().references(() => feed.id),
    /** 같은 Feed 안에서 같은 항목인지 판정하는 값(ADR-0002). */
    dedupKey: text('dedup_key').notNull(),
    url: text('url').notNull(),
    title: text('title').notNull(),
    /** 정보원이 준 게시 시각. 표시용이다. */
    publishedAt: timestamp('published_at', { withTimezone: true }),
    author: text('author'),
    summary: text('summary'),
    /** Feed마다 다른 필드 중 화면에 쓰는 것(HN 점수 등). */
    extra: jsonb('extra').$type<Record<string, unknown>>(),
    /** 정보원 원본. 내부 전용이며 API로 내보내지 않는다(ADR-0003). */
    raw: jsonb('raw').notNull(),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
    /** Opened At. 앱에서 Entry를 펼치거나 원문 링크를 처음 연 시각(CONTEXT.md). */
    openedAt: timestamp('opened_at', { withTimezone: true }),
    /** Reader Fetched At. 읽기 버튼으로 본문을 처음 가져온 시각. 비어 있으면 읽지 않았거나 기록하기 전이다(ADR-0019). */
    readerFetchedAt: timestamp('reader_fetched_at', { withTimezone: true }),
    /** Bookmark한 시각. 비어 있으면 Bookmark가 아니다. */
    bookmarkedAt: timestamp('bookmarked_at', { withTimezone: true }),
  },
  (table) => [
    unique('entry_feed_id_dedup_key_unique').on(table.feedId, table.dedupKey),
    index('entry_feed_id_id_index').on(table.feedId, table.id),
    index('entry_first_seen_at_id_index').on(table.firstSeenAt, table.id),
  ],
);

/**
 * Entry 제목·요약의 한국어 번역(ADR-0011). Entry와 1:1이고, 번역한 Entry에만 행이 있다.
 * DeepL로 만든 파생 데이터라 정보원에서 가져온 `entry`와 나눠 둔다. 목표 언어가 한국어 하나라 언어 컬럼은 없다.
 */
export const entryTranslation = pgTable('entry_translation', {
  entryId: bigint('entry_id', { mode: 'number' })
    .primaryKey()
    .references(() => entry.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  /** 원문 요약이 없으면 비어 있다. */
  summary: text('summary'),
  translatedAt: timestamp('translated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** 미리 수집하거나 읽기 버튼으로 가져온 본문과 자동 수집 실패 기록(ADR-0023). */
export const entryContent = pgTable('entry_content', {
  entryId: bigint('entry_id', { mode: 'number' })
    .primaryKey()
    .references(() => entry.id, { onDelete: 'cascade' }),
  status: text('status').$type<EntryContentStatus>().notNull().default('ready'),
  attemptCount: integer('attempt_count').notNull().default(0),
  nextRetryAt: timestamp('next_retry_at', { withTimezone: true }),
  markdown: text('markdown'),
  title: text('title'),
  siteName: text('site_name'),
  byline: text('byline'),
  errorReason: text('error_reason'),
  errorMessage: text('error_message'),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check('entry_content_status_check', sql`${table.status} in ('ready', 'failed', 'deferred')`),
  check('entry_content_retry_check', sql`(${table.status} = 'deferred') = (${table.nextRetryAt} is not null)`),
  check('entry_content_attempt_check', sql`${table.attemptCount} between 0 and 3`),
  check('entry_content_ready_markdown_check', sql`${table.status} <> 'ready' or ${table.markdown} is not null`),
]);

/** Fetch Attempt의 상태. */
export type FetchAttemptStatus = 'running' | 'success' | 'failed';

/** 한 Feed를 한 번 수집하려 한 시도. 재시도도 각각 한 행이다. */
export const fetchAttempt = pgTable(
  'fetch_attempt',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    feedId: text('feed_id').notNull().references(() => feed.id),
    status: text('status').$type<FetchAttemptStatus>().notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    /** 이 시도로 새로 저장된 Entry 수. */
    insertedEntryCount: integer('inserted_entry_count'),
    errorMessage: text('error_message'),
  },
  (table) => [
    index('fetch_attempt_feed_id_started_at_index').on(table.feedId, table.startedAt),
    check('fetch_attempt_status_check', sql`${table.status} in ('running', 'success', 'failed')`),
  ],
);

/**
 * Rank Snapshot: Ranked Feed를 한 번 수집해 성공했을 때 본 순위표(ADR-0009).
 * 성공한 Fetch Attempt 하나에 Rank마다 한 행이다. 순위가 직전과 같아도 쌓는다.
 */
export const rankSnapshot = pgTable(
  'rank_snapshot',
  {
    fetchAttemptId: bigint('fetch_attempt_id', { mode: 'number' })
      .notNull()
      .references(() => fetchAttempt.id),
    /** 1부터 시작하는 순위. 정보원이 준 목록 순서다. */
    rank: integer('rank').notNull(),
    entryId: bigint('entry_id', { mode: 'number' })
      .notNull()
      .references(() => entry.id),
    /** 그 시점의 수치(점수, 댓글 수 등). Feed마다 필드가 다르다. */
    metrics: jsonb('metrics').$type<Record<string, unknown>>(),
  },
  (table) => [
    primaryKey({ columns: [table.fetchAttemptId, table.rank] }),
    unique('rank_snapshot_fetch_attempt_id_entry_id_unique').on(table.fetchAttemptId, table.entryId),
  ],
);

/**
 * Ranked Feed마다 한 행인 읽기 상태(ADR-0022). 순위표를 사용자가 마지막으로 본 Snapshot과, 변동을 비교할 기준 Snapshot(Rank Baseline)을 둔다.
 * Snapshot은 그것을 만든 Fetch Attempt의 id로 가리킨다. 가리키던 Snapshot이 지워지면 행도 지워져 처음 보는 순위표처럼 직전 Snapshot과 비교한다.
 */
export const rankView = pgTable(
  'rank_view',
  {
    feedId: text('feed_id').primaryKey().references(() => feed.id, { onDelete: 'cascade' }),
    /** 마지막으로 본 Snapshot. 커지기만 한다. */
    viewedAttemptId: bigint('viewed_attempt_id', { mode: 'number' }).notNull().references(() => fetchAttempt.id, { onDelete: 'cascade' }),
    /** 그 Snapshot을 마지막으로 본 시각. */
    viewedAt: timestamp('viewed_at', { withTimezone: true }).notNull(),
    /** 그보다 먼저 봤던 Snapshot. 하나만 봤으면 비어 있다. */
    baselineAttemptId: bigint('baseline_attempt_id', { mode: 'number' }).references(() => fetchAttempt.id, { onDelete: 'cascade' }),
    /** 기준 Snapshot을 마지막으로 본 시각. */
    baselineViewedAt: timestamp('baseline_viewed_at', { withTimezone: true }),
  },
  (table) => [
    check('rank_view_baseline_check', sql`(${table.baselineAttemptId} is null) = (${table.baselineViewedAt} is null)`),
    check('rank_view_baseline_older_check', sql`${table.baselineAttemptId} < ${table.viewedAttemptId}`),
  ],
);

/**
 * 외부 워커가 적재한 불변 브리핑 스냅샷(`briefing.daily`, `briefing.last30days`).
 * `idempotency_key`로 재전송 중복을 막고, 실패 시 덮어쓰지 않고 직전 스냅샷을 유지한다.
 */
export const briefing = pgTable(
  'briefing',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    kind: text('kind').$type<BriefingKind>().notNull(),
    /** 워커가 부여한 멱등키. 같은 키로 재전송되면 새 행을 만들지 않는다. */
    idempotencyKey: text('idempotency_key').notNull(),
    schemaVersion: integer('schema_version').notNull().default(1),
    workerId: text('worker_id').notNull(),
    generatedAt: timestamp('generated_at', { withTimezone: true }).notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    title: text('title').notNull(),
    summary: text('summary').notNull(),
    windowStart: timestamp('window_start', { withTimezone: true }),
    windowEnd: timestamp('window_end', { withTimezone: true }),
    items: jsonb('items').$type<BriefingItem[]>().notNull(),
    extra: jsonb('extra').$type<Record<string, unknown>>(),
  },
  (table) => [
    unique('briefing_idempotency_key_unique').on(table.idempotencyKey),
    index('briefing_kind_generated_at_index').on(table.kind, table.generatedAt),
    check('briefing_kind_check', sql`${table.kind} in ('briefing.daily', 'briefing.last30days')`),
    check('briefing_items_array_check', sql`jsonb_typeof(${table.items}) = 'array'`),
  ],
);

/** 단일 수집기가 갱신하고 관리 화면이 조회하는 도메인별 원문 요청 제한(ADR-0023). */
export const contentDomainCircuit = pgTable('content_domain_circuit', {
  domain: text('domain').primaryKey(),
  state: text('state').$type<ContentDomainCircuitState>().notNull().default('closed'),
  consecutiveFailures: integer('consecutive_failures').notNull().default(0),
  openCount: integer('open_count').notNull().default(0),
  nextAllowedAt: timestamp('next_allowed_at', { withTimezone: true }),
  openedUntil: timestamp('opened_until', { withTimezone: true }),
  lastError: text('last_error'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check('content_domain_circuit_state_check', sql`${table.state} in ('closed', 'open', 'half_open')`),
]);

/** 수집에 실패할 때마다 남기는 알림. 재시도 결과나 읽음 여부와 무관하게 원래 오류를 보존한다(ADR-0017). */
export const collectionError = pgTable('collection_error', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  feedId: text('feed_id').notNull().references(() => feed.id, { onDelete: 'cascade' }),
  attemptId: bigint('attempt_id', { mode: 'number' }).unique().references(() => fetchAttempt.id, { onDelete: 'cascade' }),
  entryId: bigint('entry_id', { mode: 'number' }).references(() => entry.id, { onDelete: 'cascade' }),
  domain: text('domain'),
  message: text('message').notNull(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  readAt: timestamp('read_at', { withTimezone: true }),
}, (table) => [
  check('collection_error_origin', sql`num_nonnulls(${table.attemptId}, ${table.entryId}) = 1`),
  index('collection_error_feed_id_index').on(table.feedId, table.id),
  index('collection_error_unread_index').on(table.feedId, table.id).where(sql`${table.readAt} is null`),
]);

/** Entry와 같은 트랜잭션에 기록한 알림. revision이 바뀌면 이전 발송 결과는 이력을 제외하고 무시한다(ADR-0026). */
export const notificationOutbox = pgTable('notification_outbox', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  entryId: bigint('entry_id', { mode: 'number' }).notNull().references(() => entry.id, { onDelete: 'cascade' }),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  topic: text('topic').notNull(),
  sequenceId: text('sequence_id').notNull(),
  action: text('action').$type<NotificationAction>().notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  url: text('url').notNull(),
  priority: integer('priority').notNull(),
  status: text('status').$type<NotificationStatus>().notNull().default('pending'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
  lastError: text('last_error'),
  attemptCount: integer('attempt_count').notNull().default(0),
  revision: integer('revision').notNull().default(0),
}, (table) => [
  check('notification_status', sql`${table.status} in ('pending','processing','accepted','failed','expired','cancelled')`),
  check('notification_action', sql`${table.action} in ('publish','schedule','cancel')`),
  check('notification_schedule', sql`(${table.action} = 'publish') = (${table.scheduledAt} is null)`),
  index('notification_due_index').on(table.nextAttemptAt, table.id).where(sql`${table.status} in ('pending','processing')`),
  index('notification_entry_index').on(table.entryId),
]);

/** HTTP 시도 직전에 한 행을 열고 응답 또는 중단을 기록한다. 수동 재발송 뒤에도 보존한다. */
export const notificationAttempt = pgTable('notification_attempt', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  outboxId: bigint('outbox_id', { mode: 'number' }).notNull().references(() => notificationOutbox.id, { onDelete: 'cascade' }),
  action: text('action').$type<NotificationAction>().notNull(),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  statusCode: integer('status_code'),
  error: text('error'),
}, (table) => [index('notification_attempt_outbox_index').on(table.outboxId, table.id)]);
