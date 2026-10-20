"""Read-only MIDAS storage inventory; never read secret values or application data."""
import datetime
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

root = Path("/opt/purama/apps/midas")
try:
    result = {
        "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "df_h": subprocess.check_output(["df", "-h", str(root), "/tmp"], text=True),
        "df_bytes": subprocess.check_output(["df", "-B1", str(root)], text=True),
        "du_h": subprocess.check_output(["du", "-x", "-h", "--max-depth=1", str(root)], text=True),
        "free_bytes": shutil.disk_usage(root).free,
        "writes": 0,
    }
    maintenance = []
    for entry in Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        try:
            parts = (entry / "cmdline").read_bytes().split(b"\0")
            name = Path(parts[0].decode()).name
            args = b" ".join(parts).decode(errors="replace")
        except (OSError, IndexError):
            continue
        if name in ("apt", "apt-get", "dpkg") or (
            name == "docker" and re.search(r"\b(build|buildx|compose|prune)\b", args)
        ):
            maintenance.append({"pid": int(entry.name), "executable": name})
    result["maintenance"] = maintenance
    paths = []
    # Only release metadata; do not walk databases, runtime, backups or Docker volumes.
    for releases in (root / "releases", root / "staging/releases"):
        if not releases.is_dir():
            continue
        for directory, children, files in os.walk(releases, followlinks=False):
            base = Path(directory)
            for name in list(children):
                candidate = base / name
                if candidate.is_symlink() or name == ".git":
                    children.remove(name)
                    continue
                if name in ("node_modules", ".next", ".turbo", ".cache", "coverage"):
                    children.remove(name)
                    stat = candidate.stat()
                    paths.append({
                        "path": str(candidate), "uid": stat.st_uid, "gid": stat.st_gid,
                        "mode": oct(stat.st_mode & 0o777), "mtime": stat.st_mtime,
                        "du_h": subprocess.check_output(["du", "-x", "-h", "-s", str(candidate)], text=True).strip(),
                        "du_bytes": int(subprocess.check_output(
                            ["du", "-x", "-B1", "-s", str(candidate)], text=True).split()[0]),
                        "deletion_approved": False,
                    })
    result["release_cache_candidates"] = paths
    temporary = []
    for location in (Path("/tmp"), Path("/var/tmp")):
        for candidate in location.iterdir():
            if "midas" not in candidate.name.lower():
                continue
            stat = candidate.lstat()
            row = {"path": str(candidate), "uid": stat.st_uid, "gid": stat.st_gid,
                   "mode": oct(stat.st_mode & 0o777), "mtime": stat.st_mtime,
                   "symlink": candidate.is_symlink(), "deletion_approved": False}
            if not candidate.is_symlink():
                row["du_h"] = subprocess.check_output(
                    ["du", "-x", "-h", "-s", str(candidate)], text=True).strip()
                row["du_bytes"] = int(subprocess.check_output(
                    ["du", "-x", "-B1", "-s", str(candidate)], text=True).split()[0])
            temporary.append(row)
    result["temporary_name_matches_not_ownership_proof"] = temporary
    raw = subprocess.check_output(["docker", "buildx", "du", "--format", "json"], text=True)
    caches = [json.loads(line) for line in raw.splitlines()]
    selected = []
    for row in caches:
        description = row.get("Description", "")
        if "midas" not in description.lower() and not row.get("CreatedAt", "").startswith("2026-10-17 15:"):
            continue
        safe = {key: row[key] for key in (
            "ID", "Reclaimable", "Shared", "Size", "CreatedAt", "LastUsedAt", "UsageCount", "Parents"
        ) if key in row}
        safe["midas_name_in_description"] = "midas" in description.lower()
        safe["is_midas_build_command"] = "NEXT_PRIVATE_STANDALONE=true npm run build" in description
        safe["deletion_approved"] = False
        selected.append(safe)
    result["buildkit_candidates"] = selected
    result["buildkit_all_entries_count"] = len(caches)
    # Docker emits human-readable Size strings; preserve units instead of summing strings.
    result["buildkit_unique_reclaimable_not_midas_attribution"] = [
        {"id": row["ID"], "reported_size": row.get("Size")}
        for row in caches if row.get("Reclaimable") and not row.get("Shared")
    ]
    print(json.dumps(result, indent=2))
except Exception as error:
    print(json.dumps({"status": "BLOCKED", "error_class": type(error).__name__,
                      "details_withheld": True, "writes": 0}))
    raise SystemExit(1) from None
