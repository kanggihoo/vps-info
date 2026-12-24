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
export GITHUB_OUTPUT="$work/out" GITHUB_STEP_SUMMARY="$work/summary"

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
expect_plan "$all_targets"
base_sha=$GITHUB_SHA
touch "$work/docs/"$'odd\nname.md' unknown
commit
expect_plan "$all_targets"
base_sha=bad
expect_plan "$all_targets"
gh() { return 1; }
expect_plan "$all_targets"
echo '배포 경로 분류와 수동·재시도·기준 누락 검사 통과'
