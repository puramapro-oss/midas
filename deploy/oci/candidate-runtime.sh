#!/bin/bash
# Start a local image that extracts the published 1536-byte nix/store layer
# onto the public parent. docker build is not digest 3fafd370.
# The exact loader is that digest only when inspect shows it.
set -euo pipefail

NAME="${MIDAS_OCI_CONTAINER_NAME:-}"
RECEIPT="${MIDAS_OCI_RECEIPT:-}"
PARENT="sha256:caae3d066f437332d593011e3e7ecf78ab005ce9b89378efd53f97f0410563ad"
DERIVED="sha256:3fafd370a91dae8c1613f507df8b32293d13eeeb25c804f41b62035bb3e20e2e"
IMAGE="supabase/postgres@${PARENT}"
PRODUCTION="purama-midas:6356c2b9478bc730523c72c98f6a9f53a164e825"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

if ! printf '%s' "$NAME" | grep -Eq '^midas-oci-(candidate|exact)-[A-Za-z0-9._-]{1,80}$'; then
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
  if [ -n "${WORK:-}" ]; then
    rm -rf "$WORK"
  fi
  if [ -n "${baseline:-}" ]; then
    rm -f "$baseline"
  fi
}
trap cleanup EXIT

isolated_rollback='NOT_RUN'
restore_public_schema() {
  local sql="SELECT count(*) FROM pg_tables WHERE schemaname = 'public'"
  local source_count probe_count
  source_count="$(docker exec "$NAME" psql -U postgres -d postgres -At -c "$sql" 2>/dev/null || true)"
  source_count="$(printf '%s' "$source_count" | tr -d '[:space:]')"
  if ! printf '%s' "$source_count" | grep -Eq '^[1-9][0-9]*$'; then
    printf '%s\n' 'CANDIDATE_RESTORE_FAILED'
    return 1
  fi
  # psql command tags go to stdout. The caller captures this function, so
  # those tags must not mix with SCHEMA_RESTORED. Errors stay on stderr.
  # Two image workers stay connected to postgres, so it cannot be a template.
  # The probe is an empty database. Public objects reference auth and midas,
  # so the dump includes extensions, auth, midas, and public.
  # postgres cannot read every auth table. supabase_admin is used when the
  # local socket accepts it. The password stays in the container environment.
  if ! docker exec "$NAME" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c 'CREATE DATABASE midas_restore_probe;' >/dev/null; then
    printf '%s\n' 'CANDIDATE_RESTORE_FAILED'
    return 1
  fi
  if ! docker exec "$NAME" psql -U postgres -d midas_restore_probe -v ON_ERROR_STOP=1 -c 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;' >/dev/null; then
    docker exec "$NAME" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c 'DROP DATABASE IF EXISTS midas_restore_probe WITH (FORCE)' >/dev/null 2>&1 || true
    printf '%s\n' 'CANDIDATE_RESTORE_FAILED'
    return 1
  fi
  # --clean puts DROP POLICY before any table exists in the empty probe.
  # DROP POLICY IF EXISTS still errors when the relation is absent.
  # The fresh schema is created above, so the dump must not create it again.
  if ! docker exec "$NAME" bash -c 'set -euo pipefail; export PGPASSWORD="${POSTGRES_PASSWORD:-}"; user=postgres; if psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -c "SELECT 1" >/dev/null 2>&1; then user=supabase_admin; fi; exec pg_dump -U "$user" -d postgres --schema-only --schema=extensions --schema=auth --schema=midas --schema=public --no-owner --no-acl' \
      | sed '/^CREATE SCHEMA public;$/d' \
      | docker exec -i "$NAME" bash -c 'set -euo pipefail; export PGPASSWORD="${POSTGRES_PASSWORD:-}"; user=postgres; if psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -c "SELECT 1" >/dev/null 2>&1; then user=supabase_admin; fi; exec psql -U "$user" -d midas_restore_probe -v ON_ERROR_STOP=1 -f -' >/dev/null; then
    docker exec "$NAME" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c 'DROP DATABASE IF EXISTS midas_restore_probe WITH (FORCE)' >/dev/null 2>&1 || true
    printf '%s\n' 'CANDIDATE_RESTORE_FAILED'
    return 1
  fi
  probe_count="$(docker exec "$NAME" psql -U postgres -d midas_restore_probe -At -c "$sql" 2>/dev/null || true)"
  probe_count="$(printf '%s' "$probe_count" | tr -d '[:space:]')"
  if ! docker exec "$NAME" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c 'DROP DATABASE IF EXISTS midas_restore_probe WITH (FORCE)' >/dev/null; then
    printf '%s\n' 'CANDIDATE_RESTORE_FAILED'
    return 1
  fi
  if [ "$source_count" != "$probe_count" ]; then
    printf '%s\n' 'CANDIDATE_RESTORE_FAILED'
    return 1
  fi
  printf '%s\n' "SCHEMA_RESTORED:${source_count}"
}

EXACT_CONFIG='sha256:4e45305de8dcfd0e7f26dfd2dacb25c00200747fb1515bd11437ef5b106d2680'
derived_matched=false
derived_reason='DOCKER_BUILD_DOES_NOT_REPRODUCE_4e45305d'
BUILT="midas-oci-candidate-local:${NAME}"
if [ -n "${MIDAS_OCI_EXACT_IMAGE:-}" ]; then
  case "$MIDAS_OCI_EXACT_IMAGE" in
    *purama-midas*|*6356c2b9*) printf '%s\n' 'PRODUCTION_IMAGE_SELECTED'; exit 2 ;;
  esac
  inspect_file="$(mktemp)"
  match_file="$(mktemp)"
  docker image inspect "$MIDAS_OCI_EXACT_IMAGE" > "$inspect_file"
  node "$ROOT/deploy/oci/exact-image-match.mjs" "$inspect_file" "$match_file"
  rm -f "$inspect_file"
  MATCHED=false
  REASON='INSPECT_ID_DIFFERS_FROM_4e45305d'
  observed='UNAVAILABLE'
  while IFS='=' read -r key value; do
    case "$key" in
      MATCHED) case "$value" in true|false) MATCHED="$value" ;; esac ;;
      REASON)
        case "$value" in
          INSPECT_ID_EQUALS_4e45305d|INSPECT_ID_EQUALS_3fafd370|INSPECT_CONTAINS_3fafd370_AND_4e45305d|INSPECT_ID_DIFFERS_FROM_4e45305d)
            REASON="$value"
            ;;
        esac
        ;;
      OBSERVED)
        if printf '%s' "$value" | grep -Eq '^sha256:[0-9a-f]{64}$'; then
          observed="$value"
        fi
        ;;
    esac
  done < "$match_file"
  rm -f "$match_file"
  if [ "$MATCHED" != "true" ]; then
    status='EXACT_CONFIG_NOT_LOADED'
    mkdir -p "$(dirname "$RECEIPT")"
    cat > "$RECEIPT" <<EOF
{"status":"$status","image":"$MIDAS_OCI_EXACT_IMAGE","parentImage":"supabase/postgres@$PARENT","derivedManifest":"$DERIVED","derivedMatched":false,"derivedMatchedReason":"$REASON","observedId":"$observed","nixStoreMode":"NOT_RUN","productionImageUntouched":"$PRODUCTION","migrations":"NOT_RUN","isolatedRollback":"$isolated_rollback","network":"none","containerRemovedOnExit":true,"satya":false}
EOF
    printf '%s\n' "$status"
    exit 0
  fi
  BUILT="$MIDAS_OCI_EXACT_IMAGE"
  # Mode 1775 remains the parent defect. Mode 1755 is the added layer.
  # A later mode failure stays in nixStoreMode and does not qualify the image.
  derived_matched=true
  derived_reason="$REASON"
else
docker pull "$IMAGE" >/dev/null
WORK="$(mktemp -d)"
node "$ROOT/deploy/oci/write-layer.mjs" "$WORK/nix-store-layer.tar"
cat > "$WORK/Dockerfile" <<EOF
FROM supabase/postgres@${PARENT}
USER 0
COPY nix-store-layer.tar /tmp/nix-store-layer.tar
RUN tar -xf /tmp/nix-store-layer.tar -C / && rm -f /tmp/nix-store-layer.tar
EOF
docker build -t "$BUILT" --pull=false -f "$WORK/Dockerfile" "$WORK" >/dev/null
fi
docker run -d --pull never --name "$NAME" --network none \
  -e POSTGRES_PASSWORD=synthetic-isolated-not-a-credential \
  "$BUILT" >/dev/null

ready=0
attempt=0
while [ "$attempt" -lt 90 ]; do
  # Init accepts the local socket, then shuts that server down. TCP comes up
  # only after "ready for start up", so a socket check migrates too early.
  if docker exec "$NAME" pg_isready -q -h 127.0.0.1; then
    ready=1
    break
  fi
  attempt=$((attempt + 1))
  sleep 2
done

mode="$(docker exec "$NAME" stat -c %a /nix/store 2>/dev/null || printf '%s' 'unavailable')"
digests="$(docker image inspect --format '{{json .RepoDigests}}' "$BUILT" 2>/dev/null || printf '%s' '[]')"
if [ "$derived_matched" != "true" ]; then
  case "$digests" in
    *"$DERIVED"*) printf '%s\n' 'UNEXPECTED_DERIVED_DIGEST'; exit 1 ;;
  esac
fi
case "$digests" in
  *6356c2b9*) printf '%s\n' 'PRODUCTION_IMAGE_SELECTED'; exit 1 ;;
esac

status='CANDIDATE_LAYER_NOT_HEALTHY'
code=1
migrations='NOT_RUN'
if [ "$ready" -eq 1 ] && [ "$mode" = "1755" ]; then
  status='CANDIDATE_LAYER_RUNTIME_PARTIEL'
  code=0
  shopt -s nullglob
  # Legacy SQL creates tables that later supabase migrations call. It needs
  # midas.profiles from the early supabase files, so it runs between the two.
  files=()
  for file in "$ROOT"/supabase/migrations/*.sql; do
    if [[ "$(basename "$file")" < "20261013010000_authenticated_permissions.sql" ]]; then
      files+=("$file")
    fi
  done
  for file in "$ROOT"/migrations/*.sql; do
    files+=("$file")
  done
  baseline="$(mktemp)"
  node "$ROOT/deploy/oci/schema-baseline.mjs" > "$baseline"
  files+=("$baseline")
  for file in "$ROOT"/supabase/migrations/*.sql; do
    if [[ ! "$(basename "$file")" < "20261013010000_authenticated_permissions.sql" ]]; then
      files+=("$file")
    fi
  done
  applied=0
  failed_file=''
  if [ "${#files[@]}" -eq 0 ]; then
    status='CANDIDATE_MIGRATIONS_FAILED'
    code=1
    migrations='FAILED_ISOLATED:NO_FILES'
  else
    for file in "${files[@]}"; do
      label="$(basename "$file")"
      if [ "$file" = "$baseline" ]; then
        label='schema.sql#wallets'
      fi
      printf '%s\n' "MIGRATE:${label}" >&2
      if ! docker exec -i "$NAME" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < "$file"; then
        failed_file="$label"
        break
      fi
      applied=$((applied + 1))
    done
    if [ -n "$failed_file" ]; then
      status='CANDIDATE_MIGRATIONS_FAILED'
      code=1
      migrations="FAILED_ISOLATED:${failed_file}"
    else
      status='CANDIDATE_MIGRATIONS_APPLIED_PARTIEL'
      migrations="APPLIED_ISOLATED:${applied}"
      if ! isolated_rollback="$(restore_public_schema)"; then
        status='CANDIDATE_RESTORE_FAILED'
        code=1
        case "$isolated_rollback" in
          CANDIDATE_RESTORE_FAILED) ;;
          *) isolated_rollback='CANDIDATE_RESTORE_FAILED' ;;
        esac
      fi
    fi
  fi
elif [ "$ready" -eq 1 ]; then
  status='CANDIDATE_LAYER_NOT_APPLIED'
fi
if ! printf '%s' "$isolated_rollback" | grep -Eq '^(NOT_RUN|CANDIDATE_RESTORE_FAILED|SCHEMA_RESTORED:[1-9][0-9]*)$'; then
  isolated_rollback='CANDIDATE_RESTORE_FAILED'
  status='CANDIDATE_RESTORE_FAILED'
  code=1
fi

mkdir -p "$(dirname "$RECEIPT")"
cat > "$RECEIPT" <<EOF
{"status":"$status","image":"$BUILT","parentImage":"supabase/postgres@$PARENT","derivedManifest":"$DERIVED","derivedMatched":$derived_matched,"derivedMatchedReason":"$derived_reason","nixStoreMode":"$mode","productionImageUntouched":"$PRODUCTION","migrations":"$migrations","isolatedRollback":"$isolated_rollback","network":"none","containerRemovedOnExit":true,"satya":false}
EOF
printf '%s\n' "$status"
exit "$code"
