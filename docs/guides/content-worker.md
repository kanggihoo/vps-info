# Mac·Mini PC에서 vps-info CLI 사용

서버의 Feed와 Entry를 조회하고, 누락 본문을 채우거나 브리핑을 발행한다. 조회는 서버 주소만 있으면 된다. 저장과 재전송에는 쓰기 토큰과 `--apply`가 필요하다.

본문 보완은 서버에 등록된 Entry 중 아직 원문이 없는 글만 대상으로 한다. 사용자가 실행할 때만 동작한다. 조회는 `GET /api/entries?contentStatus=missing`, 저장은 `POST /api/ingest`의 `entry.content`를 사용한다. 구 서버가 미수집 조회를 지원하지 않으면 원문 요청 전에 멈춘다.

## 설치

Node.js 22.18 이상과 npm이 필요하다. 변경이 병합된 뒤 기본 `main` 체크아웃에서 실행한다.

```bash
npm ci
npm run cli:install
vps-info --help
```

`~/.local/bin`이 PATH에 있어야 한다. 설치 스크립트는 해당 경로의 `vps-info`를 현재 체크아웃의 실행 파일로 연결한다. 이후 코드를 갱신하고 의존성이 달라지면 `npm ci`를 다시 실행한다. 개발 브랜치에서는 `apps/content-worker/bin/vps-info`를 직접 실행하거나 `VPS_INFO_BIN_DIR`에 별도 개발 디렉터리를 지정한다.

설정 파일은 `~/.config/vps-info/ingest.env`다. 접근 가능한 VPS의 기본 주소를 `INGEST_URL`로, 쓰기용 기존 토큰을 `INGEST_TOKEN`으로 설정한다. 인증 정보를 명령행에 붙이지 않는다. 파일 권한은 0600으로 둔다. 테스트에는 `VPS_INFO_ENV_FILE`과 `VPS_INFO_STATE_DIR`로 운영 환경과 분리된 설정과 디렉터리를 지정한다. 환경변수가 파일 값보다 우선한다.

## 조회와 분석

```bash
vps-info feeds list --remote --json
vps-info entries list --feed geeknews --limit 20 --json
vps-info entries list --feed geeknews --from 2026-12-24 --to 2026-12-25 --json
vps-info entries list --feed geeknews --date-by first-seen --since 24h --json
vps-info entries list --feed geeknews,hn-best --since 7d --json
vps-info entries get 123 --json
vps-info entries body 123 --json
vps-info entries original 123 --json
vps-info feeds rank hn-best --json
vps-info bookmarks list --json
vps-info briefing list --kind briefing.daily --limit 20 --json
```

`--remote`는 배포된 서버에서 Feed 목록을 받는다. 기간을 생략한 단일 Feed는 최신 20건이 기본이다. 여러 Feed나 전체 조회는 최근 24시간이 기본이다.

`entries list`는 게시일 기준으로 조회한다(`--date-by published`). 게시일이 없으면 First Seen을 쓴다. 게시일이 늦은 글부터 보여 주고 같은 시각이면 큰 id가 먼저다. 12월 24일에 게시되고 25일에 수집된 글은 24일 조회에 포함된다. 최초 수집일로 조회하려면 `--date-by first-seen`을 쓴다. 본문 보완과 브리핑 생성은 계속 First Seen 기준이다.

기간은 시작을 포함하고 끝을 제외하며 최대 31일이다. `entries list`에서 날짜만 쓰면 한국 자정이다. 위의 24일부터 25일까지의 명령은 24일 하루를 조회한다. 시간대가 있는 ISO 시각은 해당 오프셋을 따른다. 기간 조회는 모든 페이지를 읽고 `--limit`을 적용한다. `truncated`가 true라면 일부만 반환한 것이다.

게시일 조회는 `GET /api/published-entries`를 쓴다. 해당 경로가 없는 구 서버에서는 명시한 Feed의 전체 기록을 읽어 로컬에서 게시일을 비교하므로 더 오래 걸릴 수 있다. Feed를 지정하지 않은 전체 게시일 조회는 서버 업데이트 후 사용할 수 있다.

`body`는 저장본만 조회하며 없으면 `markdown: null`을 반환한다. `original`은 명시적으로 로컬에서 원문을 추출할 때 쓴다. 둘 다 서버의 Reader API를 호출하지 않는다. 조회는 Read Cursor, Opened At, Reader Fetched At, Rank Baseline을 바꾸지 않는다.

## 브리핑

```bash
work=$(mktemp -d)
vps-info briefing fetch --json > "$work/window.json" &&
  jq '.draft' "$work/window.json" > "$work/draft.json"
# draft.json의 payload에 제목, 요약과 카드를 작성한 뒤 검증한다.
vps-info briefing push "$work/draft.json" --dry-run --json
# 발행 요청이 있을 때만 실행한다.
vps-info briefing push "$work/draft.json" --apply --json
vps-info briefing pending --json
vps-info briefing flush --apply --json
```

일일 조회는 직전 일일 브리핑의 `windowEnd`부터 시작한다. 첫 실행은 최근 24시간이고, 밀린 기간은 앞에서부터 최대 31일씩 처리한다. 최근 일일 종류 100건에서 별도 범위를 제외한 가장 늦은 종료 시각을 쓴다. 100건 모두 별도 범위라면 임의로 건너뛰지 않고 중단한다. `--feed`, `--since`, `--from`, `--to` 중 하나라도 지정하면 별도 범위다. 별도 범위는 `extra.scope`가 `custom`이며 발행해도 다음 일일 조회에 영향을 주지 않는다.

페이지 조회에 실패하면 발행하지 않는다. 정상 조회한 0건은 빈 초안을 그대로 발행할 수 있다. 글이 있으면 `draft.payload.title`, `summary`와 `items`를 채운다. 카드에는 `title`, `summary`, `links`가 필요하며 각 링크에는 제목과 HTTP(S) URL, 가능하면 `entryId`를 넣는다. 카드별 부가 정보는 `items[].extra`에 넣는다. 서버가 무시하는 필드를 넣거나 자동으로 만든 기간과 키가 일치하지 않으면 검증에 실패한다. 같은 키를 다시 보내도 이미 발행한 브리핑은 바뀌지 않는다.

발행 대기열은 본문과 같은 SQLite 파일의 별도 테이블이다. 서버별로 분리한다. `push`는 해당 파일 한 건만 처리한다. 응답을 확인하지 못하면 원본을 보관한다. `briefing flush --apply`는 해당 서버의 브리핑만 다시 보내고 실패하면 멈춘다.

이전 스킬의 JSON 대기열(`~/.local/state/vps-info-worker/outbox` 또는 `VPS_BRIEFING_OUTBOX_DIR`)에는 대상 서버가 없다. 원래 서버를 확인한 뒤 파일별로 `vps-info briefing retry-legacy FILE --json`으로 검증하고 `--apply`를 추가해 전송한다. 기존 키를 유지하고 범위를 특정할 수 없어 별도 범위로 기록한다. 원래 파일은 남는다.

## 누락 본문 수집

```bash
vps-info feeds list
vps-info content status --json
vps-info content status --feed geeknews
vps-info content backfill --feed geeknews --limit 5
vps-info content backfill --feed geeknews --all --apply
vps-info content backfill --feed samsung-tech --from 2026-01-01 --to 2026-12-01 --all --apply
vps-info outbox list
vps-info outbox flush --feed geeknews --apply
```

- `feeds list`는 현재 체크아웃의 원문 수집 지원 목록이다. `content status`는 서버에 남은 누락 건수를 센다.
- 수집에는 Feed 하나와 `--all` 또는 `--limit N`이 필요하다. 기간 생략 시 전체 기간을 조회한다. 날짜는 최초 발견 시각 기준이고 시작을 포함하고 끝을 제외한다. 날짜만 쓰면 UTC 자정이다.
- `--limit N`은 최신 N건의 시도 범위다. 실패한 글이 이 범위에 계속 남는다면 `--all`로 나머지까지 처리한다. 100개씩 목록을 가져오고 원문은 한 건씩 읽는다. 같은 호스트의 요청은 5초 이상 간격을 둔다.
- 기본은 실제 원문까지 읽어 검증하는 미리보기다. `--apply`를 지정하면 SQLite에 먼저 기록한 뒤 매 건 전송한다. 본문은 JSON 전체 기준 2 MiB까지다. 글 열람, Read Cursor, 브리핑 진행 상태를 바꾸지 않는다.

## 실패와 재시도

404·410·451, 본문 검증 실패, 단일 항목에 대한 서버의 400·409·413은 해당 글만 건너뛴다. 403·429, Retry-After 또는 누적된 네트워크 장애는 이번 실행에서 해당 호스트를 보류한다. 다음 호출 때 다시 시도할 수 있다.

`~/.local/state/vps-info/content-worker.db`는 서버 주소별로 전송 대기 본문을 보관한다. 인증 토큰은 저장하지 않는다. 네트워크 오류, 인증 오류, 서버 장애나 응답 불일치로 중단되면 설정이나 서버 상태를 확인한 뒤 `outbox flush --apply`로 재전송한다. 이 명령은 실제로 전송한다. 정상·중복 확인 또는 단건 거절이 확정되면 대기열에서 제거한다. 이전에 서버에 도착한 글은 중복으로 처리한다.

종료 코드 0은 성공, 1은 일부 항목 실패, 2는 실행 중단이다. 결과에서 `examined`는 확인한 항목 수, `extracted`는 이번에 새로 추출한 수, `accepted`와 `duplicate`는 서버 확인 수다. `failed`와 `errors`는 항목별 실패, `stopped`는 중단 이유다. `pending`은 쓰기 때 대기열에 남은 수다. 서버의 남은 누락 건수는 `content status`로 다시 확인한다.
