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
docker compose \
  --env-file /opt/purama/apps/midas/runtime/.env \
  -f "$RELEASE_ROOT/source/deploy/ovh/compose.yaml" \
  up -d --no-build --no-deps app watchdog

docker inspect --format '{{.State.Health.Status}}' purama-midas | grep -qx healthy
printf 'ROLLBACK_OK sha=%s live=false\n' "$IMAGE_TAG"
