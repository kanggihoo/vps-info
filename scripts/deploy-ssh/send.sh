#!/usr/bin/env bash
# main의 배포 job에서만 실행한다. Tailscale SSH(22)와 기존 OpenSSH(2222)를 구분한다.
set -euo pipefail
: "${DEPLOY_KEY:?}" "${VPS_HOST_KEY:?}" "${VPS_USER:?}" "${VPS_HOST:?}" "${GITHUB_SHA:?}"
if [[ -n "${PARTIAL_BASE:-}" ]]; then
  [[ "$PARTIAL_BASE" =~ ^[0-9a-f]{40}$ && -z "${MODE:-}" ]] || exit 2
  MODE="base=$PARTIAL_BASE"
fi
if ! [[ "$VPS_HOST" =~ ^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.[0-9]{1,3}\.[0-9]{1,3}$ ]]; then
  echo '배포 대상은 Tailscale IPv4 주소여야 합니다.' >&2
  exit 1
fi

umask 077
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
ssh_log="$work/ssh.log"
printf '%s\n' "$DEPLOY_KEY" > "$work/key"
unset DEPLOY_KEY
printf '[%s]:2222 %s\n' "$VPS_HOST" "$VPS_HOST_KEY" > "$work/known_hosts"
started=$(TZ=Asia/Seoul date '+%F %T %Z')
echo "[deploy] start=$started transport=tailscale port=2222 sha=$GITHUB_SHA"
start_seconds=$SECONDS
status=0
LC_ALL=C ssh -F /dev/null -v -E "$ssh_log" -p 2222 -i "$work/key" \
  -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes \
  -o UserKnownHostsFile="$work/known_hosts" -o GlobalKnownHostsFile=/dev/null \
  -o ConnectTimeout=15 -o ConnectionAttempts=1 -o ServerAliveInterval=30 \
  "$VPS_USER@$VPS_HOST" "${GITHUB_SHA}${MODE:+ $MODE}" || status=$?
elapsed=$((SECONDS - start_seconds))

# -E로 분리한 SSH 오류는 다시 표시한다. 디버그 메시지는 단계 판별에만 쓴다.
sed '/^debug[123]:/d' "$ssh_log" >&2
retry=false
if (( status == 0 )); then
  stage="배포 완료"
elif grep -q '^ssh: connect to host .*: Connection refused' "$ssh_log"; then
  stage="TCP 연결 거부"
elif grep -q '^Host key verification failed' "$ssh_log"; then
  stage="VPS host key 검증 실패"
elif grep -q 'Permission denied (publickey' "$ssh_log"; then
  stage="SSH 공개키 인증 거부"
elif grep -q '^debug1: Sending command:' "$ssh_log"; then
  stage="원격 명령 전송 시도"
elif grep -q 'Authenticated to ' "$ssh_log"; then
  stage="SSH 인증 성공"
elif grep -q '^debug1: Connection established' "$ssh_log"; then
  stage="TCP 연결 성공"
# SSH가 연결된 뒤에도 255가 나올 수 있다. TCP 연결 전 timeout만 한 번 넘긴다(ADR-0020).
elif (( status == 255 )) && grep -Eq '^ssh: connect to host [^ ]+ port 2222: (Connection|Operation) timed out[[:space:]]*$' "$ssh_log"; then
  stage="TCP 연결 시간 초과"
  if [[ "$GITHUB_JOB" == deploy ]]; then retry=true; fi
else
  stage="TCP 연결 성공 기록 없음"
fi
result="마지막 확인 단계=$stage | exit=$status | elapsed=${elapsed}s"
echo "[deploy] $result"
echo "### $GITHUB_JOB · $result" >> "$GITHUB_STEP_SUMMARY"
echo "$started · Tailscale · TCP 2222" >> "$GITHUB_STEP_SUMMARY"
if [[ "$retry" == true ]]; then
  echo "::warning title=SSH 연결 시간 초과::새 runner에서 한 번 더 연결합니다."
  echo "retry=true" >> "$GITHUB_OUTPUT"
  exit 0
fi
if (( status != 0 )); then
  echo "::error title=SSH 배포 실패::$result"
fi
exit "$status"
