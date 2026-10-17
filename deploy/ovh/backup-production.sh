#!/usr/bin/env bash
set -euo pipefail

readonly MIDAS_ROOT=/opt/purama/apps/midas
readonly BACKUP_ROOT="$MIDAS_ROOT/backups"
readonly TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
readonly TARGET="$BACKUP_ROOT/$TIMESTAMP"
readonly DB_CONTAINER="${MIDAS_PRODUCTION_DB_CONTAINER:-purama-midas-supabase-db-production}"

umask 077
install -d -m 700 "$BACKUP_ROOT" "$TARGET"

if [[ "$DB_CONTAINER" != purama-midas-supabase-db-production ]]; then
  printf 'BACKUP_REFUSED unexpected database container: %s\n' "$DB_CONTAINER" >&2
  exit 1
fi
docker inspect "$DB_CONTAINER" >/dev/null
docker exec "$DB_CONTAINER" pg_dump -U postgres -d postgres -Fc >"$TARGET/postgres.dump"
chmod 600 "$TARGET/postgres.dump"

if docker inspect purama-midas-valkey >/dev/null 2>&1; then
  docker run --rm \
    --network purama-midas-valkey \
    -v /opt/purama/apps/midas/runtime/valkey.password:/run/secrets/valkey_password:ro \
    -v "$TARGET":/backup \
    redis:7-alpine sh -ec 'REDISCLI_AUTH="$(sed -n "1p" /run/secrets/valkey_password)" redis-cli --no-auth-warning --user midas -h purama-midas-valkey --rdb /backup/valkey.rdb'
  chmod 600 "$TARGET/valkey.rdb"
fi

sha256sum "$TARGET"/* >"$TARGET/SHA256SUMS"
chmod 600 "$TARGET/SHA256SUMS"
bash "$(dirname "$0")/encrypt-production-backup.sh" "$TARGET"
printf 'BACKUP_OK %s\n' "$TARGET"
