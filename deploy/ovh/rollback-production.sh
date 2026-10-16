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
services=(app watchdog)
if docker compose \
  --env-file /opt/purama/apps/midas/runtime/.env \
  -f "$RELEASE_ROOT/source/deploy/ovh/compose.yaml" \
  config --services | grep -qx live-worker; then
  services+=(live-worker)
else
  docker rm -f purama-midas-live-worker >/dev/null 2>&1 || true
fi
if docker compose \
  --env-file /opt/purama/apps/midas/runtime/.env \
  -f "$RELEASE_ROOT/source/deploy/ovh/compose.yaml" \
  config --services | grep -qx analysis-worker; then
  services+=(analysis-worker)
else
  docker rm -f purama-midas-analysis-worker >/dev/null 2>&1 || true
fi
docker compose \
  --env-file /opt/purama/apps/midas/runtime/.env \
  -f "$RELEASE_ROOT/source/deploy/ovh/compose.yaml" \
  up -d --no-build --no-deps "${services[@]}"

docker inspect --format '{{.State.Health.Status}}' purama-midas | grep -qx healthy
if [[ " ${services[*]} " == *" live-worker "* ]]; then
  docker inspect --format '{{.State.Health.Status}}' purama-midas-live-worker | grep -qx healthy
fi
if [[ " ${services[*]} " == *" analysis-worker "* ]]; then
  docker inspect --format '{{.State.Health.Status}}' purama-midas-analysis-worker | grep -qx healthy
fi
printf 'ROLLBACK_OK sha=%s live=false\n' "$IMAGE_TAG"
