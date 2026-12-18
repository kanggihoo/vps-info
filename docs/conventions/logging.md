# Logging Conventions

`app`, `collector`, `llm`, `migrate`는 Pino로 같은 형식의 운영 로그를 남긴다.
앱이 로그 레벨과 필드를 정하고 민감한 정보를 제거한다. Grafana Alloy는 컨테이너 출력을 읽어 Loki로 보낸다.

## 공통 형식

이벤트 하나를 JSON 한 줄로 stdout에 쓴다. 경고와 오류는 stderr에도 쓸 수 있다.
Fastify는 내장 Pino를 쓰고, 다른 프로세스도 [공통 로거 설정](../../apps/backend/src/shared/logger.ts)과 같은 규칙을 적용한다.

| 필드 | 규칙 |
|---|---|
| `level` | `trace`, `debug`, `info`, `warn`, `error`, `fatal` 중 하나를 문자열로 쓴다. |
| `time` | 이벤트가 발생한 시각을 Unix epoch 밀리초로 기록한다. |
| `msg` | 어떤 일이 일어났는지 짧게 쓴다. 같은 이벤트에는 같은 문구를 쓴다. |

검색하거나 집계할 값은 별도 필드에 둔다. 예를 들어 Feed 수집 실패는 다음처럼 기록한다.

```json
{"level":"error","time":1797391120373,"msg":"Feed 수집 실패","feedId":"geeknews","durationMs":1520,"err":{"type":"Error","message":"HTTP 503"}}
```

- 작업에 따라 `feedId`, `entryId`, `reqId` 등을 붙인다. 소요 시간은 `durationMs`에 숫자로 기록한다.
- Alloy가 `compose_project`, `compose_service`, `container` 라벨을 붙이므로 앱에서 서비스명과 컨테이너명을 중복 기록하지 않는다.

## 로그 레벨과 오류

- `trace`와 `debug`는 개발과 진단에 쓴다. 운영에서는 `info` 이상을 기본으로 한다.
- `info`는 프로세스 시작·종료나 작업 완료에 쓴다. 정상적인 healthcheck나 처리할 일이 없는 주기적 확인은 생략한다.
- `warn`은 대체 경로로 처리를 이어간 경우, `error`는 요청이나 작업이 실패한 경우에 쓴다. healthcheck 실패도 남긴다.
- `fatal`은 프로세스가 더 이상 실행을 계속할 수 없을 때 쓴다.
- 예외는 Pino의 `err` 필드에 전달한다. 오류 유형과 메시지, 필요한 경우 stack을 한 JSON 레코드에 담는다. 같은 예외를 여러 계층에서 반복 기록하지 않는다.

## 민감한 정보

API 키, 토큰, 비밀번호, 쿠키, `Authorization` 헤더, LLM 대화 내용, 외부 응답 본문 전체는 기록하지 않는다.
URL의 쿼리 문자열과 예외 메시지·stack에도 비밀값이 들어갈 수 있으므로 기록 전에 확인하고 제거한다.

## Trace 연동

OpenTelemetry를 도입할 때는 vps-infra ADR 0017을 따른다(아직 앱의 OpenTelemetry 계측은 미도입 상태다).

- 외부 요청은 nginx가 전달한 `traceparent`를 이어받는다. 앱이 다른 서비스로 요청을 보낼 때도 같은 trace를 이어간다.
- 활성 span이 있으면 로거가 해당 span의 `trace_id`와 `span_id`를 자동으로 붙인다. 활성 span이 없으면 두 필드를 생략한다.
- 주기 수집처럼 nginx를 거치지 않는 작업은 단계별 시간이 필요할 때 자체 root span을 시작한다.
