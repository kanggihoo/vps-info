# Content Prefetch

Status: approved
Decisions: [decisions.md](decisions.md) · Glossary and ADRs: [GLOSSARY.md](../../../GLOSSARY.md) · [0004](../../adr/0004-resident-collector-with-db-schedule.md), [0011](../../adr/0011-read-original-on-demand-and-translate-on-request.md), [0013](../../adr/0013-wanted-job-detail-from-page-data.md), [0017](../../adr/0017-admin-panel-operational-boundary.md), [0019](../../adr/0019-store-reader-content-for-fetched-entries.md)

## Problem

지금은 사용자가 읽기 버튼을 누를 때마다 API 서버가 원문 페이지를 새로 가져와 Markdown으로 뽑는다. 응답이 느린 사이트는 몇 초를 기다려야 하고, 본문이 미리 쌓이지 않아 이후 활용에도 제약이 있다.

상주 수집기가 켜 둔 Feed의 최근 Entry 본문을 백그라운드에서 예의 있게 미리 수집해 두고, 읽기 버튼은 저장본을 바로 보여 주되 장애가 난 사이트에 요청이 몰리지 않도록 도메인별 서킷 브레이커와 관리자 화면 관찰·제어를 갖춘다.

## Usage

### 1. 상주 수집기의 본문 미리 수집과 서킷 브레이커

```ts
// collector 상주 모드: 목록 수집 루프와 별개로 본문 미리 수집 루프가 함께 실행된다.
// 최근 3일 미수집 글과 재시도 시각이 된 보류 글 중 최대 3건을 병렬 처리한다.
await runContentPrefetchTurn({ now });
// 두 단축 URL이 같은 사이트로 연결되면 그 사이트에는 한 건만 보낸다.
// 사이트가 429를 반환하면 해당 hostname을 즉시 차단하고 글을 deferred로 남긴다.
// 차단 만료 후 실제 글 한 건이 성공하면 서킷을 닫고 ready를 저장한다.
```

### 2. 읽기 버튼 캐시 우선 응답·수동 새로고침·실패 표시

```ts
// 1) 이미 ready 본문이 있는 일반 Entry: 원문 요청 없이 즉시 반환 + reader_fetched_at 최초 1회 기록
const cached = await apiClient.readOriginal(entryId); // GET /api/entries/:entryId/reader

// 2) 저장본을 보고 있을 때 사용자가 "원문 다시 불러오기" 클릭: 원문 재요청
const fresh = await apiClient.readOriginal(entryId, { refresh: true }); // GET /api/entries/:entryId/reader?refresh=1
// 실패(502)해도 기존 ready 본문은 보존된다.

// 3) 원티드 Entry: ready 본문이 있어도 매번 원문 재요청 + extra.deadline 갱신
const wanted = await apiClient.readOriginal(wantedEntryId);

// 4) 자동 수집 실패 Entry: EntryView.contentStatus === 'failed'
// EntryPanel 원문 읽기 영역에 "원문 가져오기 실패"가 표시되고, "원문 읽기" 버튼 클릭 시 원문을 직접 가져온다.
```

### 3. 관리자 화면의 Feed별 제어와 차단 도메인 관찰

```ts
// GET /api/admin/overview -> feeds[].prefetchContent, feeds[].prefetchContentSupported, contentDomainCircuits[]
const overview = await apiClient.getAdminOverview();

// 지원 Feed 토글 -> 204
await apiClient.updateAdminFeed('geeknews', { prefetchContent: false });

// 미지원 Feed(원티드·읽기 미지원) 토글 -> 409
await apiClient.updateAdminFeed('openrouter-models', { prefetchContent: true });
```

## Acceptance criteria

- [x] AC-1: 상주 `collector` 실행 시 본문 미리 수집 루프가 목록 수집(`runDueFeeds`)과 독립된 비동기 루프로 동작하며, `--once <feedId>` 실행에서는 시작하지 않고 `SIGTERM`/`SIGINT` 시 진행 중인 턴을 마친 뒤 종료한다 (D-1).
- [x] AC-2: 어떤 본문 수집 지연이나 실패가 발생해도 목록 수집(`runDueFeeds`, `fetch_attempt`, `feed.consecutive_failures`)의 실행·상태·재시도 일정에 영향을 주지 않는다 (D-1).
- [x] AC-3: `prefetch_content = true`이고 `paused = false`인 Feed에서 `first_seen_at >= now() - interval '3 days'`이며 본문 행이 없거나 `deferred`의 `next_retry_at`이 도래한 Entry만 자동 수집한다. `ready`와 `failed`는 자동 수집하지 않는다 (D-2, D-5).
- [x] AC-4: 초기 마이그레이션과 `insertMissingFeeds`는 `geeknews`, `openai-news`, `claude-changelog`, `claude-dev-blog`, `higgsfield-blogs` 5개 Feed의 `prefetch_content`를 `true`로, Product Hunt를 포함한 나머지 Feed는 `false`로 설정하며, 이미 DB에 존재하는 Feed의 운영 중 변경값은 `insertMissingFeeds`가 덮어쓰지 않는다 (D-2).
- [x] AC-5: `PATCH /api/admin/feeds/:feedId`는 지원 Feed의 `prefetchContent`를 변경해 `204`를 반환하고, 원티드(`scheduledExternally`)와 원문 읽기 미지원 Feed(`openrouter-models`, `jumpit-backend`, `saramin-backend`, `dacon-competitions`)에 대한 `prefetchContent` 변경 요청은 `409`로 거부한다 (D-2).
- [x] AC-6: 한 턴은 대상 Feed별 최신 수집 가능 후보 중 최대 3건을 병렬로 처리한다. 최초 URL, 모든 리다이렉트, Higgsfield의 추가 `.bin` 요청까지 실제 전송 직전에 소문자 hostname을 확인해 어떤 입력 순서에서도 같은 호스트에 동시 요청을 보내지 않고, 성공 후 최소 5초 동안 같은 호스트에 다음 자동 요청을 보내지 않는다 (D-3).
- [x] AC-7: collector의 본문 수집은 기존 `fetchOriginalPage`와 `readOriginal`을 통해 실행되어 내부망(SSRF) 차단, 15초 타임아웃, 5MB 용량 상한, 리다이렉트 5회 제한이 동일하게 적용된다 (D-3).
- [x] AC-8: `readOriginal`의 비-2xx 실패는 `ReaderFailure.httpStatus`를 유지한다. 연결 실패·timeout·403·429·5xx는 실제 실패한 요청 호스트의 사이트 문제로, 나머지 4xx·empty·not-html·too-large는 글 자체 문제로 분류한다 (D-4).
- [x] AC-9: 글 자체 문제로 실패한 Entry는 `entry_content`에 `status = 'failed'`와 실패 이유·메시지를 기록하고 해당 도메인의 서킷 연속 실패 횟수를 올리지 않는다 (D-4, D-5).
- [x] AC-10: 실제 요청 호스트가 429를 반환하거나 사이트 장애가 연속 3회 발생하면 즉시 DB 서킷을 `open`으로 바꾸고 `opened_until` 전까지 그 호스트로 자동 요청을 보내지 않는다. 연속 차단 대기는 15분 → 1시간 → 4시간 → 12시간 → 24시간 순이며 이후 24시간을 유지한다 (D-4).
- [x] AC-11: 차단 만료 후 같은 호스트는 `half_open`에서 실제 대상 한 건만 확인한다. 성공하면 `closed`로 복구해 실패 수와 차단 단계를 초기화하고, 사이트 장애면 다음 단계로 재차단하며, 글 문제면 그 글만 `failed`로 기록하고 `half_open`을 유지한다 (D-4, D-5).
- [x] AC-12: `entry_content`는 Interfaces의 상태·메타데이터·오류·시도 횟수·재시도 시각을 저장하며 `ready`는 Markdown이 필수다. 최초 마이그레이션은 기존 본문을 `ready`로 보존하고 추가 마이그레이션은 기존 `ready`·`failed` 행을 그대로 유지한다 (D-5).
- [x] AC-13: `GET /api/entries/:entryId/reader`는 원티드 URL을 제외하고 `entry_content.status = 'ready'`이며 `refresh=1` 쿼리가 없으면 원문을 요청하지 않고 저장된 `ReaderView`(`title`, `markdown`, `siteName`, `byline`)를 반환한다. `entry_content`가 없거나 `failed`·`deferred`이거나 `refresh=1`이거나 원티드 URL이면 `readOriginal`로 원문을 가져와 성공 시 `entry_content`를 `ready`로 갱신하고 재시도 예약을 지운다 (D-6).
- [x] AC-14: 어떤 경우에도 이미 `entry_content.status = 'ready'`인 행은 이후 수동 새로고침(`refresh=1`)이나 원티드 재요청이 실패(502)하더라도 삭제되거나 `failed`로 덮어쓰이지 않는다 (D-5, D-6).
- [x] AC-15: 백그라운드 미리 수집은 어떤 경우에도 `entry.reader_fetched_at`을 기록하지 않는다. 반대로 사용자가 `GET /api/entries/:entryId/reader`를 호출해 성공했을 때는 저장본 즉시 반환을 포함해 `entry.reader_fetched_at`이 비어 있으면 최초 1회 기록하고 이미 있으면 유지한다 (D-6).
- [x] AC-16: 목록(`GET /api/feeds/:feedId/entries`), 기간 조회(`GET /api/entries`), 북마크(`GET /api/bookmarks`), 단건 조회(`GET /api/entries/:entryId`), 순위표(`GET /api/feeds/:feedId/rank-snapshot`) 응답의 `EntryView`에는 `contentStatus`(`'ready' | 'failed' | 'deferred' | null`)만 포함되고 `entry_content.markdown`은 절대 포함되지 않는다 (D-6).
- [x] AC-17: 화면의 Entry 목록 카드는 기존 표시를 유지하고, `EntryPanel`의 원문 읽기 영역에만 `entry.contentStatus === 'failed'`일 때만 `"원문 가져오기 실패"`를 표시하며 `deferred`에서는 실패를 표시하지 않는다. 사용자가 `"원문 읽기"` 버튼을 눌러 원문을 직접 가져올 수 있다 (D-7).
- [x] AC-18: `EntryPanel`에서 원문 본문이 열린 상태(`loaded`)일 때 `"원문 다시 불러오기"` 버튼을 누르면 `GET /api/entries/:entryId/reader?refresh=1`을 호출해 본문을 갱신한다 (D-7).
- [x] AC-19: `GET /api/admin/overview`와 `AdminPanel`은 Feed별 `prefetchContent` 상태와 켜기/끄기 제어(미지원 Feed는 비활성) 및 DB에 기록된 차단·연속 실패 도메인 목록(도메인·상태·연속 실패 수·다음 확인 시각·최근 오류)을 읽기 전용으로 표시한다 (D-2, D-7).
- [x] AC-20: 기존 ADR-0019 결정 2·3과 ADR-0017 결정 6의 변경을 기록하는 새 ADR(`docs/adr/0023-*.md`)에 실제 호스트 제한·보류·복구 정책을 기록하고 `docs/adr/0019-store-reader-content-for-fetched-entries.md`와 `GLOSSARY.md`(`Entry`, `Reader Fetched At`)를 갱신한다 (D-8).
- [x] AC-21: 사이트 장애로 자동 수집에 실패하면 첫 실패 후 5분, 두 번째 실패 후 15분 뒤에 재시도를 예약한다. 실제 재시도는 호스트 대기도 끝나야 가능하다. 그동안 `deferred`로 횟수·오류·다음 시각을 보관하고, 세 번째 실패 또는 First Seen 3일 초과 시 `failed`로 종료한다. 최초 시도를 포함한 상한은 3회이고 즉시 재시도는 없다 (D-5).
- [x] AC-22: 사이트 장애 응답에 유효한 `Retry-After`(초 또는 HTTP 날짜)가 있으면 지정된 시각보다 일찍 재요청하지 않는다. 차단 중이면 기본 대기와 비교해 더 늦은 시각까지 차단하며 이 경우 24시간을 넘길 수 있다. 누락·과거·잘못된 값은 기본 정책을 따른다 (D-4).
- [x] AC-23: 호스트가 사용 중이거나 쿨다운·차단 중이라 전송을 보류하면 Entry 시도 횟수와 호스트 실패 수를 늘리지 않는다. 중간 호스트가 응답하고 다음 호스트가 실패해도 그 실패를 중간 호스트에 기록하지 않는다 (D-3, D-4, D-5).
- [x] AC-24: 수동 Reader 요청은 자동 수집의 대기·서킷과 독립적이며, 먼저 성공한 수동 저장본은 이후 자동 수집의 보류·실패·만료 처리로 변경되지 않는다 (D-5, D-6).

## Interfaces

### DB 스키마 변경 (`apps/backend/src/db/schema.ts` + Drizzle 마이그레이션)

```sql
-- 1. feed 테이블
ALTER TABLE feed
  ADD COLUMN prefetch_content boolean NOT NULL DEFAULT false;

-- 기존 DB의 초기 5개 Feed 활성화
UPDATE feed
SET prefetch_content = true
WHERE id IN ('geeknews', 'openai-news', 'claude-changelog', 'claude-dev-blog', 'higgsfield-blogs');

-- 2. entry_content 테이블 (기존 행은 status = 'ready'로 유지)
ALTER TABLE entry_content
  ALTER COLUMN markdown DROP NOT NULL,
  ADD COLUMN status text NOT NULL DEFAULT 'ready',
  ADD COLUMN title text,
  ADD COLUMN site_name text,
  ADD COLUMN byline text,
  ADD COLUMN error_reason text,
  ADD COLUMN error_message text,
  ADD CONSTRAINT entry_content_status_check CHECK (status IN ('ready', 'failed')),
  ADD CONSTRAINT entry_content_ready_markdown_check CHECK (status <> 'ready' OR markdown IS NOT NULL);

-- 기존 0014 마이그레이션 이후 별도 마이그레이션 (D-5)
ALTER TABLE entry_content
  DROP CONSTRAINT entry_content_status_check,
  ADD COLUMN attempt_count integer NOT NULL DEFAULT 0,
  ADD COLUMN next_retry_at timestamptz,
  ADD CONSTRAINT entry_content_status_check CHECK (status IN ('ready', 'failed', 'deferred'));
-- attempt_count는 자동 수집 시도 수다. deferred에만 next_retry_at을 둔다.

-- 3. 도메인별 서킷 브레이커 테이블 (테이블·컬럼 이름은 구현자 재량, 아래 상태·필드를 보장)
-- domain (PK, lowercase hostname)
-- state: 'closed' | 'open' | 'half_open'
-- consecutive_failures: integer NOT NULL DEFAULT 0
-- open_count: integer NOT NULL DEFAULT 0   -- 연속 차단 횟수(AC-10, AC-22)
-- next_allowed_at: timestamptz             -- 성공 후 쿨다운 또는 서버가 지정한 다음 요청 가능 시각
-- opened_until: timestamptz                -- open 해제(half_open 전환) 예정 시각
-- last_error: text
-- updated_at: timestamptz NOT NULL DEFAULT now()
```

### 공유 API 타입 (`packages/api-types/src/index.ts`)

```ts
export type EntryContentStatus = 'ready' | 'failed' | 'deferred';

export type EntryView = {
  // 기존 필드 유지
  contentStatus: EntryContentStatus | null;
};

export type ContentDomainCircuitState = 'closed' | 'open' | 'half_open';

export type AdminContentDomainCircuit = {
  domain: string;
  state: ContentDomainCircuitState;
  consecutiveFailures: number;
  openedUntil: string | null;
  lastError: string | null;
  updatedAt: string;
};

export type AdminFeed = {
  // 기존 필드 유지
  prefetchContent: boolean;
  /** 원티드나 원문 읽기 미지원 Feed이면 false. */
  prefetchContentSupported: boolean;
};

export type AdminOverview = {
  feeds: AdminFeed[];
  collector: CollectorStatus;
  /** state !== 'closed' 또는 consecutiveFailures > 0 인 도메인 목록(읽기 전용). */
  contentDomainCircuits: AdminContentDomainCircuit[];
};

export type UpdateAdminFeedRequest = {
  intervalMinutes?: number;
  paused?: boolean;
  prefetchContent?: boolean;
};
```

### HTTP 엔드포인트 변경

| Method & Path | Query / Body | Response |
|---|---|---|
| `GET /api/entries/:entryId/reader` | `?refresh=1` (`1`일 때만 강제 재요청, 그 외 생략과 동일) | `200 ReaderView` / `404 ApiErrorBody` / `502 ApiErrorBody` |
| `GET /api/admin/overview` | — | `200 AdminOverview` (`feeds[].prefetchContent`, `feeds[].prefetchContentSupported`, `contentDomainCircuits`) |
| `PATCH /api/admin/feeds/:feedId` | `{ intervalMinutes?, paused?, prefetchContent? }` | `204` / `400` / `404` / `409` (원티드 또는 `prefetchContent` 미지원 Feed) |

### 백엔드 오류 계약 (`apps/backend/src/server/original-page.ts`)

```ts
export class ReaderFailure extends Error {
  readonly reason: ReaderFailureReason;
  readonly httpStatus?: number;
  constructor(reason: ReaderFailureReason, message: string, httpStatus?: number);
}
```

## Constraints

- 단일 `collector` 프로세스 안에서 목록 수집과 본문 미리 수집을 독립 비동기 루프로 운영하며, 별도 워커 프로세스나 외부 메시지 큐(Redis·Kafka)를 도입하지 않는다 (D-1).
- 별도 작업 큐(outbox) 테이블을 두지 않고 `entry`·`entry_content`를 대기열로 쓰며, 도메인 서킷만 별도 DB 테이블에 보관한다 (D-1, D-4, D-5).
- 신규 마이그레이션의 모든 테이블·컬럼에는 [DB 스키마 ERD](../../guides/erd.md) 규칙에 따라 `COMMENT`를 추가한다 (D-2, D-4, D-5).
- `apps/web/` 화면 변경은 [화면 디자인](../../../apps/web/DESIGN.md)의 기존 토큰·컴포넌트 규칙을 따르며, 품질 기준은 [CONSTRAINTS.md](../../../CONSTRAINTS.md)를 따른다 (D-7).
- TypeScript·로깅 스타일은 현재 프로젝트 컨벤션([typescript.md](../../conventions/typescript.md), [logging.md](../../conventions/logging.md))을 따른다.

## Existing code

| Locator | Action | Obligation | Decision |
|---|---|---|---|
| `apps/backend/src/collector/collector-runner.ts#DUE_CHECK_INTERVAL_MILLISECONDS` | modify | 상주 모드에서 목록 수집과 별도로 본문 미리 수집 루프를 시작·종료하고 `--once`에서는 실행하지 않는다 | D-1 |
| `apps/backend/src/feed-definitions.ts#feedDefinitions` | modify | 초기 `prefetchContent` 기본값과 지원 불가 Feed 구분을 선언한다 | D-2 |
| `apps/backend/src/db/schema.ts#feed` | modify | `prefetch_content` 컬럼을 추가한다 | D-2 |
| `apps/backend/src/collector/feed-scheduler.ts#insertMissingFeeds` | modify | 신규 Feed 등록 시 `prefetchContent` 초기값을 채운다 | D-2 |
| `apps/backend/src/server/admin-routes.ts#registerAdminRoutes` | modify | `PATCH /api/admin/feeds/:feedId`에 `prefetchContent` 변경과 미지원 Feed 409 거부, `GET /api/admin/overview`에 차단 도메인 목록을 추가한다 | D-2, D-7 |
| `apps/web/src/admin/admin-feed-control.tsx#AdminFeedControl` | modify | Feed별 본문 자동 수집 켜기/끄기 제어를 추가한다 | D-2 |
| `apps/backend/src/server/original-page.ts#fetchOriginalPage` | modify | 자동 수집에만 전송 직전 호스트 검사와 응답별 장애 처리를 연결하고 기존 호출·내부망 차단·타임아웃·크기·리다이렉트 제한을 유지한다 | D-3, D-4 |
| `apps/backend/src/server/original-page.ts#fetchOriginalBytes` | modify | 추가 리소스도 같은 호스트 검사·장애 처리를 적용한다 | D-3, D-4 |
| `apps/backend/src/collector/content-circuit.ts#computeSiteFailureState` | modify | 실제 장애 호스트별 차단 단계와 서버가 요청한 대기 시간을 반영한다 | D-4 |
| `apps/backend/src/collector/content-prefetch.ts#runContentPrefetchTurn` | modify | 수집 대상과 보류·재시도·종료를 관리한다 | D-3, D-5 |
| `apps/backend/src/server/readable-content.ts#readOriginal` | modify | collector와 API 서버가 같은 원문 추출 경로를 쓰며 `upstream-status` 실패에 원문 HTTP 상태 코드를 실어 보낸다 | D-3, D-4 |
| `apps/backend/src/server/original-page.ts#ReaderFailure` | modify | HTTP 상태 코드(404 vs 403·429·5xx)를 구분할 수 있도록 노출한다 | D-4 |
| `apps/backend/src/db/schema.ts#entryContent` | modify | 상태·메타데이터·오류와 보류 필드를 추가하고 기존 본문 및 실패 기록을 보존한다 | D-5 |
| `apps/backend/src/server/entry-routes.ts#registerEntryRoutes` | modify | `/api/entries/:entryId/reader`에 저장본 우선 응답·`?refresh=1`·원티드 예외·캐시 히트 시 `reader_fetched_at` 기록을 구현한다 | D-6 |
| `apps/backend/src/server/entry-view.ts#entryViewColumns` | modify | `markdown` 없이 `entry_content.status`만 조인해 `EntryView`로 노출한다 | D-6 |
| `packages/api-types/src/index.ts#EntryView` | modify | 본문 상태 필드(`contentStatus`)를 추가한다 | D-6 |
| `apps/web/src/entry/entry-panel.tsx#ReaderBody` | modify | 실패 표시(`"원문 가져오기 실패"`)와 `"원문 다시 불러오기"` 동작을 추가한다 | D-7 |
| `apps/web/src/admin/admin-panel.tsx#AdminPanel` | modify | 차단·장애 도메인 읽기 전용 목록을 표시한다 | D-7 |
| `packages/api-types/src/index.ts#AdminOverview` | modify | `AdminFeed`의 `prefetchContent`·지원 여부와 차단 도메인 목록 타입을 추가한다 | D-7 |
| `docs/adr/0019-store-reader-content-for-fetched-entries.md#ADR-0019` | modify | 대체된 결정에 새 ADR 참조를 남긴다 | D-8 |
| `GLOSSARY.md#Entry` | modify | 자동 본문 미리 수집 및 저장본 응답 동작에 맞게 `Entry`·`Reader Fetched At` 설명을 갱신한다 | D-8 |

## Seams & test plan

- 서킷 브레이커 상태 전이·오류 분류·백오프 계산 단위 테스트 (example, property), AC-8, AC-10, AC-11, AC-22: catches 상태 코드 분류 오류(404 vs 403/429/5xx), 연속 실패 카운트·단계별 차단·429 즉시 차단·Retry-After 계산 오류, misses 실제 DB 트랜잭션·SQL 쿼리 오류. Prior art: `apps/backend/src/collector/next-run-time.test.ts`, `apps/backend/src/server/original-page.test.ts`.
- 본문 미리 수집 DB 통합 테스트 (example), AC-1, AC-2, AC-3, AC-4, AC-6, AC-7, AC-9, AC-10, AC-11, AC-12, AC-15, AC-21, AC-22, AC-23, AC-24: catches 3일 범위·`paused`·`prefetch_content` 필터 누락, 도메인 동시성·5초 간격 위반, 리다이렉트 합류·추가 리소스에서 실제 전송 호스트 제한 누락(undici 경계 응답 대체), 복구 확인·보류 횟수·만료·동시 수동 저장 오류, `reader_fetched_at` 오염, 목록 수집 간섭, 마이그레이션 기존 행 보존, misses 실제 외부 사이트 응답 특성·브라우저 UI. Prior art: `apps/backend/src/collector/feed-scheduler.db.test.ts`, `apps/backend/src/collector/fetch-attempt.db.test.ts`.
- Entry·Reader API DB 통합 테스트 (example), AC-13, AC-14, AC-15, AC-16, AC-24: catches 보류 중 직접 읽기 누락, 저장본 우선 응답 누락, `?refresh=1` 실패 시 기존 `ready` 덮어쓰기, 원티드 캐시 오작동, 캐시 히트 시 `reader_fetched_at` 미기록, 목록·북마크 API에 `markdown` 누출, misses 웹 컴포넌트 렌더링. Prior art: `apps/backend/src/server/entry-routes.db.test.ts`, `apps/backend/src/server/api.db.test.ts`.
- Admin API DB 통합 테스트 (example), AC-4, AC-5, AC-19: catches `prefetchContent` 토글 저장 누락, 미지원 Feed 409 미거부, `contentDomainCircuits` 조회·필터 오류, misses 관리자 화면 UI 상호작용. Prior art: `apps/backend/src/server/admin-routes.db.test.ts`.
- 웹 UI 컴포넌트 테스트 (example), AC-17, AC-18, AC-19: catches `deferred` 오표시, `"원문 가져오기 실패"` 문구 누락, `"원문 다시 불러오기"`의 `?refresh=1` 호출 누락, 목록 카드 불필요한 배지 노출, `AdminPanel` 토글 비활성·차단 도메인 표 렌더링 오류, misses 실제 브라우저 레이아웃·스타일. Prior art: `apps/web/src/entry/entry-panel.test.tsx`, `apps/web/src/admin/admin-panel.test.tsx`, `apps/web/src/admin/admin-feed-control.test.tsx`.
- 문서·ADR 및 로컬 화면 수동 확인 (manual), AC-20: catches ADR-0019·ADR-0017 상호 참조 누락 및 GLOSSARY 용어 불일치, misses 코드 실행 동작. Prior art: `docs/adr/0019-store-reader-content-for-fetched-entries.md`.

## Out of scope

- `first_seen_at`이 3일을 넘긴 과거 Entry(1,000건 이상)의 일괄 백필 (D-2).
- 최종 실패한 Entry의 자동 재시도와 별도 재시도 큐 (D-5).
- Feed 목록의 HTTP 재시도 정책 변경과 본문 서킷 공유 (D-1, D-3).
- Product Hunt의 Cloudflare 차단 우회, 읽기 버튼 비활성화, 또는 GraphQL 설명 추가 수집 (D-2).
- 관리자 화면의 수동 도메인 서킷 해제 버튼 (D-7).
- Entry 목록 카드의 본문 수집 실패 아이콘·배지 표시 (D-7).
- 별도 본문 수집 프로세스·Redis/Kafka 큐·outbox 테이블 및 요청 jitter 추가 (D-1, D-3).
