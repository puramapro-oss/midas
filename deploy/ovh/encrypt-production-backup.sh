#!/usr/bin/env bash
set -euo pipefail
umask 077
readonly TARGET="${1:?MIDAS backup directory required}"
readonly RECIPIENT=/opt/purama/apps/midas/runtime/backup-recipient.pem
[[ "$TARGET" =~ ^/opt/purama/apps/midas/backups/[0-9]{8}T[0-9]{6}Z$ ]] || exit 1
[[ -d "$TARGET" && ! -L "$TARGET" && -f "$RECIPIENT" && ! -L "$RECIPIENT" ]] || exit 1
openssl x509 -in "$RECIPIENT" -checkend 86400 -noout >/dev/null
for name in postgres.dump valkey.rdb roles.sql graphql-bootstrap.sql configuration.tar; do
  [[ -f "$TARGET/$name" && ! -L "$TARGET/$name" && ! -e "$TARGET/$name.cms" ]] || exit 1
  openssl cms -encrypt -binary -aes-256-gcm -in "$TARGET/$name" -outform DER \
    -out "$TARGET/$name.cms" "$RECIPIENT"
  chmod 600 "$TARGET/$name.cms"
  openssl cms -cmsout -inform DER -in "$TARGET/$name.cms" -noout
done
(cd "$TARGET" && sha256sum postgres.dump.cms valkey.rdb.cms roles.sql.cms graphql-bootstrap.sql.cms configuration.tar.cms) > "$TARGET/ENCRYPTED_SHA256SUMS"
chmod 600 "$TARGET/ENCRYPTED_SHA256SUMS"
printf 'ENCRYPTED_BACKUP_OK %s\n' "$TARGET"
# Existing originals are preserved by policy. Recovery private key stays off OVH.
