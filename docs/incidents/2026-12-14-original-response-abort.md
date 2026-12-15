# 2026-12-14 원문 리다이렉트 처리 중 collector 반복 종료와 Reader 502

[이슈 #46](https://github.com/kanggihoo/vps-info/issues/46) · [본문 미리 수집 도입 PR #45](https://github.com/kanggihoo/vps-info/pull/45) · [ADR-0023](../adr/0023-prefetch-entry-content.md) · [관측 공백](https://github.com/kanggihoo/vps-infra/issues/14)

collector가 원문 한 건의 리다이렉트 응답을 버릴 때 Node 프로세스가 종료됐다.
재시작하면 같은 글을 다시 고를 수 있어 약 43시간 동안 종료가 반복됐다.
이 시간에도 일부 목록 수집은 완료됐지만, 다른 Feed까지 예정 시각을 넘겼다.
Reader를 처리하는 app도 같은 함수에서 네 번 종료됐다.

## 왜 12월 14일 배포부터 반복됐나

9월 30일 [Reader 구현](https://github.com/kanggihoo/vps-info/commit/f1fbe738d2d4e094e31a27c47bf0884b58f4f34c)부터
리다이렉트 응답을 처리할 때 본문을 읽지 않고 `destroy()`를 호출했다.
처음에는 사용자가 원문을 읽어야 이 경로를 실행했다. PR #45 이후에는 상주 collector도
기동 직후부터 최근 3일간의 Entry를 골라 같은 함수를 호출했다.

1. collector는 본문 저장 기록이 없거나 재시도 시각이 된 Entry 중 Feed별 최신 후보를 고른다.
2. 원문 서버가 `Location`이 있는 3xx를 반환하면 [당시 original-page.ts 148행](https://github.com/kanggihoo/vps-info/blob/e24efe6708ab0d4f7e4393111efe8a6511060494/apps/backend/src/server/original-page.ts#L146-L151)에서 응답 스트림을 중단한다.
3. undici 7.30.0의 `BodyReadable._destroy`는 `end` 전에 스트림을 중단하면 `UND_ERR_ABORTED`를 만든다.
   이 오류는 뒤이어 스트림의 `error` 이벤트로 전달된다. 리스너가 없으면 Node가 종료된다.
   호출부의 `try/catch`와 `Promise.allSettled`는 이 이벤트를 처리하지 못한다.
4. 해당 Entry의 실패 횟수와 다음 시도 시각, 호스트의 차단 상태를 기록하기 전에 프로세스가 끝난다.
   Docker가 다시 시작해도 이전 후보가 여전히 선택 조건을 만족한다.
5. [목록 수집과 본문 미리 수집](../../apps/backend/src/collector/collector-runner.ts)은 서로 다른 루프에서 같은 프로세스로 실행된다.
   다른 Feed의 목록 수집도 도중에 끊긴다. 이미 커밋된 결과는 남는다.

조치 직전 운영 DB에서 본문 미리 수집 조건에 맞는 Feed는 GeekNews 하나였고 첫 후보는 Entry `630151`이었다.
요청별 원문 URL 로그가 없어 매번 같은 글이었다고 단정할 수 없다.
GeekNews의 브라우저 확인 화면과 반복 요청의 인과관계도 확인되지 않았다.
최초 종료는 확인 화면이 관측되기 전부터 발생했다.

## 운영 증거와 복구

아래 시각은 모두 한국 시각(KST)이다.

| 시각 | 확인한 사실 |
| --- | --- |
| 12월 14일 10:59:29 | PR #45를 포함한 배포에서 collector가 시작됐다. |
| 12월 14일 11:02:52 | 첫 종료 스택에 `BodyReadable._destroy`와 `original-page.ts:148`이 남았다. |
| 12월 15일 15:19 | GeekNews 목록의 다음 수집 예정 시각이 지났으나 갱신되지 않았다. |
| 12월 16일 05:08:40 | `GET /api/entries/619029/reader` 요청 약 25ms 뒤 app이 같은 줄에서 종료됐다. nginx는 응답 헤더를 받기 전에 연결이 끊겼다고 기록하고 502를 반환했다. |
| 12월 16일 05:38 | 이때까지 집계한 collector 종료 2,509건과 app 종료 4건 모두 같은 리다이렉트 처리 줄을 가리켰다. |
| 12월 16일 05:50:21 | collector 재시작 횟수가 2,520회에 도달했다. 운영 DB에서 `geeknews`의 `prefetch_content`만 껐다. 목록 수집은 켜 두었다. |
| 12월 16일 05:50:26 | GeekNews RSS 수집이 성공해 새 Entry 20건을 저장하고 다음 수집을 06:50으로 예약했다. |
| 12월 16일 05:50:57 | 밀려 있던 현행 Feed 36개의 목록 수집이 모두 성공했다. DB에서 기한을 넘긴 38개 중 `techcrunch`와 `producthunt`는 코드에서 이미 빠진 Feed였다. |

재기동할 때마다 heartbeat가 갱신됐다. 진행 중이던 Fetch Attempt는 다음 기동 때 실패로 정리됐지만
정상적인 실패 처리 경로를 거치지 않아 Feed의 연속 실패 수는 늘지 않았다.
장애를 확인할 때는 컨테이너 재시작 횟수의 증가와 현행 Feed의 `next_run_at`, 마지막 성공 시각을 함께 본다.
배포로 컨테이너가 교체되면 새 컨테이너의 재시작 횟수를 기준으로 비교한다.

## 수정과 재현

[원문 요청 코드](../../apps/backend/src/server/original-page.ts)는 응답 폐기를 결정한 뒤에만
해당 스트림에 일회성 `error` 리스너를 붙이고 즉시 중단한다.
리다이렉트, 그 외 non-2xx, Content-Length 초과, 읽는 중 누적 크기 초과에 적용한다.
오류 페이지 전체를 기다리지 않아 HTTP 상태와 `Retry-After`를 유지하고, 정상 본문을 읽던 중 연결이 끊기면 호출자에게 실패를 전달한다.

기존 테스트의 가짜 `destroy`는 이벤트를 발생시키지 않았다.
[회귀 테스트](../../apps/backend/src/server/original-page.test.ts)는 로컬 HTTP 서버와 실제 undici를 사용한다.
저장소 루트에서 `npm test -w @trendboda/backend -- original-page.test.ts`로 실행한다.
수정 전에는 302와 403·429·503에서 반환값 검사를 통과해도 Vitest가 처리되지 않은 오류로 종료됐다.
수정 후에는 이 응답들과 5MB 제한 두 경로, 정상 응답 중 연결이 끊긴 경우까지 통과한다.
용량 초과만으로 프로세스가 종료되는 현상은 로컬에서 재현되지 않았다.

GeekNews의 미리 수집 설정은 운영 DB에 유지된다. 저장본이 없는 글의 확인 화면 처리와 RSS 대체 범위는 이슈 #46에서 별도로 다룬다.
