# Feed 작업 흐름

- 수집 가능성만 조사할 때는 1~2단계 결과와 권장 방식을 보고한다.
- 새 Feed나 수집 경로 변경은 [수집 경로 조사](#1-수집-경로-조사)부터 진행한다. 기존 경로의 구현만 고치면 [코드와 목록 갱신](#4-코드와-목록-갱신)부터 시작한다.
- 설정 변경·수집 중단·삭제는 [운영 방법](#운영-방법)에서 시작한다. 코드 변경이 필요한 경우에만 PR을 만든다.

## 운영 방법

| 원하는 결과 | 작업 | 확인할 결과 |
|---|---|---|
| 주기 또는 본문 저장 변경 | 관리 화면에서 해당 Feed의 주기 또는 원문 자동 저장을 변경한다. | 다시 조회한 설정과 다음 수집 시각이 의도와 맞는다. |
| 잠시 중단 | 관리 화면에서 일시정지한다. 재개하면 한 번 수집한다. | 자동 수집과 본문 미리 수집이 멈춘다. 수동 목록 수집은 가능하다. |
| 데이터는 보존하고 수집 종료 | [Feed 선언](../../apps/backend/src/feed-definitions.ts)을 빼고 [4단계](#4-코드와-목록-갱신)로 간다. | 수집 대상과 사이드바에서 빠진다. 같은 ID로 다시 선언하면 기존 Entry와 읽음 상태가 이어진다. |
| 데이터까지 완전 삭제 | 사용자가 대상과 데이터 삭제를 명시한 경우에만 관리 화면에서 Feed ID와 Entry·저장 본문·Bookmark 건수를 확인하고 삭제한다. | 해당 Feed의 데이터가 지워지고 `deleted_feed`에 ID가 남는다. 재시작·재배포·단발 실행으로도 재등록되지 않는다. |

**삭제 범위가 모호하면 보존 여부부터 확인한다.** 코드 제거와 완전 삭제를 함께 요청받으면 선언이 살아 있을 때 완전 삭제를 먼저 처리한다.
[관리 API](../../apps/backend/src/server/admin/admin-routes.ts)는 선언이 없는 ID를 거부한다. 목록 수집 중이거나 Entry·Bookmark 건수가 바뀌어 409가 오면 새로고침 후 범위를 다시 확인한다.
외부에서 수집을 깨우는 Feed의 설정 제한과 삭제 범위는 [ADR-0017](../adr/0017-admin-panel-operational-boundary.md)을 따른다.

## 1. 수집 경로 조사

[등록된 Feed](../feeds.md)와 대상 URL을 비교해 기존 목록과 겹치는 범위를 파악한다.
`ego-browser`로 목록과 대표 글을 열어 RSS·Atom 링크, 공개 API, 화면이 요청하는 JSON, HTML 내장 데이터와 공식 Markdown을 확인한다.
후보별로 최신 글이 실제로 들어 있는지, 날짜·고유 ID·요약과 과거 글 범위를 얻을 수 있는지 대조한다.
예를 들어 OpenAI Developers의 RSS에는 개발자 블로그 글이 없어 [한국어 목록](../../apps/backend/src/collector/handlers/openai-developer-blog-handler.ts)과 [공식 Markdown](../../packages/reader/src/openai-developer-blog.ts)을 조합했다.

## 2. 로컬과 VPS 비교

로컬에서 목록과 대표 글을 요청하고, `ssh vps`로 접속해 배포된 collector 컨테이너에서도 같은 URL을 확인한다. 운영 DB에 기록하지 않는다.
목록은 [공통 HTTP 클라이언트](../../apps/backend/src/collector/http-client.ts), 본문은 [Reader](../../packages/reader/src/readable-content.ts)로 확인한다.
브라우저의 자동 언어 전환에 의존하지 않도록 한국어 경로와 영어 원문을 비교한다.
환경별 최종 URL, 응답 상태, 실제 언어와 본문 누락 여부를 기록한다. 200 응답도 차단 안내나 빈 화면일 수 있다.
403·429·지역 제한과 확인하지 못한 환경은 따로 표시한다.

## 3. 수집 정책 결정

수집 주기, 시작일과 시간대, 첫 수집 예상 건수를 정한다. 목록 자동 수집과 본문 미리 수집은 각각 켤지 결정한다.
한국어를 우선하고 번역이 없을 때 영어로 읽을 조건을 정한다. 초기 적재량이나 본문 요청량이 크게 달라지는 미결 사항만 사용자에게 묻는다.

## 4. 코드와 목록 갱신

추가·수정은 [Feed와 Handler 구현](adding-a-feed.md)에서 해당하는 항목만 적용한다.
선언을 제거할 때는 ID와 Group을 검색해 본문 설정, 화면 표시 규칙, 전용 Handler와 테스트의 참조를 점검한다. 다른 Feed가 공유하는 동작은 유지한다.
선언 변경은 [등록된 Feed](../feeds.md)의 표와 설명에 반영한다. 제거한 Feed는 [수집 종료 기록](../feeds.md#수집을-종료한-feed)에 날짜와 사유를 남긴다.

## 5. 변경 검증

[로컬 환경](../../README.md#로컬-실행)에서 변경한 경로를 검증한다. 공용 Handler를 수정하면 다른 Feed에 미치는 영향도 테스트한다. [품질 기준](../../CONSTRAINTS.md)에 따라 `npm run check:full`을 실행한다.
선언 제거만 했다면 재시작 후 목록과 수집 대상에서 빠졌는지, 기존 Entry·Bookmark가 남았는지 확인하고 [PR 생성](#6-pr-생성)으로 간다.

- **목록** — 같은 목록으로 두 번 수집해 모두 성공하고 신규 건수가 예상치에서 0건으로 바뀌는지 확인한다. 시작일 경계와 Dedup Key를 대조한다. Ranked Feed는 수집마다 Rank Snapshot이 남아야 한다.
- **본문** — 미리 수집을 켰다면 화면에서 글을 열기 전에 `ready` 상태와 [저장된 Markdown](../../apps/backend/src/server/entry/entry-routes.ts)을 `GET /api/entries/:id/stored-body`로 확인한다. 직접 읽어도 본문이 저장되기 때문이다.
- **로컬 보완** — `apps/content-worker/bin/vps-info feeds list --json`에서 [CLI](content-worker.md)의 지원 여부가 정책과 맞는지 확인한다.
- **화면** — 의도한 Feed View와 구역에서 Entry를 열어 제목·링크·본문 또는 읽기 비활성 상태를 확인한다.

상주 collector가 있으면 관리 화면에서 수집을 요청한다. 별도 로컬 DB에서 목록만 검증할 때는 아래 예시의 ID를 바꿔 실행한다.
[`--once`](../../apps/backend/src/collector/collector-runner.ts)는 모든 선언에서 미등록 Feed를 먼저 등록하고 지정한 Feed의 목록만 수집한다. 완전 삭제한 ID는 건너뛴다. 본문 미리 수집은 상주 모드에서 실행된다.

```sh
docker compose -f compose.yml -f compose.local.yml run --rm collector node src/collector/main.ts --once openai-developer-blog
```

## 6. PR 생성

[PR 템플릿](../../.github/pull_request_template.md)에 변경 범위, 선택한 수집 방식과 근거, 실제 확인 결과와 미검증 항목을 적는다.
제거 작업은 데이터 보존 여부를 명시한다. PR을 열고 URL을 공유하면 완료다.
