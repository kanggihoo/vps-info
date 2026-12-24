# Trendboda

여러 정보원(RSS, 공식 API, HTML 스크래핑)에서 링크와 메타데이터를 주기적으로 수집하고,
Feed별로 시간순으로 읽는 개인용 리더입니다. 용어는 [GLOSSARY.md](./GLOSSARY.md)를 따릅니다.

> 수집기, API, 화면이 동작합니다.

## 구조

npm workspaces 모노레포입니다(ADR-0008).

| 워크스페이스 | 내용 |
| --- | --- |
| `apps/backend` | 서버(Fastify API)와 수집기, DB 스키마·마이그레이션 |
| `apps/content-worker` | Mac·Mini PC에서 누락된 원문을 보완하는 CLI |
| `packages/reader` | 서버·수집기·CLI가 공유하는 원문 요청과 본문 추출 |
| `apps/web` | React 화면과 디자인 토큰(`DESIGN.md`) |
| `apps/llm` | Entry 대화 서비스. pi-ai로 Claude·OpenAI·OpenRouter를 도구 없이 부릅니다 (ADR-0018) |
| `packages/api-types` | 서버와 화면이 함께 쓰는 API 응답 타입 |

| 구성요소 | 역할 |
| --- | --- |
| `app` 컨테이너 | Fastify API와 React 빌드 결과를 함께 서빙합니다 |
| `collector` 컨테이너 | 상주하며 `next_run_at`이 된 Feed를 순차로 수집합니다 (ADR-0004) |
| `llm` 컨테이너 | Entry 대화를 만듭니다. DB에 닿지 않고 LLM 인증 정보만 가진 격리된 컨테이너입니다 (ADR-0015, ADR-0018) |
| `migrate` 컨테이너 | Drizzle 마이그레이션을 적용하고 종료합니다. `app`과 `collector`는 이 작업이 성공한 뒤에 뜹니다 |
| PostgreSQL | 운영은 `vps-infra`가 소유합니다. 로컬은 `compose.local.yml`의 전용 컨테이너를 씁니다 |

접근 제어는 상위 nginx의 Basic Auth가 맡고, 앱에는 사용자 개념이 없습니다.

## 로컬 실행

필요한 것: Docker, Node 22.18 이상(타입 검사·테스트·마이그레이션 생성용)

```bash
cp .env.example .env            # POSTGRES_PASSWORD를 채운다. 8000 포트가 겹치면 APP_PORT를 바꾼다
docker compose -f compose.yml -f compose.local.yml up --build
```

- 화면: `http://localhost:8000` (app 컨테이너가 빌드된 화면을 서빙)
- 상태 확인: `curl localhost:8000/api/health`
- Mac·Mini PC에서 누락된 원문 수집은 [로컬 CLI 사용법](docs/guides/content-worker.md)을 따른다.
- 상주 중인 collector에 수집을 요청하려면 관리 화면을 사용합니다. [단발 실행과 본문 검증](./docs/guides/feed-workflow.md#5-변경-검증)은 따로 설명합니다.
- `apps/backend/src/`를 고치면 app과 collector가 자동으로 재시작한다

## 배포

PR과 `main` push 모두 `check:task`를 실행합니다. `main`에서 [배포 판정](scripts/deploy-plan.sh) 결과 문서·테스트·로컬 CLI만 바뀌었으면 이미지 빌드와 VPS 배포를 생략합니다.
영향받는 서비스만 GHCR에 `ghcr.io/kanggihoo/vps-info:<sha>-<서비스>`로 올리고 VPS에 배포합니다. 화면만 변경하면 app만, Feed 선언을 바꾸면 app과 collector를 배포합니다. ntfy는 같은 저장소의 PR 검사 실패, main 실패, 실제 배포 성공만 알립니다.
배포 job은 [Tailscale과 OpenSSH](docs/adr/0020-build-images-in-actions-and-deploy-over-ssh.md#배포-경로-설정과-검증)를 통해 VPS의 `~/app/vps-info/scripts/deploy.sh <sha>`를 실행합니다. 이 스크립트가 checkout을 그 커밋으로 맞추고 `.env`를 복호화한 뒤 `docker compose pull`과 `up --wait`를 합니다.
nginx(`info.kkh-hub.tech`, Basic Auth)와 공용 PostgreSQL은 `vps-infra`가 소유합니다.
운영 접속 정보는 `secrets/env.prod.sops.env`에 SOPS로 암호화해 둡니다(`sops edit secrets/env.prod.sops.env`).

- 수동 재배포·ERD 재생성: Actions에서 `CI` workflow를 main으로 실행합니다(`erd` 옵션).
- 롤백은 VPS에서 `~/app/vps-info/scripts/deploy.sh <배포에 성공한 이전 SHA>`로 실행합니다. 서비스별 이미지 조합은 VPS의 `.git/vps-info-releases/`에 보관합니다. 배포를 생략한 커밋에는 이미지가 없고 DB 변경은 자동 복구되지 않습니다.
- 부분 배포가 중단되거나 수동 롤백으로 VPS와 Actions의 기준이 달라지면 main 수동 전체 배포로 다시 맞춥니다.

### Entry 대화 인증 (ADR-0018)

인증 정보가 없는 엔진은 화면 드롭다운에서 고를 수 없을 뿐, 나머지는 동작합니다.

Claude와 OpenAI는 구독 계정으로 한 번씩 로그인해 `llm_auth` 볼륨의 `auth.json`에 저장합니다. `llm`은 요청마다 이 파일을 읽으므로 다시 띄울 필요가 없습니다.
access 토큰이 만료되기 전에 pi-ai가 refresh 토큰으로 갱신하고 같은 파일에 되돌려 씁니다. 갱신이 실패하면(대화가 "OAuth refresh failed"로 실패) 다시 로그인합니다.
같은 `auth.json`을 다른 기기와 함께 쓰지 않습니다. 로컬은 앞에 `COMPOSE_FILE=compose.yml:compose.local.yml`을 붙입니다.

- **Claude**(Pro/Max): 방식을 물으면 `2`(Copy code login)를 고릅니다. 출력된 주소를 브라우저로 열어 claude.ai에 로그인하고, 화면에 나온 코드를 복사해 터미널에 붙여 넣습니다.
  pi-ai는 이 로그인 토큰으로 부를 때 Claude Code로 위장합니다(ADR-0018).

  ```bash
  bash scripts/llm-login.sh anthropic
  ```

- **OpenAI**(ChatGPT): 출력된 주소를 브라우저로 열어 로그인합니다. 끝나면 브라우저가 `http://127.0.0.1:1455/auth/callback?...`으로 넘어가며 연결 실패 화면이 뜹니다. 그 주소 전체를 복사해 터미널에 붙여 넣습니다.

  ```bash
  bash scripts/llm-login.sh openai
  ```

- **OpenRouter**: API 키를 `OPENROUTER_API_KEY`로 넣습니다(운영은 sops 파일, 로컬은 `.env`).

운영 VPS에서는 SSH로 들어가 배포 checkout(`~/app/vps-info`)에서 같은 스크립트를 실행합니다. Compose가 `.env`의 서비스별 태그로 배포된 이미지를 찾습니다.

```bash
cd ~/app/vps-info && bash scripts/llm-login.sh anthropic
cd ~/app/vps-info && bash scripts/llm-login.sh openai
# 엔진별 인증 상태 확인(재시작 없이 바로 반영된다)
docker exec vps-info-llm-1 node -e "fetch('http://localhost:8100/models').then(r => r.json()).then(d => d.engines.forEach(e => console.log(e.engine, e.available)))"
```

## 개발 명령

```bash
npm install
npm run dev:web        # 화면 개발 서버(HMR). /api는 app 컨테이너로 프록시한다
npm run typecheck      # 타입 검사
npm test               # 단위 테스트(DB 불필요)
npm run test:db        # DB 통합 테스트까지 전부(컨테이너에서 로컬 postgres의 별도 테스트 DB 사용)
npm run db:generate    # apps/backend/src/db/schema.ts를 바꾼 뒤 마이그레이션 SQL 생성
npm run design:tokens  # apps/web/DESIGN.md의 토큰으로 apps/web/src/styles/ 생성
npm run design:lint    # apps/web/DESIGN.md 토큰 참조·대비 검사
(cd apps/web && npx shadcn@latest add button)  # shadcn/ui 컴포넌트 추가
```

## 결정 기록

- 등록된 Feed 목록: [docs/feeds.md](./docs/feeds.md)
- [Feed 조사·추가·수정·중단·삭제](./docs/guides/feed-workflow.md) · [Feed와 Handler 구현](./docs/guides/adding-a-feed.md)
- 구조도: [docs/diagrams/](./docs/diagrams/) (아키텍처, 수집 수명주기, Fetch Attempt 시퀀스)
- 아키텍처 결정: [docs/adr/](./docs/adr/)
- 미결 항목: [docs/adr/decisions-later.md](./docs/adr/decisions-later.md)
- 코드 규칙: [docs/conventions/typescript.md](./docs/conventions/typescript.md)
- 화면 디자인: [apps/web/DESIGN.md](./apps/web/DESIGN.md)
