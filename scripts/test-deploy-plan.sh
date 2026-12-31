#!/usr/bin/env bash
# 임시 저장소와 Actions API 응답으로 실행 경계와 배포 생략을 검증한다.
set -euo pipefail
cd "$(dirname "$0")"
source ./deploy-plan.sh
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
git init -q
git config user.name test
git config user.email test@example.invalid
commit() {
  git add -A
  git commit -qm fixture
  GITHUB_SHA=$(git rev-parse HEAD)
}
mkdir -p apps/backend/src/server apps/content-worker/src docs
touch apps/backend/src/server/main.ts
commit
base_sha=$GITHUB_SHA
export GITHUB_RUN_ID=100 GITHUB_REPOSITORY=example/project GITHUB_EVENT_NAME=push GITHUB_RUN_ATTEMPT=1
export GITHUB_OUTPUT="$work/.git/out" GITHUB_STEP_SUMMARY="$work/.git/summary"

gh() {
  case "$2" in
    */ci.yml/runs*)
      echo '{"workflow_runs":[{"id":100,"event":"push","head_repository":{"full_name":"example/project"}},
        {"id":99,"event":"pull_request","head_repository":{"full_name":"example/project"}},
        {"id":98,"head_sha":"abc","event":"push","head_repository":{"full_name":"example/project"},"status":"completed","conclusion":"'${previous_result:-success}'"},
        {"id":97,"head_sha":"'"$base_sha"'","event":"push","head_repository":{"full_name":"example/project"},"status":"completed","conclusion":"success"}]}' ;;
    */98/jobs) echo '{"jobs":[{"name":"deploy","conclusion":"skipped"},{"name":"deploy_retry","conclusion":"skipped"}]}' ;;
    */97/jobs) echo '{"jobs":[{"name":"deploy","conclusion":"success"},{"name":"deploy_retry","conclusion":"success"}]}' ;;
    *) return 1 ;;
  esac
}
expect_plan() {
  : > "$GITHUB_OUTPUT"
  plan_deployment
  grep -Fxq "targets=$1" "$GITHUB_OUTPUT" || { cat "$GITHUB_OUTPUT"; exit 1; }
  if [[ -n "$1" && "$1" != "$all_targets" ]]; then
    grep -Fxq "partial_base=$base_sha" "$GITHUB_OUTPUT"
  else
    [[ $(wc -l < "$GITHUB_OUTPUT") -eq 1 ]]
  fi
}
touch README.md docs/guide.md apps/backend/src/server/main.test.ts apps/content-worker/src/cli.ts
commit
[[ $(last_deployment) == "$base_sha" ]]
expect_plan ''
previous_result=failure expect_plan "$all_targets"
previous_result=cancelled expect_plan "$all_targets"
GITHUB_EVENT_NAME=workflow_dispatch expect_plan "$all_targets"
GITHUB_RUN_ATTEMPT=2 expect_plan "$all_targets"
git mv apps/backend/src/server/main.ts docs/old.md
commit
expect_plan app
change() {
  base_sha=$GITHUB_SHA
  local expected=$1
  shift
  for path in "$@"; do mkdir -p "$(dirname "$path")"; echo change >> "$path"; done
  commit
  expect_plan "$expected"
}
change '' REVIEW.md
change app REVIEW.md apps/backend/src/server/main.ts
change app apps/web/DESIGN.md
change collector apps/backend/src/collector/handlers/rss-handler.ts
change llm apps/llm/src/main.ts
change 'app collector' apps/backend/src/feed-definitions.ts
change 'app collector' apps/backend/src/notifications/delivery.ts
change 'app collector' packages/reader/src/readable-content.ts
change 'app collector llm' apps/backend/src/shared/calendar-day.ts apps/llm/src/main.ts
change 'migrate app collector' apps/backend/drizzle/0001.sql
change 'migrate app collector' apps/backend/src/db/schema.ts
change 'migrate app collector' apps/backend/src/shared/logger.ts
change 'migrate app collector' apps/backend/src/shared/tracing.ts
change 'app llm' apps/web/src/index.css apps/llm/src/main.ts docs/guide.md
for path in apps/web/package.json apps/content-worker/package.json package-lock.json Dockerfile compose.yml packages/api-types/src/index.ts; do
  change "$all_targets" "$path"
done
base_sha=$GITHUB_SHA
touch "$work/docs/"$'odd\nname.md' unknown
commit
expect_plan "$all_targets"
base_sha=bad
expect_plan "$all_targets"
gh() { return 1; }
expect_plan "$all_targets"
echo '배포 경로 분류와 수동·재시도·기준 누락 검사 통과'
