# Feed와 Handler 구현

[Feed 작업 흐름](feed-workflow.md)에서 수집 경로와 정책을 정한 뒤 사용한다.
[등록된 Handler](../../apps/backend/src/collector/handlers/index.ts)가 필요한 필드를 제공하면 재사용한다. 목록 수집과 본문 읽기는 따로 판단한다.

## 1. Feed 선언과 초기값

[feed-definitions.ts](../../apps/backend/src/feed-definitions.ts)의 비슷한 선언을 기준으로 영구 `id`, `title`, `handler`, `params`, `intervalMinutes`를 정한다.
RSS·Atom에 대상 글이 있으면 [rssHandler](../../apps/backend/src/collector/handlers/rss-handler.ts)를 쓴다. 다른 링크가 섞여 있으면 `urlPrefix`로 거른다.

| 조건 | 적용할 규칙 |
|---|---|
| 새 글이나 확정된 기간별 목록 | 기본값인 Standard Feed를 쓴다. |
| 수집마다 순위가 바뀌는 목록 | `kind: 'ranked'`와 `rankLimit`을 지정한다. 원본 순서가 Rank다. |
| 기간·언어별 변형을 한 줄로 표시 | [Feed Group](../adr/0010-feed-group-for-display-only.md)의 축과 각 Feed의 `group.variant`를 맞춘다. 같은 Group은 종류와 Feed View를 통일한다. |
| 게시일 하한 | `publishedSince`는 해당 날짜의 UTC 자정부터 포함한다. 게시일 없는 항목은 통과하므로 시작일을 보장해야 하면 Handler에서 날짜를 검증한다. 하한을 올려도 기존 Entry는 남는다. |
| 공모전 등록일 하한 | `contestSince`는 한국 자정 기준이다. 등록 시각이 없으면 `extra.startDate`를 비교하고, 둘 다 없으면 제외한다. |
| 빈 목록이 정상인 정보원 | `allowEmpty: true`를 둔다. [수집 코어](../../apps/backend/src/shared/fetch-result-plan.ts)는 날짜 필터 전에 0건을 판정하므로 하한만으로 0건이 되는 경우에는 필요 없다. |

[collector](../../apps/backend/src/collector/feed-scheduler.ts)가 새 Feed를 등록하면 [DB 기본값](../../apps/backend/src/db/schema.ts)에 따라 목록 자동 수집이 켜진다(`paused=false`). 본문 미리 수집은 [별도 설정](#4-본문-처리와-자동-저장)이다.
기존 Feed는 DB의 주기·순위 수·본문 설정을 유지하고 Ranked 전환 시 비어 있는 순위 수만 채운다.
모든 환경에 새 기본값을 적용하려면 선언도 고치고 이전 기본값인 행만 바꾸는 데이터 마이그레이션을 추가한다.

## 2. EntryDraft와 화면 표시

- [EntryDraft](../../apps/backend/src/shared/entry-draft.ts)에 브라우저용 `url`, `title`, 내부 보존용 `raw`를 담는다. 고유 ID가 있으면 `externalId`로 쓰고, 없으면 코어가 정규화한 URL로 [Dedup Key](../../apps/backend/src/shared/dedup-key.ts)를 만든다. 기존 ID 체계를 바꾸면 같은 글이 다시 등록될 수 있다.
- 고정 필드는 `extra`, 수집마다 바뀌는 수치는 `metrics`에 넣는다. 필드명은 [EntryMeta](../../apps/web/src/entry/entry-meta.tsx)와 맞춘다. 모집 글은 [공통 변환](../../apps/backend/src/collector/handlers/job-posting.ts)을 참고하고 접수 마감일과 대회 기간을 구분한다.
- [표시 규칙](../../apps/web/src/feed/feed-presentation.ts)은 Feed 또는 Group ID로 지정한다. 기본은 글 카드다. [Feed View](../../apps/web/src/feed/feed-view.ts)는 Ranked면 순위, Standard의 `job` 카드는 모집, 그 외는 읽을거리다. [읽을거리 구역](../../apps/web/src/feed/reading-folders.tsx)의 기본값은 소식이다.

## 3. 새 Handler가 필요할 때

[Handler 규칙](../conventions/typescript.md#handler)에 따라 [`defineHandler<Params>`](../../apps/backend/src/collector/handlers/define-handler.ts)로 구현하고 등록한다.
주입받은 `httpClient`로 목록을 읽어 정보원 순서대로 EntryDraft를 반환한다. 항목마다 요청한다면 동시 요청 수를 제한하고 Ranked는 `rankLimit`을 반영한다.
재시도와 저장은 [공통 정책](../adr/0006-handler-contract-and-registration.md)에 맡긴다.

Handler 옆에 실제 응답을 축약한 테스트를 둔다. 가짜 HTTP 클라이언트로 요청 조건, 필드 변환, 누락·빈 응답을 검증한다.
예시는 [한국어 HTML 목록 테스트](../../apps/backend/src/collector/handlers/openai-developer-blog-handler.test.ts)를 본다.

## 4. 본문 처리와 자동 저장

[공통 Reader](../../packages/reader/src/readable-content.ts)의 결과를 원문과 비교한다. 소제목·코드·이미지가 빠지면 공식 Markdown이나 내장 데이터를 검토한다.
사이트별 처리는 Reader에서 대상 호스트와 글 경로에 한정한다. 추가 요청과 언어 전환에도 [호스트별 대기·차단 정책](../adr/0023-prefetch-entry-content.md)을 적용한다.

- 처음부터 자동 저장하려면 [Feed 선언 파일](../../apps/backend/src/feed-definitions.ts)에서 `supportsContentPrefetch`가 참인지 확인하고 `initialContentPrefetchFeeds`에 ID를 넣는다. 지원 여부와 기본 활성화는 별개다.
- 원문 읽기를 제공할 수 없으면 화면의 `readerUnavailable`과 서버의 `supportsContentPrefetch`를 함께 맞춘다. 외부에서 깨우는 원티드는 [별도 정책](../adr/0014-wanted-via-korean-ip-proxy-on-demand.md)을 따른다.
- [로컬 CLI](../../apps/content-worker/src/cli.ts)는 현재 체크아웃의 지원 대상과 공통 Reader를 사용한다. 일반적인 Feed 추가·제거에는 `vps-content-sync` 수정이 필요 없다.

구현을 마치면 [변경 검증](feed-workflow.md#5-변경-검증)으로 돌아간다.
