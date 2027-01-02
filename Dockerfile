# 서버·수집기·화면·Entry 대화 서비스가 함께 쓰는 Dockerfile. target만 나눈다(ADR-0004, ADR-0008, ADR-0015).
# TypeScript는 빌드하지 않고 Node가 직접 실행한다(docs/conventions/typescript.md).
#
# npm workspaces라서 설치는 저장소 루트의 lockfile 하나로 하되, 단계마다 필요한 워크스페이스만 설치한다.
# `npm ci`가 lockfile과 워크스페이스 목록을 맞춰 보므로 package.json은 모든 워크스페이스 것을 복사한다.

FROM node:22-slim AS workspace-manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/reader/package.json packages/reader/
COPY apps/content-worker/package.json apps/content-worker/
COPY apps/backend/package.json apps/backend/
COPY apps/web/package.json apps/web/
COPY apps/llm/package.json apps/llm/
COPY packages/api-types/package.json packages/api-types/

# 서버·수집기 실행 이미지의 바탕. 백엔드의 운영 의존성만 설치한다.
FROM workspace-manifests AS backend-deps
ENV NODE_ENV=production
RUN npm ci --omit=dev -w @trendboda/backend

# app·migrate와 collector가 같은 소스를 받되 인증서 설치는 소스 변경과 분리한다.
FROM scratch AS backend-source
WORKDIR /app
COPY packages/api-types ./packages/api-types
COPY packages/reader/src ./packages/reader/src
COPY apps/backend/drizzle ./apps/backend/drizzle
COPY apps/backend/src ./apps/backend/src

FROM backend-deps AS base
COPY --from=backend-source /app/ /app/
WORKDIR /app/apps/backend

# 화면 빌드. 화면 워크스페이스의 의존성만 설치한다.
FROM workspace-manifests AS web-build
RUN npm ci -w @trendboda/web
# Vite가 tsconfig.json을 읽고, 그 파일이 루트의 공통 설정을 extends한다.
COPY tsconfig.base.json ./
COPY packages/api-types ./packages/api-types
COPY apps/web ./apps/web
RUN npm run build -w @trendboda/web

# Entry 대화 서비스(ADR-0015, ADR-0018). pi-ai와 provider SDK는 이 이미지에만 들어간다.
# /llm-auth는 OpenAI 구독 로그인 파일 볼륨의 마운트 지점이다. 미리 만들어 두어야 새 볼륨이 node 소유로 생긴다.
FROM workspace-manifests AS llm
RUN mkdir /llm-auth && chown node:node /llm-auth
ENV NODE_ENV=production
RUN npm ci --omit=dev -w @trendboda/llm
COPY packages/api-types ./packages/api-types
COPY apps/llm/src ./apps/llm/src
WORKDIR /app/apps/llm
USER node
CMD ["node", "src/main.ts"]

# 테스트용. 모든 워크스페이스의 개발 의존성까지 설치한다. compose.local.yml의 test 서비스가 쓴다.
FROM ghcr.io/gitleaks/gitleaks:v8.30.1 AS secrets-scanner

FROM workspace-manifests AS test-deps
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
COPY --from=secrets-scanner /usr/bin/gitleaks /usr/local/bin/gitleaks
RUN npm ci

# 로컬 DB 통합 테스트는 기존처럼 실행 가능한 test 이미지를 사용한다.
FROM test-deps AS test
COPY . .
CMD ["npm", "test"]

# CI에서는 .git과 docs를 포함한 checkout을 복사해 설치해 둔 node_modules와 함께 검사한다.
# verify만 매번 실행하고 이 단계의 결과는 레지스트리에 내보내지 않는다.
FROM test-deps AS verify
ARG CHECK_BASE
ARG CHECK_GROUP=all
RUN --mount=type=bind,target=/checkout \
    cp -a /checkout/. /app/ && \
    git config --global --add safe.directory /app && \
    git rev-parse --verify "$CHECK_BASE" && \
    git diff --exit-code --stat HEAD -- && \
    ./scripts/ci-verify.sh "$CHECK_GROUP" /reports

# Coverage runner는 lcov만 내보낸다. checkout과 node_modules는 verify에 남긴다.
FROM scratch AS coverage-reports
COPY --from=verify /reports/ /

# 수집기 이미지에는 화면 빌드 결과를 넣지 않는다. 화면만 바뀐 배포에서 수집기가 재시작되지 않게 하기 위해서다.
FROM backend-deps AS collector
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=backend-source /app/ /app/
WORKDIR /app/apps/backend
CMD ["node", "src/collector/main.ts"]

FROM base AS app
COPY --from=web-build /app/apps/web/dist /app/apps/web/dist
CMD ["node", "src/server/main.ts"]
