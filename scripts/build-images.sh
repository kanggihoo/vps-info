#!/usr/bin/env bash
# CI와 로컬 검증에 같은 Bake 입력을 쓴다. 한 서비스의 캐시 갱신이 다른 서비스의 캐시를 덮지 않는다.
set -euo pipefail
[[ $# == 1 && ( $1 == --push || $1 == --print ) ]] || exit 2
: "${IMAGE_TAG:?}" "${TARGETS:?}"
unset APP_IMAGE_TAG COLLECTOR_IMAGE_TAG LLM_IMAGE_TAG MIGRATE_IMAGE_TAG
read -r -a services <<< "$TARGETS"
options=(--set "*.labels.org.opencontainers.image.source=https://github.com/${GITHUB_REPOSITORY:-kanggihoo/vps-info}")
for service in "${services[@]}"; do
  case "$service" in app|collector|llm|migrate) ;; *) exit 2 ;; esac
  cache="type=registry,ref=ghcr.io/kanggihoo/vps-info:buildcache-$service"
  options+=(--set "$service.cache-from=$cache" --set "$service.cache-to=$cache,mode=max,ignore-error=true")
done
docker buildx bake -f compose.yml "$1" "${options[@]}" "${services[@]}"
