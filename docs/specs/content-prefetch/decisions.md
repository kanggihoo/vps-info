# Content Prefetch decisions

Glossary: [GLOSSARY.md](../../../GLOSSARY.md) · ADRs: [0004](../../adr/0004-resident-collector-with-db-schedule.md), [0011](../../adr/0011-read-original-on-demand-and-translate-on-request.md), [0013](../../adr/0013-wanted-job-detail-from-page-data.md), [0017](../../adr/0017-admin-panel-operational-boundary.md), [0019](../../adr/0019-store-reader-content-for-fetched-entries.md)

## D-1 독립 본문 수집 루프와 목록 수집 격리
- Status: settled
- Decision: 상주 `collector` 안에 목록 수집(`runDueFeeds`)과 독립된 비동기 본문 미리 수집 루프를 둔다. 별도 큐 테이블 없이 DB(`entry`·`entry_content`)를 대기열로 쓰고, `--once` 실행에서는 켜지 않으며 `SIGTERM`/`SIGINT` 시 안전 종료한다. 본문 수집의 지연·실패는 목록 수집(`fetch_attempt`, `feed.consecutive_failures`)을 막거나 오염시키지 않는다.
- Rejected: 별도 워커 프로세스·외부 큐 테이블 → 단일 collector·DB 구조에 인프라와 상태 동기화 부담만 늘어난다 · `runDueFeeds` 트랜잭션 내 동기 처리 → 본문 장애가 목록 수집 실패와 백오프로 번진다
- Reuse: `apps/backend/src/collector/collector-runner.ts#DUE_CHECK_INTERVAL_MILLISECONDS` (modify) — 상주 모드에서 목록 수집과 별도로 본문 미리 수집 루프를 시작·종료하고 `--once`에서는 실행하지 않는다

## D-2 대상 Feed·기간 범위와 관리자 제어
- Status: settled
- Decision: `feed.prefetch_content`가 켜져 있고 `paused`가 아닌 Feed의 `first_seen_at` 최근 3일 이내 미수집 Entry만 자동 수집한다(과거 백필 금지). 초기 5개(`geeknews`, `openai-news`, `claude-changelog`, `claude-dev-blog`, `higgsfield-blogs`)는 `true`로 시작하고 `AdminPanel`에서 켜고 끈다. 원티드와 읽기 미지원 Feed(`openrouter-models`, `jumpit-backend`, `saramin-backend`, `dacon-competitions`)는 토글 비활성·API `409` 거부, Product Hunt는 `false`로 둔다.
- Rejected: DB 과거 글 전체 백필 → 배포 직후 수백 건 연속 요청으로 403·429 차단 위험이 크다 · 코드 선언만으로 고정 → 운영 중 문제 Feed를 즉시 끄려면 재배포가 필요하다 · Product Hunt Cloudflare 우회 → 봇 차단 우회 금지 원칙에 어긋난다
- Reuse: `apps/backend/src/feed-definitions.ts#feedDefinitions` (modify) — 초기 `prefetchContent` 기본값과 지원 불가 Feed 구분을 선언한다 · `apps/backend/src/db/schema.ts#feed` (modify) — `prefetch_content` 컬럼을 추가한다 · `apps/backend/src/collector/feed-scheduler.ts#insertMissingFeeds` (modify) — 신규 Feed 등록 시 `prefetchContent` 초기값을 채운다 · `apps/backend/src/server/admin-routes.ts#registerAdminRoutes` (modify) — `PATCH /api/admin/feeds/:feedId`에 `prefetchContent` 변경과 미지원 Feed 409 거부를 추가한다 · `apps/web/src/admin/admin-feed-control.tsx#AdminFeedControl` (modify) — Feed별 본문 자동 수집 켜기/끄기 제어를 추가한다

## D-3 실제 요청 호스트별 속도 제한과 동시 실행
- Status: settled
- Decision: 한 턴에 Entry 최대 3건을 병렬로 수집한다. 최초 URL, 리다이렉트 각 단계, 추가 본문 리소스 모두 실제 요청 직전에 소문자 hostname으로 동시성·쿨다운·서킷을 검사한다. 같은 호스트는 한 번에 한 건만 처리하고 성공 후 5초간 쉰다. 목록 수집과 수동 읽기는 이 제한을 공유하지 않는다.
- Rejected: 최초 Entry URL만 기준으로 제한 → 서로 다른 단축 주소가 같은 사이트로 연결되면 동시 요청과 차단 우회가 발생한다 · 최종 URL만 사후 검사 → 이미 요청을 보냈고 중간 호스트의 장애를 구분할 수 없다 · 별도 HTTP 클라이언트 → 기존 내부망 차단과 리다이렉트 제한이 달라질 수 있다
- Reuse: `apps/backend/src/server/original-page.ts#fetchOriginalPage` (modify) — 기존 전송 경로에 자동 수집용 호스트 검사를 연결한다 · `apps/backend/src/server/original-page.ts#fetchOriginalBytes` (modify) — 추가 리소스도 같은 검사를 거친다 · `apps/backend/src/server/readable-content.ts#readOriginal` (modify) — 페이지와 바이너리 추출 경로를 공유한다

## D-4 실제 장애 호스트의 서킷과 서버가 지정한 대기 시간
- Status: settled
- Decision: 연결 실패·타임아웃·403·5xx는 연속 3회, 429는 즉시 해당 호스트를 차단한다. 차단은 15분부터 단계적으로 하루까지 늘리고 서버가 더 긴 대기를 요청하면 존중한다. 차단 만료 후 실제 대상 한 건으로 복구를 확인한다. 개별 글 문제는 서킷 실패 수를 바꾸지 않는다.
- Rejected: 429도 세 번까지 요청 → 이미 요청 제한을 통지한 사이트에 부하를 더 준다 · 최초 1시간부터 두 배씩 대기 → 짧은 장애 후에도 수집 재개가 늦다 · 최초 호스트에 실패 기록 → 정상인 링크 제공처가 차단된다 · 메모리에만 보관 → 재시작과 관리 화면 조회에 취약하다
- Reuse: `apps/backend/src/server/original-page.ts#ReaderFailure` (modify) — HTTP 상태 코드를 유지한다 · `apps/backend/src/collector/content-circuit.ts#computeSiteFailureState` (modify) — 실제 호스트의 차단과 복구 시각을 계산한다

## D-5 일시적 장애의 제한적 재시도와 저장본 보호
- Status: settled
- Decision: 글 자체 문제는 즉시 종료한다. 사이트 장애는 같은 Entry를 최초 시도 포함 최대 3회, First Seen 이후 3일 이내에만 시도한다. 대기 상태와 횟수·다음 시각을 `entry_content`에 두고 실제 요청을 제한 때문에 보류한 경우에는 실패 횟수를 소진하지 않는다. 수동 읽기가 먼저 성공해도 자동 처리로 저장본을 잃지 않는다.
- Rejected: 사이트 장애도 처음부터 영구 실패로 기록 → 일시적 장애 때 만난 글은 사이트가 복구돼도 수집하지 못한다 · 복구 확인 실패 시 무기한 행 미기록 → 한 글에 대한 시도 상한을 보장하지 못한다 · 별도 재시도 큐 → 기존 본문 상태와 중복된다
- Reuse: `apps/backend/src/db/schema.ts#entryContent` (modify) — 기존 저장본과 실패 기록을 유지하며 보류 상태를 추가한다 · `apps/backend/src/collector/content-prefetch.ts#runContentPrefetchTurn` (modify) — 대상 선정과 보류·종료를 처리한다

## D-6 원문 읽기 API 캐시 우선 응답과 읽음 신호 보존
- Status: settled
- Decision: `GET /api/entries/:entryId/reader`는 원티드 URL을 제외하고 `entry_content`가 `ready`이며 `?refresh=1`이 없으면 저장본을 즉시 반환하고, 없거나 `failed`·`deferred`이거나 `?refresh=1`이면 원문을 새로 가져와 성공 시 `ready`로 갱신한다. 백그라운드 미리 수집은 `entry.reader_fetched_at`을 절대 기록하지 않으며, 사용자가 읽기 버튼을 눌러 성공했을 때(저장본 즉시 응답 포함)만 최초 1회 기록한다. `entry_content.markdown`은 목록·북마크·단건 Entry API에 절대 섞지 않고 상태값만 노출한다.
- Rejected: 매번 원문 재요청 유지(기존 ADR-0019 결정 3) → 미리 수집해 둔 본문을 활용하지 못한다 · 미리 수집 시 `reader_fetched_at` 기록 → 사용자가 실제로 본문을 읽었는지 판별하는 읽음 신호가 오염된다
- Reuse: `apps/backend/src/server/entry-routes.ts#registerEntryRoutes` (modify) — `/api/entries/:entryId/reader`에 저장본 우선 응답·`?refresh=1`·원티드 예외·캐시 히트 시 `reader_fetched_at` 기록을 구현한다 · `apps/backend/src/server/entry-view.ts#entryViewColumns` (modify) — `markdown` 없이 `entry_content.status`만 조인해 `EntryView`로 노출한다 · `packages/api-types/src/index.ts#EntryView` (modify) — 본문 상태 필드를 추가한다

## D-7 화면 실패 표시·수동 새로고침 및 관리자 차단 도메인 표시
- Status: settled
- Decision: Entry 목록 카드는 유지하고, `EntryPanel`의 원문 읽기 영역에서 자동 수집 최종 실패 시에만 `"원문 가져오기 실패"`를 표시하며 사용자가 `"원문 읽기"` 버튼으로 직접 재시도할 수 있게 한다. 저장본을 보고 있을 때는 `"원문 다시 불러오기"`(`?refresh=1`) 동작을 제공한다. `AdminPanel`에는 DB의 차단·연속 실패 도메인 목록(도메인·상태·연속 실패 수·다음 확인 시각·최근 오류)을 읽기 전용으로 표시한다.
- Rejected: 목록 카드마다 실패 배지 표시 → 목록 화면이 시끄러워진다 · 관리자 화면에 수동 서킷 해제 버튼 추가 → 이번 범위에서 불필요한 운영 조작을 늘린다
- Reuse: `apps/web/src/entry/entry-panel.tsx#ReaderBody` (modify) — 실패 표시(`"원문 가져오기 실패"`)와 `"원문 다시 불러오기"` 동작을 추가한다 · `apps/web/src/admin/admin-panel.tsx#AdminPanel` (modify) — 차단·장애 도메인 읽기 전용 목록을 표시한다 · `packages/api-types/src/index.ts#AdminOverview` (modify) — `AdminFeed`의 `prefetchContent`·지원 여부와 차단 도메인 목록 타입을 추가한다

## D-8 도메인 용어(GLOSSARY.md)와 ADR 갱신
- Status: settled
- Decision: 자동 본문 수집과 저장본 우선 응답이 기존 ADR-0019 결정 2·3을 대체하므로 새 ADR을 작성해 결정과 트레이드오프를 기록하고, `GLOSSARY.md`의 `Entry`·`Reader Fetched At` 설명을 현재 동작에 맞게 갱신한다.
- Reuse: `docs/adr/0019-store-reader-content-for-fetched-entries.md#ADR-0019` (modify) — 대체된 결정에 새 ADR 참조를 남긴다 · `GLOSSARY.md#Entry` (modify) — 자동 본문 미리 수집 및 저장본 응답 동작에 맞게 용어 설명을 갱신한다
