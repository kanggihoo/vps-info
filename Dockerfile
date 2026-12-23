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
FROM workspace-manifests AS base
ENV NODE_ENV=production
RUN npm ci --omit=dev -w @trendboda/backend
COPY packages/api-types ./packages/api-types
COPY packages/reader/src ./packages/reader/src
COPY apps/backend/drizzle ./apps/backend/drizzle
COPY apps/backend/src ./apps/backend/src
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

FROM workspace-manifests AS test
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
COPY --from=secrets-scanner /usr/bin/gitleaks /usr/local/bin/gitleaks
RUN npm ci
# CI(GitHub Actions)가 docker cp로 넣은 .git의 UID가 달라도 이 테스트 경로만 신뢰한다.
RUN git config --global --add safe.directory /app
COPY . .
CMD ["npm", "test"]

# impers 0.1.3이 쓰는 curl-impersonate v2.3.2. impers에 맡기면 호출 제한이 있는 GitHub API를 거치고 실패 이유도 숨긴다.
# 그래서 고정된 주소에서 직접 받고 checksum을 확인한다. impers를 올리면 dist/ffi/loader.js의 버전에 맞춰 주소와 checksum을 함께 바꾼다.
FROM scratch AS curl-impersonate-amd64
ADD --checksum=sha256:7716be1ec87f13ecc776c211003bd1122c345287829b1f18a494a5467c90ab1e https://github.com/lexiforest/curl-impersonate/releases/download/v2.3.2/libcurl-impersonate-v2.3.2.x86_64-linux-gnu.tar.gz /libcurl-impersonate.tar.gz
FROM scratch AS curl-impersonate-arm64
ADD --checksum=sha256:1cb74a3b5103df020c252f9efef5a779c87380ee6244b365a90a0e4f7086864e https://github.com/lexiforest/curl-impersonate/releases/download/v2.3.2/libcurl-impersonate-v2.3.2.aarch64-linux-gnu.tar.gz /libcurl-impersonate.tar.gz
FROM curl-impersonate-${TARGETARCH} AS curl-impersonate

# 수집기 이미지에는 화면 빌드 결과를 넣지 않는다. 화면만 바뀐 배포에서 수집기가 재시작되지 않게 하기 위해서다.
FROM base AS collector
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
# impers는 /usr/local/lib의 라이브러리를 먼저 찾으므로 빌드 중에도 실행 중에도 다운로드하지 않는다. 아래 node 명령은 로드되는지 확인한다.
RUN --mount=from=curl-impersonate,target=/curl-impersonate \
  tar -xzf /curl-impersonate/libcurl-impersonate.tar.gz -C /usr/local/lib --no-same-owner \
  libcurl-impersonate.so libcurl-impersonate.so.4 libcurl-impersonate.so.4.8.0
RUN node --input-type=module -e "const { Curl } = await import('impers'); const curl = new Curl(); curl.impersonate('chrome152'); curl.cleanup();"
CMD ["node", "src/collector/main.ts"]

FROM base AS app
COPY --from=web-build /app/apps/web/dist /app/apps/web/dist
CMD ["node", "src/server/main.ts"]
