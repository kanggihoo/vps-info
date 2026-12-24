# Mac·Mini PC에서 누락 본문 수집

서버에 등록된 Entry 중 아직 원문이 없는 글만 수동으로 채운다. 사용자가 실행할 때만 동작한다. 조회는 `GET /api/entries?contentStatus=missing`, 저장은 `POST /api/ingest`의 `entry.content`를 사용한다. 구 서버가 미수집 조회를 지원하지 않으면 원문 요청 전에 멈춘다.

## 설치

Node.js 22.18 이상과 npm이 필요하다. 변경이 병합된 뒤 기본 `main` 체크아웃에서 실행한다.

```bash
npm ci
npm run cli:install
vps-info --help
```

`~/.local/bin`이 PATH에 있어야 한다. 설치 스크립트는 해당 경로의 `vps-info`를 현재 체크아웃의 실행 파일로 연결한다. 이후 코드를 갱신하고 의존성이 달라지면 `npm ci`를 다시 실행한다. 개발 브랜치에서는 `apps/content-worker/bin/vps-info`를 직접 실행하거나 `VPS_INFO_BIN_DIR`에 별도 개발 디렉터리를 지정한다.

설정 파일은 `~/.config/vps-info/ingest.env`다. 접근 가능한 VPS의 기본 주소를 `INGEST_URL`로, 쓰기용 기존 토큰을 `INGEST_TOKEN`으로 설정한다. 인증 정보를 명령행에 붙이지 않는다. 파일 권한은 0600으로 둔다. 테스트에는 `VPS_INFO_ENV_FILE`과 `VPS_INFO_STATE_DIR`로 운영 환경과 분리된 설정과 디렉터리를 지정한다. 환경변수가 파일 값보다 우선한다.

## 실행

```bash
vps-info feeds list
vps-info content status --json
vps-info content status --feed geeknews
vps-info content backfill --feed geeknews --limit 5
vps-info content backfill --feed geeknews --all --apply
vps-info content backfill --feed samsung-tech --from 2026-01-01 --to 2026-12-01 --all --apply
vps-info outbox list
vps-info outbox flush --feed geeknews
```

- `feeds list`는 현재 체크아웃의 원문 수집 지원 목록이다. `content status`는 서버에 남은 누락 건수를 센다.
- 수집에는 Feed 하나와 `--all` 또는 `--limit N`이 필요하다. 기간 생략 시 전체 기간을 조회한다. 날짜는 최초 발견 시각 기준이고 시작을 포함하고 끝을 제외한다. 날짜만 쓰면 UTC 자정이다.
- `--limit N`은 최신 N건의 시도 범위다. 실패한 글이 이 범위에 계속 남는다면 `--all`로 나머지까지 처리한다. 100개씩 목록을 가져오고 원문은 한 건씩 읽는다. 같은 호스트의 요청은 5초 이상 간격을 둔다.
- 기본은 실제 원문까지 읽어 검증하는 미리보기다. `--apply`를 지정하면 SQLite에 먼저 기록한 뒤 매 건 전송한다. 본문은 JSON 전체 기준 2 MiB까지다. 글 열람, Read Cursor, 브리핑 진행 상태를 바꾸지 않는다.

## 실패와 재시도

404·410·451, 본문 검증 실패, 단일 항목에 대한 서버의 400·409·413은 해당 글만 건너뛴다. 403·429, Retry-After 또는 누적된 네트워크 장애는 이번 실행에서 해당 호스트를 보류한다. 다음 호출 때 다시 시도할 수 있다.

`~/.local/state/vps-info/content-worker.db`는 서버 주소별로 전송 대기 본문을 보관한다. 인증 토큰은 저장하지 않는다. 네트워크 오류, 인증 오류, 서버 장애나 응답 불일치로 중단되면 설정이나 서버 상태를 확인한 뒤 `outbox flush`로 재전송한다. 이 명령은 실제로 전송한다. 정상·중복 확인 또는 단건 거절이 확정되면 대기열에서 제거한다. 이전에 서버에 도착한 글은 중복으로 처리한다.

종료 코드 0은 성공, 1은 일부 항목 실패, 2는 실행 중단이다. 결과에서 `examined`는 확인한 항목 수, `extracted`는 이번에 새로 추출한 수, `accepted`와 `duplicate`는 서버 확인 수다. `failed`와 `errors`는 항목별 실패, `stopped`는 중단 이유다. `pending`은 쓰기 때 대기열에 남은 수다. 서버의 남은 누락 건수는 `content status`로 다시 확인한다.
