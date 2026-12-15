#!/usr/bin/env bash
set -euo pipefail

readonly MIDAS_ROOT=/opt/purama/apps/midas
readonly BACKUP_ROOT="$MIDAS_ROOT/backups"
readonly TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
readonly TARGET="$BACKUP_ROOT/$TIMESTAMP"
readonly DB_CONTAINER="${MIDAS_PRODUCTION_DB_CONTAINER:-purama-midas-supabase-db-production}"

umask 077
if [[ "$DB_CONTAINER" != purama-midas-supabase-db-production ]]; then
  printf 'BACKUP_REFUSED unexpected database container: %s\n' "$DB_CONTAINER" >&2
  exit 1
fi
if [[ ! "$TIMESTAMP" =~ ^[0-9]{8}T[0-9]{6}Z$ || -L "$BACKUP_ROOT" ]]; then
  printf 'BACKUP_REFUSED invalid snapshot destination\n' >&2
  exit 1
fi
install -d -m 700 "$BACKUP_ROOT"
if ! mkdir -m 700 "$TARGET"; then
  printf 'BACKUP_REFUSED cannot reserve a new snapshot directory\n' >&2
  exit 1
fi
docker inspect "$DB_CONTAINER" >/dev/null
if ! docker inspect purama-midas-valkey >/dev/null 2>&1; then
  printf 'BACKUP_REFUSED Valkey container unavailable\n' >&2
  exit 1
fi
docker exec "$DB_CONTAINER" pg_dump -U postgres -d postgres -Fc >"$TARGET/postgres.dump"
chmod 600 "$TARGET/postgres.dump"
# PostgreSQL dumps do not include cluster roles or this extension-owned wrapper.
docker exec "$DB_CONTAINER" pg_dumpall -U supabase_admin --roles-only --no-role-passwords >"$TARGET/roles.sql"
docker exec "$DB_CONTAINER" psql -U supabase_admin -d postgres -At -v ON_ERROR_STOP=1 \
  -c "SELECT pg_get_functiondef('graphql_public.graphql(text,text,jsonb,jsonb)'::regprocedure);" >"$TARGET/graphql-bootstrap.sql"
tar -C "$MIDAS_ROOT" -cf "$TARGET/configuration.tar" runtime/.env runtime/valkey.password runtime/valkey.acl \
  production/supabase/runtime.conf production/supabase/google-oauth.secret
chmod 600 "$TARGET/roles.sql" "$TARGET/graphql-bootstrap.sql" "$TARGET/configuration.tar"

docker run --rm \
  --network purama-midas-valkey \
  -v /opt/purama/apps/midas/runtime/valkey.password:/run/secrets/valkey_password:ro \
  -v "$TARGET":/backup \
  redis:7-alpine sh -ec 'REDISCLI_AUTH="$(sed -n "1p" /run/secrets/valkey_password)" redis-cli --no-auth-warning --user midas -h purama-midas-valkey --rdb /backup/valkey.rdb'
if [[ ! -f "$TARGET/valkey.rdb" || -L "$TARGET/valkey.rdb" || ! -s "$TARGET/valkey.rdb" ]]; then
  printf 'BACKUP_REFUSED Valkey dump missing, invalid or empty\n' >&2
  exit 1
fi
chmod 600 "$TARGET/valkey.rdb"

(cd "$TARGET" && sha256sum postgres.dump valkey.rdb roles.sql graphql-bootstrap.sql configuration.tar) >"$TARGET/SHA256SUMS"
chmod 600 "$TARGET/SHA256SUMS"
bash "$(dirname "$0")/encrypt-production-backup.sh" "$TARGET"
printf 'BACKUP_OK %s\n' "$TARGET"
