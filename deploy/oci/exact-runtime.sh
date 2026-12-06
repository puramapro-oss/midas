#!/bin/bash
# Load an archive whose config bytes are the published derived config.
# A Docker id that differs is recorded and is not treated as digest 3fafd370.
set -euo pipefail

NAME="${MIDAS_OCI_CONTAINER_NAME:-}"
RECEIPT="${MIDAS_OCI_RECEIPT:-}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
TAG="midas-oci-exact:${NAME}"

if ! printf '%s' "$NAME" | grep -Eq '^midas-oci-exact-[A-Za-z0-9._-]{1,80}$'; then
  printf '%s\n' 'REFUSED_CONTAINER_NAME'
  exit 2
fi
if [ -z "$RECEIPT" ] || printf '%s' "$RECEIPT" | grep -Eq 'purama-midas|6356c2b9'; then
  printf '%s\n' 'REFUSED_RECEIPT_PATH'
  exit 2
fi
case "$TAG" in
  *purama-midas*|*6356c2b9*) printf '%s\n' 'PRODUCTION_IMAGE_SELECTED'; exit 2 ;;
esac

WORK=""
cleanup() {
  if [ -n "$WORK" ]; then
    rm -rf "$WORK"
  fi
}
trap cleanup EXIT

if [ -n "${MIDAS_OCI_EXACT_ARCHIVE:-}" ]; then
  ARCHIVE="$MIDAS_OCI_EXACT_ARCHIVE"
else
  WORK="$(mktemp -d)"
  ARCHIVE="$WORK/image.tar"
  node "$ROOT/deploy/oci/exact-archive.mjs" "$ARCHIVE" "$TAG"
fi
if [ ! -s "$ARCHIVE" ]; then
  printf '%s\n' 'EXACT_ARCHIVE_MISSING'
  exit 1
fi
if ! docker load -i "$ARCHIVE" --platform linux/amd64 >/dev/null; then
  docker load -i "$ARCHIVE" >/dev/null
fi
export MIDAS_OCI_EXACT_IMAGE="$TAG"
bash "$ROOT/deploy/oci/candidate-runtime.sh"
