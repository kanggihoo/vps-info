#!/usr/bin/env bash
# 실제 네트워크와 GitHub Secret 없이 발행 JSON과 실패 처리를 확인한다.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export PATH="$work:$PATH" payload="$work/message"
cat > "$work/curl" <<'MOCK'
#!/usr/bin/env bash
set -eu
[[ "$*" != *"test-only"* && "${!#}" == https://example.invalid/ ]]
while [[ "$1" != -H ]]; do shift; done
[[ "$2" == @* && $(cat "${2#@}") == "Authorization: Bearer test-only" ]]
cat > "$payload"
exit "${curl_status:-0}"
MOCK
chmod +x "$work/curl"
export NTFY_URL=https://example.invalid/ NTFY_TOKEN=test-only RUN_URL=https://example.invalid/run
export EVENT=pull_request PR_NUMBER=42 PR_TITLE='테스트 "PR" $(exit 1)' PR_AUTHOR=author
export PR_URL=https://example.invalid/pull/42 HEAD_REF=feature BASE_REF=main CHECK=success

send() {
  : > "$payload"
  ./scripts/notify-ntfy.sh
  jq -e '.click == env.RUN_URL' "$payload" >/dev/null
}
./scripts/notify-ntfy.sh
[[ ! -s "$payload" ]]
CHECK=failure send
jq -e '.topic == "vps-info-ci" and .priority == 5 and (.title | contains("#42 검사 실패"))
  and (.message | contains("실패 단계: check") and contains(env.PR_TITLE) and contains("author · feature → main") and contains(env.PR_URL))' "$payload" >/dev/null

export EVENT=push IMAGE=success DEPLOY=success ACTOR=owner GITHUB_SHA=abcdef123456
export COMMIT_MESSAGE=$'첫 줄\r\n두 번째 줄' COMMIT_URL=https://example.invalid/commit
: > "$payload"
IMAGE=skipped DEPLOY=skipped ./scripts/notify-ntfy.sh
[[ ! -s "$payload" ]]
send
jq -e '.topic == "vps-info-deploy" and .priority == 3 and (.title | contains("배포 성공"))
  and .message == ("첫 줄\nabcdef1 · owner · main\n" + env.COMMIT_URL)' "$payload" >/dev/null
TARGETS='app collector' STARTED=$(($(date +%s) - 127)) send
jq -e '.message | contains("대상 · app collector · 2분")' "$payload" >/dev/null
for stage in check image deploy; do
  case "$stage" in
    check) CHECK=failure IMAGE=skipped DEPLOY=skipped send ;;
    image) IMAGE=failure DEPLOY=skipped send ;;
    deploy) DEPLOY=failure send ;;
  esac
  jq -e --arg stage "$stage" '.priority == 5 and .topic == "vps-info-deploy"
    and (.message | contains("실패 단계: " + $stage))' "$payload" >/dev/null
done
EVENT=workflow_dispatch COMMIT_MESSAGE='' send
jq -e '.message | contains("수동 재배포")' "$payload" >/dev/null
curl_status=22 ./scripts/notify-ntfy.sh | grep -q '알림 전송 실패'
: > "$payload"
NTFY_TOKEN='' ./scripts/notify-ntfy.sh | grep -q '알림을 건너뛴다'
NTFY_URL=http://example.invalid ./scripts/notify-ntfy.sh | grep -q 'HTTPS'
[[ ! -s "$payload" ]]
echo 'ntfy PR, 배포 단계, 수동 실행, 전송 오류 검사 통과'
