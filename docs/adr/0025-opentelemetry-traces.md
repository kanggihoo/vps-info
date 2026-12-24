# ADR-0025: API 요청과 수집 작업을 OpenTelemetry로 추적한다

- 상태: 수용
- 결정일: 2026-12-22
- 관련: ADR-0004, ADR-0006, ADR-0015, ADR-0023, [vps-infra ADR 0017](https://github.com/kanggihoo/vps-infra/blob/main/docs/adr/0017-nginx-starts-traces.md)

## 배경

nginx는 외부 요청에 W3C `traceparent`를 붙이고 Alloy를 통해 Tempo로 span을 보낸다.
기존에는 `apps/backend/src/server/build-server.ts`가 이 헤더를 읽지 않아
요청이 느릴 때 PostgreSQL 연결 대기, 쿼리 실행, 원문 사이트의 응답 시간을 구별하기 어려웠다.
`collector`는 별도 프로세스에서 실행하며, HTTP 요청 없이 시작하는 작업도 있다.

## 결정

1. `app`은 Fastify에 등록된 API 경로마다 server span을 만들고 nginx의 trace와 샘플링 결정을 따른다.
   부모가 없는 직접 호출은 새 trace를 시작한다. 정상적인 상태 확인, probe, 정적 파일은 추적 대상에서 제외한다.
2. Fetch Attempt는 `feed.fetch`, Entry별 본문 미리 수집은 `entry.prefetch`로 기록한다.
   `collector`에서 시작하면 각각 root span이 되고 ingest 요청에서 실행하는 Fetch Attempt는 그 요청 아래에 붙는다.
   대기열 조회와 heartbeat에는 별도로 trace를 만들지 않는다.
3. PostgreSQL은 활성 span이 있을 때만 계측한다. `pg`를 불러오기 전에 계측을 등록한다.
   연결을 기다린 시간, 새 연결을 만든 시간, 쿼리 실행 시간을 구분한다.
   연결 풀 대기열에서 원래 요청의 context를 유지하려면 `pg-pool.connect` 계측도 켜야 한다.
4. Handler 공용 HTTP 클라이언트, 원문 요청, DeepL, 내부 `llm` 호출은 client span으로 측정한다.
   외부에는 trace 헤더를 보내지 않는다. `llm`에만 전파하고 기존 컨테이너 격리를 유지한다.
5. `app`과 `collector`는 `vps_proxy`에서 Alloy의 OTLP HTTP 수신 주소로 span을 모아 보낸다.
   두 프로세스만 `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`를 받는다.
   기본값은 운영에서 `http://alloy:4318/v1/traces`, 로컬에서 빈 문자열이다.
   비워 두면 SDK를 시작하지 않는다. 전송은 요청 처리와 분리하고 정상 종료할 때 남은 span을 보낸다.

## 이유

서비스 이름을 Compose의 `app`, `collector`와 맞추면 Grafana가 Tempo의 `service.name`을
Loki의 `compose_service`로 바로 조회할 수 있다. 프로젝트는 `service.namespace=vps-info`로 구분한다.
HTTP 요청마다 앱이 URL 전체를 수집하면 쿼리 문자열에 담긴 값도 남는다. 경로 템플릿과 외부 호스트만 기록한다.
pg 계측이 기본으로 담는 SQL, 예외 메시지, 연결 정보는 전송 대기열에 넣기 전에 제외한다.

## 결과

- Grafana의 Container logs에서 `trace_id`가 있는 로그를 펼치고 **View trace**를 누르면
  같은 요청의 단계별 시간을 확인할 수 있다. 수집 작업은 Tempo에서 `{ resource.service.name = "collector" && name = "feed.fetch" }`로 찾을 수 있다.
- HTTP client span은 응답 헤더를 받는 시점까지 측정한다. 이어지는 본문 읽기와 파싱은 상위 작업 시간에 포함된다.
  `llm`은 아직 자체 span을 보내지 않으므로 모델 호출 시간은 내부 HTTP 요청 시간에 포함된다.
- `collector`가 공용 `vps_proxy`에도 연결된다. 새 호스트 포트는 열지 않는다.
  Alloy가 응답하지 않거나 프로세스가 갑자기 종료되면 일부 span이 유실될 수 있다. 재시작 감지는 Docker 경보가 담당한다.

## 로컬 확인

로컬 Compose는 Alloy 없이도 실행할 수 있다. Trace가 필요하면 `app`과 `collector`에서 접근할 수 있는
OTLP HTTP 주소를 지정한다. 아래 예시는 Alloy가 두 컨테이너와 같은 Docker 네트워크에서
`alloy`라는 이름으로 연결된 경우다. 기본 로컬 네트워크 이름은 `signal_archive_local_proxy`다.

```sh
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://alloy:4318/v1/traces \
  docker compose -f compose.yml -f compose.local.yml up -d --build app collector
```

`GET /api/feeds`를 호출하고 app 로그에서 `trace_id`를 찾는다. Tempo에서 같은 ID를 조회하면
`GET /api/feeds` 아래에 `PostgreSQL pool wait`와 `PostgreSQL SELECT`가 보인다.
직접 호출하면 API가 root가 되고 nginx를 거치면 그 위에 nginx span이 추가된다.
