#!/usr/bin/env bash
# verify 단계에서 실행한다. 로컬의 check:task와 동일한 검사 명령을 나눠 쓴다.
set -euo pipefail

case "$1" in
  all) exec npm run check:task ;;
  quality) exec npm run check:quality ;;
  backend-reader) workspaces=(apps/backend packages/reader) ;;
  web-workers) workspaces=(apps/web apps/content-worker apps/llm) ;;
  *) echo "Unknown check group: $1" >&2; exit 2 ;;
esac

args=()
for workspace in "${workspaces[@]}"; do
  args+=(-w "$workspace")
done
npm run test:coverage "${args[@]}"

output=${2:?missing coverage output directory}
for workspace in "${workspaces[@]}"; do
  report="$workspace/coverage/lcov.info"
  test -s "$report"
  mkdir -p "$output/$workspace/coverage"
  cp "$report" "$output/$report"
done
