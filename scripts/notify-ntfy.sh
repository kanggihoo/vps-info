#!/usr/bin/env bash
# ADR-0020. PR 실패는 CI 토픽에, main 실패와 실제 배포 성공은 배포 토픽에 한 번만 보낸다.
set -euo pipefail
if [[ -z "${NTFY_URL:-}" || -z "${NTFY_TOKEN:-}" ]]; then
  echo '[notify] NTFY_URL 또는 NTFY_TOKEN이 없어 알림을 건너뛴다'
  exit 0
fi
if [[ "$NTFY_URL" != https://* && ! "$NTFY_URL" =~ ^http://(127[.]0[.]0[.]1|ntfy[.]vps[.]localhost):[0-9]+/?$ ]]; then
  echo '[notify] HTTPS 주소가 필요해 알림을 건너뛴다'
  exit 0
fi

stage=''
if [[ "$EVENT" == pull_request ]]; then
  [[ "$CHECK" == failure ]] || exit 0
  topic=vps-info-ci
  job="PR #$PR_NUMBER 검사"
  if [[ "$CHECK" != success ]]; then stage=check; fi
  summary="$PR_TITLE"
  details="$PR_AUTHOR · $HEAD_REF → $BASE_REF"
  link=$PR_URL
else
  if [[ "$CHECK" == success && "$IMAGE" == skipped && "$DEPLOY" == skipped ]]; then exit 0; fi
  topic=vps-info-deploy
  job='배포'
  if [[ "$CHECK" != success ]]; then
    stage=check
  elif [[ "$IMAGE" != success ]]; then
    stage=image
  elif [[ "$DEPLOY" != success ]]; then
    stage=deploy
  fi
  summary="${COMMIT_MESSAGE:-}"
  summary="${summary%%$'\n'*}"
  summary="${summary%$'\r'}"
  summary="${summary:-수동 재배포}"
  details="${GITHUB_SHA::7} · $ACTOR · main"
  if [[ -n "${TARGETS:-}" ]]; then details+=$'\n'"대상 · $TARGETS"; fi
  if [[ "${STARTED:-}" =~ ^[0-9]+$ ]]; then
    elapsed=$(( $(date +%s) - STARTED ))
    details+=" · $((elapsed / 60))분 $((elapsed % 60))초"
  fi
  link=$COMMIT_URL
fi

priority=3
result=성공
if [[ -n "$stage" ]]; then
  priority=5
  result=실패
  summary="실패 단계: $stage · $summary"
fi

jq -cn --arg topic "$topic" --arg title "$job $result · vps-info" --arg click "$RUN_URL" \
  --argjson priority "$priority" --arg summary "$summary" --arg details "$details" --arg link "$link" \
  '{topic:$topic, title:$title, click:$click, priority:$priority,
    message:"\($summary[:600])\n\($details[:300])\n\($link)"}' |
  curl -fsS --max-time 10 -H @<(printf 'Authorization: Bearer %s\n' "$NTFY_TOKEN") \
    -H 'Content-Type: application/json' --data-binary @- "${NTFY_URL%/}/" >/dev/null ||
  echo '[notify] 알림 전송 실패(결과에는 영향 없음)'
