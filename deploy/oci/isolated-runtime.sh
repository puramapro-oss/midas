#!/bin/bash
# Qualify the public parent image on an isolated runner.
# Does not import, start, or remove the OVH image purama-midas:6356c2b9…
# A healthy parent is PARTIEL: its digest is not the derived manifest 3fafd370.
set -euo pipefail

NAME="${MIDAS_OCI_CONTAINER_NAME:-}"
RECEIPT="${MIDAS_OCI_RECEIPT:-}"
PARENT="sha256:caae3d066f437332d593011e3e7ecf78ab005ce9b89378efd53f97f0410563ad"
DERIVED="sha256:3fafd370a91dae8c1613f507df8b32293d13eeeb25c804f41b62035bb3e20e2e"
IMAGE="supabase/postgres@${PARENT}"
PRODUCTION="purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825"

if ! printf '%s' "$NAME" | grep -Eq '^midas-oci-qualify-[A-Za-z0-9._-]{1,80}$'; then
  printf '%s\n' 'REFUSED_CONTAINER_NAME'
  exit 2
fi
if [ -z "$RECEIPT" ] || printf '%s' "$RECEIPT" | grep -Eq 'purama-midas|6356c2b9'; then
  printf '%s\n' 'REFUSED_RECEIPT_PATH'
  exit 2
fi

while IFS= read -r existing; do
  [ -z "$existing" ] && continue
  if [ "$existing" != "$NAME" ]; then
    case "$existing" in
      *purama*|*ovh*|*supabase*|*midas*)
        printf '%s\n' 'FOREIGN_CONTAINER'
        exit 2
        ;;
    esac
  fi
done <<EOF
$(docker ps -a --format '{{.Names}}')
EOF

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker pull "$IMAGE" >/dev/null
docker run -d --pull never --name "$NAME" --network none \
  -e POSTGRES_PASSWORD=synthetic-isolated-not-a-credential \
  "$IMAGE" >/dev/null

ready=0
attempt=0
while [ "$attempt" -lt 90 ]; do
  if docker exec "$NAME" pg_isready -q; then
    ready=1
    break
  fi
  attempt=$((attempt + 1))
  sleep 2
done

mode="$(docker exec "$NAME" stat -c %a /nix/store 2>/dev/null || printf '%s' 'unavailable')"
# Upstream digest caae3d06 stores /nix/store as 1775. Mode 1755 is only the derived layer.
digests="$(docker image inspect --format '{{json .RepoDigests}}' "$IMAGE" 2>/dev/null || printf '%s' '[]')"
case "$digests" in
  *"$DERIVED"*) printf '%s\n' 'UNEXPECTED_DERIVED_DIGEST'; exit 1 ;;
  *6356c2b9*) printf '%s\n' 'PRODUCTION_IMAGE_SELECTED'; exit 1 ;;
esac

status='PARTIEL_PARENT_NOT_HEALTHY'
if [ "$ready" -eq 1 ]; then
  status='PARTIEL_PARENT_RUNTIME'
fi
case "$mode" in
  1775|unavailable) ;;
  *)
    status='PARENT_MODE_UNEXPECTED'
    ;;
esac

mkdir -p "$(dirname "$RECEIPT")"
cat > "$RECEIPT" <<EOF
{"status":"$status","image":"supabase/postgres@$PARENT","derivedManifest":"$DERIVED","derivedMatched":false,"derivedMatchedReason":"PARENT_PULL_IS_NOT_DIGEST_3fafd370","nixStoreMode":"$mode","productionImageUntouched":"$PRODUCTION","migrations":"NOT_RUN","network":"none","containerRemovedOnExit":true,"satya":false}
EOF
printf '%s\n' "$status"
if [ "$status" = 'PARENT_MODE_UNEXPECTED' ]; then
  exit 1
fi
exit 0
