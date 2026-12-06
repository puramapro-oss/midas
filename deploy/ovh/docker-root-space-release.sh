#!/bin/bash
# Free / only after the bind mounts are live and a second copy matches.
# The default is refusal. This script never deletes /srv/purama-data.
set -euo pipefail

mode="${1:-}"
if [ "$mode" != "plan" ] && [ "$mode" != "release" ]; then
  printf '%s\n' 'SPACE_RELEASE_NOT_AUTHORIZED'
  exit 2
fi
if [ "$mode" = "release" ] && [ "${MIDAS_SPACE_RELEASE:-}" != "1" ]; then
  printf '%s\n' 'SPACE_RELEASE_NOT_AUTHORIZED'
  exit 2
fi

proof="${MIDAS_RELEASE_PROOF:-}"
live_docker="${MIDAS_RELEASE_LIVE_DOCKER:-/var/lib/docker}"
live_containerd="${MIDAS_RELEASE_LIVE_CONTAINERD:-/var/lib/containerd}"
copy_docker="${MIDAS_RELEASE_COPY_DOCKER:-}"
copy_containerd="${MIDAS_RELEASE_COPY_CONTAINERD:-}"
rollback_docker="${MIDAS_RELEASE_ROLLBACK_DOCKER:-}"
rollback_containerd="${MIDAS_RELEASE_ROLLBACK_CONTAINERD:-}"
image_id="${MIDAS_RELEASE_IMAGE_ID:-}"
expected_image="${MIDAS_RELEASE_EXPECTED_IMAGE:-sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3}"

refuse() {
  printf '%s\n' "$1"
  exit 2
}

[ -n "$proof" ] && [ -f "$proof" ] || refuse 'REFUSED_PROOF'
grep -q 'MOVE_OK' "$proof" || refuse 'REFUSED_PROOF'
grep -q 'deleted=false' "$proof" || refuse 'REFUSED_PROOF'
[ "$image_id" = "$expected_image" ] || refuse 'REFUSED_IMAGE'
[ -n "$copy_docker" ] && [ -n "$copy_containerd" ] || refuse 'REFUSED_COPY'
[ -n "$rollback_docker" ] && [ -n "$rollback_containerd" ] || refuse 'REFUSED_ROLLBACK'

case "$copy_docker$copy_containerd" in
  *'/srv/purama-data/midas-technical-closure'*|*'/srv/purama-data/restore-tests'*|*'/srv/purama-data/backup-staging'*)
    refuse 'REFUSED_BACKUP_PATH'
    ;;
esac
case "$rollback_docker" in
  */docker.rollback-20[0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z) ;;
  *) refuse 'REFUSED_ROLLBACK' ;;
esac
case "$rollback_containerd" in
  */containerd.rollback-20[0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z) ;;
  *) refuse 'REFUSED_ROLLBACK' ;;
esac
[ "$rollback_docker" != "$live_docker" ] && [ "$rollback_docker" != "$copy_docker" ] || refuse 'REFUSED_ROLLBACK'
[ "$rollback_containerd" != "$live_containerd" ] && [ "$rollback_containerd" != "$copy_containerd" ] || refuse 'REFUSED_ROLLBACK'
[ "$copy_docker" != "$live_docker" ] && [ "$copy_containerd" != "$live_containerd" ] || refuse 'REFUSED_COPY'
[ -d "$copy_docker" ] && [ -d "$copy_containerd" ] && [ -d "$rollback_docker" ] && [ -d "$rollback_containerd" ] || refuse 'REFUSED_COPY'

bytes() {
  local out
  if out="$(du -sx --block-size=1 "$1" 2>/dev/null)"; then
    printf '%s\n' "$out" | awk '{print $1}'
    return
  fi
  python3 -c 'import os,sys; total=0
for root, dirs, files in os.walk(sys.argv[1]):
    for name in files:
        total += os.path.getsize(os.path.join(root, name))
print(total)' "$1"
}
src_docker="$(bytes "$live_docker")"
dst_docker="$(bytes "$copy_docker")"
src_containerd="$(bytes "$live_containerd")"
dst_containerd="$(bytes "$copy_containerd")"
[ "$src_docker" = "$dst_docker" ] && [ "$src_containerd" = "$dst_containerd" ] || refuse 'REFUSED_BYTES'

blob="${MIDAS_RELEASE_BLOB_REL:-}"
if [ -n "$blob" ]; then
  cmp "$live_containerd/$blob" "$copy_containerd/$blob"
fi

printf '%s\n' "PLAN_OK delete=$rollback_docker,$rollback_containerd keep=$copy_docker,$copy_containerd"
if [ "$mode" = "plan" ]; then
  exit 0
fi
rm -rf -- "$rollback_docker" "$rollback_containerd"
[ ! -e "$rollback_docker" ] && [ ! -e "$rollback_containerd" ] || refuse 'RELEASE_FAILED'
[ -d "$copy_docker" ] && [ -d "$copy_containerd" ] || refuse 'RELEASE_FAILED'
printf '%s\n' 'SPACE_RELEASED'
