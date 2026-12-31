#!/usr/bin/env bash
# ADR-0020. 변경 경로를 확정할 수 없으면 전체를 배포한다.
set -euo pipefail
all_targets='migrate app collector llm'

# main에서 실제 배포가 끝난 실행을 찾는다. 문서만 검사한 실행은 기준점이 아니다.
last_deployment() {
  local runs id sha status result jobs
  runs=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs?branch=main&per_page=30" |
    jq -r --arg repo "$GITHUB_REPOSITORY" --argjson current "$GITHUB_RUN_ID" '
      .workflow_runs[] | select(.id < $current and .head_repository.full_name == $repo and
        (.event == "push" or .event == "workflow_dispatch")) |
      [.id,.head_sha,.status,.conclusion] | @tsv') || return 1
  while read -r id sha status result; do
    # 취소·실패 후에는 일부 서비스만 바뀌었을 수 있다.
    [[ "$status" == completed && "$result" == success ]] || return 1
    jobs=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$id/jobs" |
      jq -r '[.jobs[] | select(.name == "deploy" or .name == "deploy_retry") | .conclusion] | sort | join(" ")') || return 1
    case "$jobs" in
      'skipped skipped') continue ;;
      'skipped success'|'success success') echo "$sha"; return 0 ;;
      *) return 1 ;;
    esac
  done <<< "$runs"
  return 1
}

deployment_targets() {
  local base=$1 head=$2 changes path
  [[ "$base" =~ ^[a-f0-9]{40}$ ]] && git merge-base --is-ancestor "$base" "$head" || return 1
  changes=$(mktemp) || return 1
  # rename은 삭제+추가로 보고 개행이 든 경로도 한 항목으로 다룬다.
  if ! git diff --name-only -z --no-renames "$base" "$head" -- > "$changes"; then
    rm -f "$changes"
    return 1
  fi
  local targets='' app='' collector='' migrate='' llm='' full=''
  while IFS= read -r -d '' path; do
    case "$path" in
      docs/*|README.md|AGENTS.md|REVIEW.md|CLAUDE.md|GLOSSARY.md|CONSTRAINTS.md|.github/pull_request_template.md) continue ;;
      apps/backend/tests/*|apps/backend/src/test-support/*|apps/content-worker/src/*|apps/content-worker/bin/*|scripts/install-cli.mjs) continue ;;
      apps/*/src/*.test.ts|apps/web/src/*.test.tsx|packages/reader/src/*.test.ts|scripts/*.test.mjs) continue ;;
      scripts/test-*.sh|scripts/deploy-ssh/test-send.sh|apps/*/vitest.config.ts|packages/reader/vitest.config.ts) continue ;;
      apps/web/package.json) full=1; break ;;
      apps/web/*|apps/backend/src/server/*) app=1 ;;
      apps/backend/src/collector/*) collector=1 ;;
      apps/llm/src/*) llm=1 ;;
      # run-migrations.ts는 DB 모듈과 로거를 사용하고, 로거는 tracing.ts의 getTraceFields를 호출한다.
      apps/backend/drizzle/*|apps/backend/src/db/*|apps/backend/src/shared/logger.ts|apps/backend/src/shared/tracing.ts)
        migrate=1; app=1; collector=1 ;;
      apps/backend/src/feed-definitions.ts|apps/backend/src/notifications/*|apps/backend/src/shared/*|packages/reader/src/*)
        app=1; collector=1 ;;
      *) full=1; break ;;
    esac
  done < "$changes"
  rm -f "$changes"
  if [[ -n "$full" ]]; then echo "$all_targets"; return 0; fi
  targets="${migrate:+migrate }${app:+app }${collector:+collector }${llm:+llm }"
  echo "${targets% }"
}

plan_deployment() {
  local base='' targets=$all_targets
  if [[ "$GITHUB_EVENT_NAME" == push && "$GITHUB_RUN_ATTEMPT" == 1 ]]; then
    if ! base=$(last_deployment) || ! targets=$(deployment_targets "$base" "$GITHUB_SHA"); then
      echo '::warning::배포 기준을 확인할 수 없어 전체 배포합니다.'
      targets=$all_targets
    fi
  fi
  echo "targets=$targets" >> "$GITHUB_OUTPUT"
  if [[ -n "$targets" && "$targets" != "$all_targets" ]]; then
    echo "partial_base=$base" >> "$GITHUB_OUTPUT"
  fi
  echo "배포 대상 · ${targets:-없음}" >> "$GITHUB_STEP_SUMMARY"
}

if [[ "$0" == "${BASH_SOURCE[0]}" ]]; then plan_deployment; fi
