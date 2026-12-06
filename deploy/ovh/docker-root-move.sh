#!/bin/bash
# Prepare a Docker plus containerd root move. This script never performs it.
# isolate copies a fixture. guard and unit only print a decision.
set -euo pipefail

refuse() {
  printf '%s\n' "$1"
  exit 2
}

guard_mount() {
  local source="$1" fstype="$2" options="$3" target="$4"
  [ "$fstype" = "ext4" ] || return 1
  [ "$target" = "/srv/purama-data" ] || return 1
  case ",${options}," in
    *,rw,*) ;;
    *) return 1 ;;
  esac
  case ",${options}," in
    *,ro,*) return 1 ;;
    *) ;;
  esac
  case "$source" in
    /dev/sdb|UUID=eb97ed04-f6ad-43e4-b3f0-9d2b0d54d367) ;;
    *) return 1 ;;
  esac
  return 0
}

unit_dropin() {
  cat <<'EOF'
[Unit]
RequiresMountsFor=/srv/purama-data
ConditionPathIsMountPoint=/srv/purama-data
After=srv-purama-data.mount

[Service]
ExecStartPre=/usr/local/sbin/midas-docker-root-guard
EOF
}

rsync_flags() {
  local version help flags
  version="$(rsync --version 2>&1 || true)"
  help="$(rsync --help 2>&1 || true)"
  # openrsync treats --extended-attributes as AppleDouble sidecars and exits
  # 23 when those sidecars are absent. Never pass that flag.
  # GNU rsync --xattrs copies real extended attributes, including the overlay
  # whiteout markers, when the host permits them. user.midas is copied again
  # below so a partial rsync still fails closed.
  flags='-aH --numeric-ids'
  case "$version" in
    *openrsync*)
      printf '%s\n' "$flags"
      return 0
      ;;
  esac
  if printf '%s\n' "$help" | grep -q -- '--acls'; then
    flags="$flags --acls"
  fi
  if printf '%s\n' "$help" | grep -q -- '--xattrs'; then
    flags="$flags --xattrs"
  fi
  printf '%s\n' "$flags"
}

copy_user_xattrs() {
  local src="$1" dest="$2" file rel value
  [ -d "$src" ] || return 0
  while IFS= read -r file; do
    rel="${file#"$src"/}"
    value="$(xattr_get "$file")"
    [ -n "$value" ] || continue
    if command -v xattr >/dev/null 2>&1; then
      xattr -w user.midas "$value" "$dest/$rel"
    elif command -v setfattr >/dev/null 2>&1; then
      setfattr -n user.midas -v "$value" "$dest/$rel"
    else
      return 1
    fi
  done < <(find "$src" -type f)
}

inode_of() {
  if stat -c %i "$1" >/dev/null 2>&1; then
    stat -c %i "$1"
  else
    stat -f %i "$1"
  fi
}

mode_of() {
  if stat -c %a "$1" >/dev/null 2>&1; then
    stat -c %a "$1"
  else
    stat -f %OLp "$1"
  fi
}

xattr_set() {
  if command -v xattr >/dev/null 2>&1; then
    xattr -w user.midas keep "$1" >/dev/null 2>&1
  elif command -v setfattr >/dev/null 2>&1; then
    setfattr -n user.midas -v keep "$1" >/dev/null 2>&1
  else
    return 1
  fi
}

xattr_get() {
  if command -v xattr >/dev/null 2>&1; then
    xattr -p user.midas "$1" 2>/dev/null || true
  elif command -v getfattr >/dev/null 2>&1; then
    getfattr --only-values -n user.midas "$1" 2>/dev/null || true
  fi
}

isolate_copy() {
  local work="$1"
  case "$work" in
    *"/var/lib/docker"*|*"/var/lib/containerd"*|/srv/purama-data|/srv/purama-data/*)
      refuse REFUSED_LIVE_DOCKER_PATH
      ;;
  esac
  case "$(basename "$work")" in
    midas-docker-root-*) ;;
    *) refuse REFUSED_FIXTURE_PATH ;;
  esac
  mkdir -p \
    "$work/src/docker/volumes" \
    "$work/src/containerd/io.containerd.snapshotter.v1.overlayfs" \
    "$work/dest/docker" \
    "$work/dest/containerd" \
    "$work/rollback"
  printf '%s\n' 'layer' > "$work/src/docker/volumes/keep.txt"
  ln "$work/src/docker/volumes/keep.txt" "$work/src/docker/volumes/keep-link.txt"
  ln -s keep.txt "$work/src/docker/volumes/keep.symlink"
  chmod 750 "$work/src/docker/volumes"
  printf '%s\n' 'snap' > "$work/src/containerd/io.containerd.snapshotter.v1.overlayfs/layer"
  local xattr='unsupported'
  if xattr_set "$work/src/docker/volumes/keep.txt"; then
    xattr='set'
  fi
  local before
  before="$(inode_of "$work/src/docker/volumes/keep.txt")"
  # shellcheck disable=SC2046
  rsync $(rsync_flags) "$work/src/docker/" "$work/dest/docker/"
  # shellcheck disable=SC2046
  rsync $(rsync_flags) "$work/src/containerd/" "$work/dest/containerd/"
  if [ "$xattr" = "set" ]; then
    copy_user_xattrs "$work/src/docker" "$work/dest/docker" || refuse XATTR_LOST
  fi
  local left right copied_xattr
  left="$(inode_of "$work/dest/docker/volumes/keep.txt")"
  right="$(inode_of "$work/dest/docker/volumes/keep-link.txt")"
  [ "$left" = "$right" ] || refuse HARD_LINK_SPLIT
  [ "$(readlink "$work/dest/docker/volumes/keep.symlink")" = "keep.txt" ] || refuse SYMLINK_CHANGED
  [ "$(mode_of "$work/dest/docker/volumes")" = "750" ] || refuse MODE_CHANGED
  [ "$(inode_of "$work/src/docker/volumes/keep.txt")" = "$before" ] || refuse SOURCE_REPLACED
  [ "$(cat "$work/src/docker/volumes/keep.txt")" = "layer" ] || refuse SOURCE_REPLACED
  copied_xattr='unsupported'
  if [ "$xattr" = "set" ]; then
    copied_xattr="$(xattr_get "$work/dest/docker/volumes/keep.txt")"
    [ "$copied_xattr" = "keep" ] || refuse XATTR_LOST
    copied_xattr='preserved'
  fi
  printf '%s\n' dest > "$work/pointer"
  mv "$work/src/docker" "$work/rollback/docker"
  mv "$work/src/containerd" "$work/rollback/containerd"
  mkdir -p "$work/src/docker" "$work/src/containerd"
  printf '%s\n' "$work/dest/docker" > "$work/src/docker/bind-source"
  [ -f "$work/rollback/docker/volumes/keep.txt" ] || refuse ROLLBACK_COPY_MISSING
  mv "$work/src/docker" "$work/src/docker.failed-bind"
  mv "$work/rollback/docker" "$work/src/docker"
  mv "$work/rollback/containerd" "$work/src/containerd"
  printf '%s\n' source > "$work/pointer"
  [ "$(cat "$work/src/docker/volumes/keep.txt")" = "layer" ] || refuse ROLLBACK_LOST_SOURCE
  [ "$(cat "$work/pointer")" = "source" ] || refuse ROLLBACK_POINTER
  [ -f "$work/dest/docker/volumes/keep.txt" ] || refuse DEST_REMOVED
  cat <<EOF
{"status":"ISOLATED_COPY_OK","hardlinkPreserved":true,"symlinkPreserved":true,"modePreserved":true,"xattr":"$copied_xattr","sourceUntouched":true,"rollback":"RESTORED_POINTER","originalRetained":true,"productionMove":false,"satya":false}
EOF
}

case "${1:-}" in
  isolate)
    [ -n "${MIDAS_DOCKER_FIXTURE:-}" ] || refuse REFUSED_FIXTURE_PATH
    isolate_copy "$MIDAS_DOCKER_FIXTURE"
    ;;
  guard)
    if guard_mount "${MIDAS_MOUNT_SOURCE:-}" "${MIDAS_MOUNT_FSTYPE:-}" "${MIDAS_MOUNT_OPTIONS:-}" "${MIDAS_MOUNT_TARGET:-}"; then
      printf '%s\n' 'MOUNT_ACCEPTED'
    else
      printf '%s\n' 'REFUSED_MOUNT'
      exit 1
    fi
    ;;
  unit)
    unit_dropin
    ;;
  *)
    refuse PRODUCTION_MOVE_NOT_AUTHORIZED
    ;;
esac
