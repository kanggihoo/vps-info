#!/usr/bin/env bash
# 네트워크나 실제 배포 키를 쓰지 않고 SSH 호출 인자와 재시도 경계를 검증한다.
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export PATH="$work:$PATH" GITHUB_OUTPUT="$work/output" GITHUB_STEP_SUMMARY="$work/summary"
export VPS_USER=kkh VPS_HOST=100.64.0.1 VPS_HOST_KEY="ssh-ed25519 fixture" DEPLOY_KEY="test-only"
export GITHUB_JOB=deploy GITHUB_SHA=0123456789abcdef0123456789abcdef01234567

cat > "$work/ssh" <<'SSH'
#!/usr/bin/env bash
set -eu
[[ -z "${DEPLOY_KEY:-}" ]]
[[ "$*" == *' -p 2222 '* && "$*" == *' -o StrictHostKeyChecking=yes '* ]]
[[ "$*" == *' -o IdentitiesOnly=yes '* && "$*" == *' -o BatchMode=yes '* ]]
while (( $# > 2 )); do
  case "$1" in
    -E) log=$2 ;;
    -i) key=$2 ;;
    UserKnownHostsFile=*) hosts=${1#*=} ;;
  esac
  shift
done
[[ $1 == kkh@100.64.0.1 && $2 == "$GITHUB_SHA$EXPECTED_SUFFIX" ]]
[[ $(cat "$key") == test-only && $(cat "$hosts") == '[100.64.0.1]:2222 ssh-ed25519 fixture' ]]
echo "$key" > "$GITHUB_OUTPUT.keypath"
printf '%s\n' "$MOCK_SSH_LOG" > "$log"
exit "$MOCK_SSH_STATUS"
SSH
chmod +x "$work/ssh"

check() {
  local actual=0
  : > "$GITHUB_OUTPUT"
  : > "$GITHUB_OUTPUT.keypath"
  MOCK_SSH_LOG=$1 MOCK_SSH_STATUS=$2 EXPECTED_SUFFIX=${5:-} ./send.sh > "$work/result" 2>&1 || actual=$?
  if [[ "$actual" != "$3" || $(cat "$GITHUB_OUTPUT") != "$4" ]]; then
    echo "예상한 종료 코드 $3, 실제 $actual, 예상한 출력 '$4'" >&2
    cat "$work/result" >&2
    return 1
  fi
  if [[ "$VPS_HOST" == 100.64.0.1 ]]; then
    [[ -s "$GITHUB_OUTPUT.keypath" && ! -f $(cat "$GITHUB_OUTPUT.keypath") ]]
  else
    [[ ! -s "$GITHUB_OUTPUT.keypath" ]]
  fi
}
check '' 0 0 ''
MODE=erd check '' 0 0 '' ' erd'
PARTIAL_BASE=$GITHUB_SHA check '' 0 0 '' " base=$GITHUB_SHA"
timeout='ssh: connect to host 100.64.0.1 port 2222: Connection timed out'
check "$timeout" 255 0 'retry=true'
GITHUB_JOB=deploy_retry PARTIAL_BASE=$GITHUB_SHA check '' 0 0 '' " base=$GITHUB_SHA"
GITHUB_JOB=deploy_retry check "$timeout" 255 255 ''
check 'Host key verification failed.' 255 255 ''
check 'Permission denied (publickey).' 255 255 ''
check 'ssh: connect to host 100.64.0.1 port 2222: Connection refused' 255 255 ''
check $'debug1: Connection established.\n'"$timeout" 255 255 ''
check $'debug1: Sending command: deploy\n'"$timeout" 255 255 ''
check '' 2 2 ''
VPS_HOST=192.0.2.1 check '' 1 1 ''
grep -q 'Tailscale IPv4' "$work/result"
echo '배포 대상, 키 검증, ERD 인자, TCP 재시도 경계 검사 통과'
