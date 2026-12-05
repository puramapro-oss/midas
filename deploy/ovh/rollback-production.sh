#!/usr/bin/env bash
set -euo pipefail

readonly MIDAS_ROOT=/opt/purama/apps/midas
readonly RELEASE_ROOT="${MIDAS_ROLLBACK_ROOT:-}"
readonly IMAGE_TAG="${MIDAS_ROLLBACK_IMAGE_TAG:-}"

if [[ -z "$RELEASE_ROOT" || "$RELEASE_ROOT" != "$MIDAS_ROOT/releases/"* ]]; then
  printf 'ROLLBACK_REFUSED invalid MIDAS_ROLLBACK_ROOT\n' >&2
  exit 1
fi
if [[ -z "$IMAGE_TAG" || ! "$IMAGE_TAG" =~ ^[0-9a-f]{7,64}$ ]]; then
  printf 'ROLLBACK_REFUSED invalid MIDAS_ROLLBACK_IMAGE_TAG\n' >&2
  exit 1
fi
if [[ ! -f "$RELEASE_ROOT/source/deploy/ovh/compose.yaml" ]]; then
  printf 'ROLLBACK_REFUSED missing immutable release\n' >&2
  exit 1
fi

export MIDAS_DEPLOY_ROOT="$RELEASE_ROOT"
export MIDAS_IMAGE_TAG="$IMAGE_TAG"
export LIVE_TRADING_ENABLED=false

docker compose \
  --env-file /opt/purama/apps/midas/runtime/.env \
  -f "$RELEASE_ROOT/source/deploy/ovh/compose.yaml" \
  config --quiet
confirm_worker_absent() {
  local worker="$1" remaining
  if ! remaining="$(docker container ls --all --filter "name=^/${worker}$" --format '{{.Names}}')"; then
    printf 'ROLLBACK_REFUSED cannot verify removal of %s\n' "$worker" >&2
    return 1
  fi
  if [[ -n "$remaining" ]]; then
    printf 'ROLLBACK_REFUSED obsolete worker still present: %s\n' "$worker" >&2
    return 1
  fi
}

services=(app watchdog)
if ! service_names="$(docker compose \
  --env-file /opt/purama/apps/midas/runtime/.env \
  -f "$RELEASE_ROOT/source/deploy/ovh/compose.yaml" \
  config --services)"; then
  printf 'ROLLBACK_REFUSED cannot enumerate release services\n' >&2
  exit 1
fi
service_list=$'\n'"$service_names"$'\n'
for required_service in app watchdog; do
  if [[ "$service_list" != *$'\n'"$required_service"$'\n'* ]]; then
    printf 'ROLLBACK_REFUSED missing required service: %s\n' "$required_service" >&2
    exit 1
  fi
done
if [[ "$service_list" == *$'\nlive-worker\n'* ]]; then
  services+=(live-worker)
else
  docker rm -f purama-midas-live-worker >/dev/null 2>&1 || confirm_worker_absent purama-midas-live-worker
fi
if [[ "$service_list" == *$'\nanalysis-worker\n'* ]]; then
  services+=(analysis-worker)
else
  docker rm -f purama-midas-analysis-worker >/dev/null 2>&1 || confirm_worker_absent purama-midas-analysis-worker
fi
docker compose \
  --env-file /opt/purama/apps/midas/runtime/.env \
  -f "$RELEASE_ROOT/source/deploy/ovh/compose.yaml" \
  up -d --no-build --no-deps "${services[@]}"

deadline=$((SECONDS + 180))
wait_healthy() {
  local name="$1" state
  while state="$(docker inspect --format '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$name")"; do
    case "$state" in
      'running healthy') return 0 ;;
      'running starting') if (( SECONDS < deadline )); then sleep 2; continue; fi ;;
    esac
    break
  done
  printf 'ROLLBACK_REFUSED health check failed for %s\n' "$name" >&2
  return 1
}

wait_healthy purama-midas
wait_healthy purama-midas-watchdog
if [[ " ${services[*]} " == *" live-worker "* ]]; then
  wait_healthy purama-midas-live-worker
fi
if [[ " ${services[*]} " == *" analysis-worker "* ]]; then
  wait_healthy purama-midas-analysis-worker
fi
printf 'ROLLBACK_OK sha=%s live=false\n' "$IMAGE_TAG"
