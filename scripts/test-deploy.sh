#!/usr/bin/env bash
# 실제 Compose/Bake 설정을 검사한 뒤 임시 main 이력에서 Docker·SSH·SOPS 없이 배포를 재현한다.
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

IMAGE_TAG=release APP_IMAGE_TAG=web docker compose -f compose.yml config --images > "$work/images"
grep -Fxq 'ghcr.io/kanggihoo/vps-info:web-app' "$work/images"
grep -Fxq 'ghcr.io/kanggihoo/vps-info:release-collector' "$work/images"
IMAGE_TAG=release TARGETS='app collector' ./scripts/build-images.sh --print | jq -e '
  (.target | keys == ["app","collector"]) and
  (.target.app.tags == ["ghcr.io/kanggihoo/vps-info:release-app"]) and
  (.target.collector."cache-to"[0].ref | endswith(":buildcache-collector"))' >/dev/null

mkdir -p "$work/source/scripts" "$work/bin"
cp scripts/deploy-plan.sh "$work/source/scripts/"
sed "s|/tmp/vps-deploy.lock|$work/lock|" scripts/deploy.sh > "$work/source/scripts/deploy.sh"
chmod +x "$work/source/scripts/deploy.sh"
cd "$work/source"
git init -q -b main
git config user.name test
git config user.email test@example.invalid
commit() {
  mkdir -p "$(dirname "$1")"
  echo change >> "$1"
  git add .
  git commit -qm fixture
  git rev-parse HEAD
}
initial=$(commit README.md)
web=$(commit apps/web/src/index.css)
worker=$(commit apps/backend/src/collector/main.ts)
schema=$(commit apps/backend/drizzle/0001.sql)
chat=$(commit apps/llm/src/main.ts)
git clone -q . "$work/vps"
cd "$work/vps"
git checkout -q --detach "$initial"
echo "IMAGE_TAG=$initial" > .env

export PATH="$work/bin:$PATH" log="$work/log"
cat > "$work/bin/flock" <<'MOCK'
#!/usr/bin/env bash
[[ $1 == -w ]]
MOCK
cat > "$work/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -eu
case "$1" in
  run) echo 'FIXTURE=only-in-env' ;;
  images) exit 0 ;;
  compose)
    [[ $2 == --env-file && -s "$3" ]]
    shift 3
    echo "$*" >> "$log"
    if [[ $1 == "${fail_at:-}" ]]; then exit 1; fi ;;
  *) exit 2 ;;
esac
MOCK
cat > scripts/erd.sh <<'MOCK'
#!/usr/bin/env bash
echo erd >> "$log"
MOCK
chmod +x "$work/bin/"* scripts/erd.sh
deploy() {
  : > "$log"
  SSH_ORIGINAL_COMMAND="$1" ./scripts/deploy.sh
}
verify_tags() {
  grep -Fxq "IMAGE_TAG=$1" .env
  grep -Fxq "MIGRATE_IMAGE_TAG=$2" .env
  grep -Fxq "APP_IMAGE_TAG=$3" .env
  grep -Fxq "COLLECTOR_IMAGE_TAG=$4" .env
  grep -Fxq "LLM_IMAGE_TAG=$5" .env
  [[ $(cat ".git/vps-info-releases/$1") == "$2 $3 $4 $5" ]]
}
# 커맨드 형식과 기준 SHA를 확인하기 전에는 checkout이나 컨테이너 변경이 없어야 한다.
for invalid in "$web base=$worker" "$web app" "$web base=$initial extra" "$web"$'\n'"erd" "0000000000000000000000000000000000000000"; do
  if deploy "$invalid" 2>/dev/null; then exit 1; fi
  [[ ! -s "$log" && $(git rev-parse HEAD) == "$initial" ]]
done
deploy "$web base=$initial"
verify_tags "$web" "$initial" "$web" "$initial" "$initial"
grep -Fxq 'pull --quiet app' "$log"
grep -Fxq 'up -d --no-deps --no-build --wait --wait-timeout 180 app' "$log"
cp .env "$work/valid"
grep -v '^APP_IMAGE_TAG=' "$work/valid" > .env
if deploy "$worker base=$web"; then exit 1; fi
[[ ! -s "$log" && $(git rev-parse HEAD) == "$web" ]]
cp "$work/valid" .env
deploy "$worker base=$web"
verify_tags "$worker" "$initial" "$web" "$worker" "$initial"
grep -Fxq 'pull --quiet collector' "$log"
deploy "$schema base=$worker"
verify_tags "$schema" "$schema" "$schema" "$schema" "$initial"
grep -Fxq 'up -d --no-build --wait --wait-timeout 180 migrate app collector' "$log"
grep -Fxq erd "$log"
if fail_at=up deploy "$chat base=$schema"; then exit 1; fi
verify_tags "$schema" "$schema" "$schema" "$schema" "$initial"
[[ ! -f .git/vps-info-releases/$chat && -f .git/vps-info-releases/pending ]]
if deploy "$chat base=$schema"; then exit 1; fi
deploy "$chat erd"
verify_tags "$chat" "$chat" "$chat" "$chat" "$chat"
[[ ! -f .git/vps-info-releases/pending ]]
grep -Fxq erd "$log"
./scripts/deploy.sh "$worker"
verify_tags "$worker" "$initial" "$web" "$worker" "$initial"
echo '이전 전체 배포 호환, 부분 배포, 실패 복구, 롤백 확인'
