"""Read-only ownership, reproducibility and runtime-reference checks."""
import datetime
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tarfile

root = Path("/opt/purama/apps/midas")
releases = [
    "4979d36c507f5c4e774b92b1c50eb2a699023e77",
    "a7af88bd5f4256566151707cfb9f293d9ce5a568",
    "e8b3eff60d3c78a35d69f9e3367cc83039a68d23",
    "b6b63229c5fbad0bff1224dc5200f80c03494e52",
    "a393aac0d7a75e2aa1efcae750b3704bf2da46b3",
    "65038e283d9c29f4255b8c9775a857f7a5f67375",
]
try:
    ids = subprocess.check_output(["docker", "ps", "-aq"], text=True).split()
    containers = json.loads(subprocess.check_output(["docker", "inspect", *ids], text=True))
    mounts = [(row["Name"], Path(mount["Source"]).resolve())
              for row in containers for mount in row.get("Mounts", [])]
    references = []
    for entry in Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        for name in ("cwd", "root"):
            try:
                path = (entry / name).resolve(strict=True)
                if str(path).startswith(str(root / "staging/releases")):
                    references.append({"pid": int(entry.name), "path": str(path), "kind": name})
            except OSError:
                pass
        try:
            descriptors = list((entry / "fd").iterdir())
        except OSError:
            continue
        for fd in descriptors:
            try:
                path = fd.resolve(strict=True)
                if str(path).startswith(str(root / "staging/releases")):
                    references.append({"pid": int(entry.name), "path": str(path), "kind": "fd"})
            except OSError:
                pass
    checked = []
    for sha in releases:
        release = root / "staging/releases" / sha
        packages = []
        for name in ("purama-retention", "purama-entraide", "purama-antifraud"):
            folder = release / "packages" / name
            cache = folder / "node_modules"
            package = json.loads((folder / "package.json").read_text())
            lockpath = folder / "package-lock.json"
            lock = json.loads(lockpath.read_text()) if lockpath.is_file() else None
            package_names = sorted(
                child.name for child in cache.iterdir()
                if child.is_dir() and not child.name.startswith(".")
            )
            # Names and hashes only; do not output scripts/configuration values.
            packages.append({
                "path": str(cache), "exists": cache.is_dir(),
                "real_path_matches": cache.resolve() == cache,
                "package_name": package.get("name"), "package_version": package.get("version"),
                "lock_present": lock is not None, "lock_version": lock.get("lockfileVersion") if lock else None,
                "package_sha256": hashlib.sha256((folder / "package.json").read_bytes()).hexdigest(),
                "lock_sha256": hashlib.sha256(lockpath.read_bytes()).hexdigest() if lock else None,
                "lock_root_matches_package": bool(lock) and all(
                    lock.get("packages", {}).get("", {}).get(key, {}) == package.get(key, {})
                    for key in ("dependencies", "devDependencies", "optionalDependencies")
                ),
                "installed_package_names": package_names,
                "referencing_mounts": [container for container, mount in mounts
                    if cache == mount or cache in mount.parents or mount in cache.parents],
                "process_references": [row for row in references
                    if Path(row["path"]) == cache or cache in Path(row["path"]).parents],
            })
        image = subprocess.run(
            ["docker", "image", "inspect", "purama-midas-staging:" + sha, "--format", "{{.Id}}"],
            text=True, capture_output=True)
        checked.append({
            "sha": sha, "image_present": image.returncode == 0,
            "image_id": image.stdout.strip() if image.returncode == 0 else None,
            "dockerfile_present": (release / "source/Dockerfile").is_file(),
            "packages": packages,
        })
    archives = []
    for filename in (
        "midas-source-3520edb1b923113420081b6ade62148b93d7cfdc.tar",
        "midas-source-430f8c35bda39d50af68d60149d719f8929825e2.tar",
        "midas-a393aac-release.tgz",
        "midas-65038e2.tar.gz",
    ):
        archive = Path("/tmp") / filename
        with tarfile.open(archive) as tar:
            members = tar.getmembers()
            names = [member.name for member in members]
            archives.append({
                "path": str(archive), "entries": len(members),
                "top_components": sorted(set(name.split("/")[0] for name in names)),
                "has_node_modules": any("node_modules" in Path(name).parts for name in names),
                "contains_env_or_private_names": any(
                    any(part.startswith(".env") or part.endswith(".secret") for part in Path(name).parts)
                    for name in names),
                "has_unsafe_path": any(Path(name).is_absolute() or ".." in Path(name).parts for name in names),
                "git_commit_pax": [member.pax_headers.get("comment") for member in members[:1]],
                "first_paths": names[:4],
                "deletion_approved": False,
            })
    print(json.dumps({
        "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "releases": checked, "archives": archives,
        "all_staging_process_references": references,
        "running_midas": [{"name": row["Name"], "image": row["Config"]["Image"],
                          "status": row["State"]["Status"],
                          "health": row["State"].get("Health", {}).get("Status")}
                         for row in containers if "midas" in row["Name"]],
        "writes": 0,
    }, indent=2))
except Exception as error:
    print(json.dumps({"status": "BLOCKED", "error_class": type(error).__name__,
                      "details_withheld": True, "writes": 0}))
    raise SystemExit(1) from None
