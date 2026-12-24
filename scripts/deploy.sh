#!/usr/bin/env bash
# VPS의 SSH forced command. 전체 배포는 <sha> [erd], 부분 배포는 <sha> base=<직전 배포 sha>.
# 로컬에서 scripts/deploy.sh <배포했던 sha>를 실행하면 해당 서비스 조합으로 롤백한다.
# checkout으로 이 파일이 바뀌어도 시작할 때 읽은 버전으로 끝까지 실행한다.
{
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
command_line=${SSH_ORIGINAL_COMMAND-$*}
if [[ ! "$command_line" =~ ^([0-9a-f]{40})(\ (erd|base=([0-9a-f]{40})))?$ ]]; then
    echo 'usage: deploy.sh <40자 commit sha> [erd|base=<40자 sha>]' >&2
    exit 2
fi
sha=${BASH_REMATCH[1]}
mode=${BASH_REMATCH[3]:-}
base=${BASH_REMATCH[4]:-}

# vps-infra와 같은 lock으로 checkout, pull, 컨테이너 전환과 성공 기록을 직렬화한다.
exec 9>/tmp/vps-deploy.lock
flock -w 900 9 || { echo "[deploy] 다른 배포가 15분 넘게 끝나지 않는다" >&2; exit 1; }
previous=$(git rev-parse HEAD)
last_success=$previous
if [[ -f .env ]]; then
    recorded=$(sed -nE 's/^IMAGE_TAG=([0-9a-f]{40})$/\1/p' .env)
    if [[ "$recorded" =~ ^[0-9a-f]{40}$ ]]; then last_success=$recorded; fi
fi
git fetch --quiet origin main
if ! git merge-base --is-ancestor "$sha" origin/main; then
    echo "[deploy] $sha 는 origin/main 이력에 없다" >&2
    exit 1
fi

# 서비스 순서대로 네 SHA만 보존한다. .env의 비밀값은 배포 이력에 복사하지 않는다.
releases=$(git rev-parse --git-path vps-info-releases)
mkdir -p "$releases"
services=(migrate app collector llm)
keys=(MIGRATE_IMAGE_TAG APP_IMAGE_TAG COLLECTOR_IMAGE_TAG LLM_IMAGE_TAG)
targets="${services[*]}"
tags=("$sha" "$sha" "$sha" "$sha")
read_release() {
    local release=$1 tag
    if [[ -f "$releases/$release" ]]; then
        read -r -a tags < "$releases/$release"
        [[ ${#tags[@]} == 4 ]] || exit 1
        for tag in "${tags[@]}"; do [[ "$tag" =~ ^[0-9a-f]{40}$ ]] || exit 1; done
    else
        # 서비스별 배포 도입 전에는 모든 서비스가 같은 태그를 사용했다.
        tags=("$release" "$release" "$release" "$release")
    fi
}
if [[ -n "$base" ]]; then
    # Actions와 VPS 모두 같은 이력에서 서비스를 계산한다. 임의의 서비스명이나 태그 목록을 받지 않는다.
    if [[ "$previous" != "$base" || "${recorded:-}" != "$base" || -e "$releases/pending" ]]; then
        echo '[deploy] VPS 배포 기준이 다릅니다. main 전체 재배포가 필요합니다.' >&2
        exit 1
    fi
    source ./scripts/deploy-plan.sh
    targets=$(deployment_targets "$base" "$sha")
    [[ -n "$targets" && "$targets" != "$all_targets" ]] || exit 2
    read_release "$base"
    if [[ -f "$releases/$base" ]] || grep -Eq '^(APP|COLLECTOR|LLM|MIGRATE)_IMAGE_TAG=' .env; then
        for i in "${!services[@]}"; do
            if ! grep -Fxq "${keys[i]}=${tags[i]}" .env; then
                echo '[deploy] 서비스 태그 기록 불일치. main 전체 재배포가 필요합니다.' >&2
                exit 1
            fi
        done
    fi
    for i in "${!services[@]}"; do
        if [[ " $targets " == *" ${services[i]} "* ]]; then tags[i]=$sha; fi
    done
elif [[ -z "${SSH_ORIGINAL_COMMAND+x}" ]]; then
    read_release "$sha"
fi
read -r -a selected <<< "$targets"
echo "[deploy] $sha · $targets"

# 실패 시 직전 .env를 유지한다. 다음 부분 배포는 전체 복구가 성공할 때까지 차단한다.
tmp=$(mktemp .env.XXXXXX)
trap 'rm -f "$tmp"' EXIT
git checkout --quiet --detach "$sha"
docker run --rm --network none \
    -v "$HOME/.config/sops/age/keys.txt:/age/keys.txt:ro" -e SOPS_AGE_KEY_FILE=/age/keys.txt \
    -v "$PWD/secrets:/secrets:ro" \
    ghcr.io/getsops/sops:v3.13.3-alpine decrypt /secrets/env.prod.sops.env > "$tmp"
unset IMAGE_TAG MIGRATE_IMAGE_TAG APP_IMAGE_TAG COLLECTOR_IMAGE_TAG LLM_IMAGE_TAG
printf '\nIMAGE_TAG=%s\n' "$sha" >> "$tmp"
for i in "${!keys[@]}"; do printf '%s=%s\n' "${keys[i]}" "${tags[i]}" >> "$tmp"; done

docker compose --env-file "$tmp" pull --quiet "${selected[@]}"
touch "$releases/pending"
# DB 변경은 compose의 service_completed_successfully 조건을 유지한다.
# 다른 배포는 app이나 collector를 올릴 때 기존 migrate를 다시 시작하지 않는다.
if [[ " $targets " == *' migrate '* ]]; then
    docker compose --env-file "$tmp" up -d --no-build --wait --wait-timeout 180 "${selected[@]}"
else
    docker compose --env-file "$tmp" up -d --no-deps --no-build --wait --wait-timeout 180 "${selected[@]}"
fi
docker compose --env-file "$tmp" ps -a
printf '%s\n' "${tags[*]}" > "$releases/$sha.tmp"
mv "$releases/$sha.tmp" "$releases/$sha"
mv "$tmp" .env

# 태그가 서로 달라도 현재 릴리스의 이미지는 모두 보존한다.
docker images ghcr.io/kanggihoo/vps-info --format '{{.Repository}}:{{.Tag}}' \
    | grep -Ev ":(${tags[0]}-migrate|${tags[1]}-app|${tags[2]}-collector|${tags[3]}-llm)$" \
    | xargs -r docker rmi >/dev/null 2>&1 || true

if [[ "$mode" == erd ]] || ! git diff --quiet "$last_success" "$sha" -- apps/backend/drizzle; then
    ./scripts/erd.sh || echo "::warning title=ERD::ERD를 만들지 못했다(배포는 성공). deploy.sh <sha> erd 로 다시 만든다."
fi
rm -f "$releases/pending"
echo "[deploy] done $sha"
exit 0
}
