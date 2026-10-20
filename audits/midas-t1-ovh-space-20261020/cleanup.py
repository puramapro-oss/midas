"""Exact allowlist cleanup; EXPECTED is a local non-secret, verified manifest."""
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile

root = Path("/opt/purama/apps/midas")
apply = sys.argv[1:] == ["--apply"]
try:
    assert sys.argv[1:] in ([], ["--apply"]), "INVALID_MODE"
    assert shutil.rmtree.avoids_symlink_attacks, "RMTREE_NOT_SYMLINK_SAFE"
    assert len(EXPECTED["caches"]) == 18 and len(EXPECTED["archives"]) == 2
    container_ids = subprocess.check_output(["docker", "ps", "-aq"], text=True).split()
    containers = json.loads(subprocess.check_output(["docker", "inspect", *container_ids], text=True))
    mounts = [Path(m["Source"]).resolve() for row in containers for m in row.get("Mounts", [])]
    containers_before = subprocess.check_output(
        ["docker", "ps", "-a", "--no-trunc", "--format", "{{.ID}} {{.Names}} {{.Image}} {{.State}}"], text=True)
    images_before = subprocess.check_output(
        ["docker", "image", "ls", "--no-trunc", "--format", "{{.ID}} {{.Repository}} {{.Tag}}"], text=True)
    volumes_before = subprocess.check_output(["docker", "volume", "ls", "-q"], text=True)
    paths = [Path(row["path"]) for row in EXPECTED["caches"] + EXPECTED["archives"]]
    assert len(set(paths)) == 20
    protected = {}
    for row in EXPECTED["caches"]:
        cache = Path(row["path"])
        assert cache.parts[-4] == "packages" or cache.parts[-3] == "packages"
        assert cache.name == "node_modules" and cache.resolve() == cache and cache.is_dir()
        assert root / "staging/releases" in cache.parents
        assert cache.parent.name in ("purama-retention", "purama-entraide", "purama-antifraud")
        assert cache.stat().st_uid == 501, "CACHE_OWNER_CHANGED"
        release = cache.parent.parent.parent
        assert re.fullmatch("[0-9a-f]{40}", release.name)
        assert not any(m == cache or m in cache.parents or cache in m.parents for m in mounts), "MOUNT_REFERENCE"
        for filename, key in (("package.json", "package_sha256"), ("package-lock.json", "lock_sha256")):
            file = cache.parent / filename
            assert file.is_file() and not file.is_symlink()
            assert hashlib.sha256(file.read_bytes()).hexdigest() == row[key], "LOCKFILE_CHANGED"
        package = json.loads((cache.parent / "package.json").read_text())
        lock = json.loads((cache.parent / "package-lock.json").read_text())
        assert lock["lockfileVersion"] == 3
        assert all(lock.get("packages", {}).get("", {}).get(key, {}) == package.get(key, {})
                   for key in ("dependencies", "devDependencies", "optionalDependencies"))
        assert all(
            value.get("link") is True or (value.get("integrity") and value.get("resolved", "").startswith("https://"))
            for key, value in lock["packages"].items() if key.startswith("node_modules/")
        ), "NON_REPRODUCIBLE_DEPENDENCY"
        actual_image = subprocess.check_output(
            ["docker", "image", "inspect", "purama-midas-staging:" + release.name, "--format", "{{.Id}}"],
            text=True).strip()
        assert actual_image == row["image_id"], "CERTIFIED_IMAGE_CHANGED"
        if str(release) not in protected:
            files = {}
            for directory, children, filenames in os.walk(release, followlinks=False):
                children[:] = [name for name in children if name != "node_modules"]
                for name in filenames:
                    file = Path(directory) / name
                    if file.is_symlink():
                        files[str(file)] = ["symlink", os.readlink(file)]
                    else:
                        files[str(file)] = hashlib.sha256(file.read_bytes()).hexdigest()
            protected[str(release)] = files
    archive_evidence = []
    for row in EXPECTED["archives"]:
        archive = Path(row["path"])
        assert archive.parent == Path("/tmp") and archive.resolve() == archive
        assert archive.name == "midas-source-" + row["commit"] + ".tar"
        assert archive.is_file() and archive.stat().st_uid == 0 and archive.stat().st_nlink == 1
        with archive.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        assert digest == row["sha256"] and archive.stat().st_size == row["bytes"], "ARCHIVE_NOT_REGENERABLE"
        source = Path(row["retained_source"])
        assert root / "staging/releases" in source.parents and source.is_dir() and source.resolve() == source
        verified = 0
        with tarfile.open(archive, "r:") as tar:
            for member in tar:
                relative = Path(member.name)
                assert not relative.is_absolute() and ".." not in relative.parts
                assert not any((part.startswith(".env") and part != ".env.example") or part.endswith(".secret")
                               for part in relative.parts), "PRIVATE_FILE_EXCLUDED"
                target = source / relative
                if member.isdir():
                    assert target.is_dir() and not target.is_symlink()
                elif member.issym():
                    assert target.is_symlink() and os.readlink(target) == member.linkname
                elif member.isfile():
                    assert target.is_file() and not target.is_symlink()
                    with tar.extractfile(member) as stream:
                        member_hash = hashlib.file_digest(stream, "sha256").hexdigest()
                    with target.open("rb") as stream:
                        assert hashlib.file_digest(stream, "sha256").hexdigest() == member_hash, "RETAINED_SOURCE_DIFFERS"
                    verified += 1
                else:
                    raise RuntimeError("ARCHIVE_SPECIAL_ENTRY")
        archive_evidence.append({"path": str(archive), "sha256_matches_git_archive": True,
                                 "retained_files_identical": verified})
    # Check both running and stopped container mounts, plus host processes, immediately before removal.
    for entry in Path("/proc").iterdir():
        if not entry.name.isdigit():
            continue
        try:
            parts = (entry / "cmdline").read_bytes().split(b"\0")
            name = Path(parts[0].decode()).name
            args = b" ".join(parts).decode(errors="replace")
        except (OSError, IndexError):
            continue
        assert not (name in ("apt", "apt-get", "dpkg") or
                    name == "docker" and re.search(r"\b(build|buildx|compose|prune)\b", args)), "MAINTENANCE"
        try:
            refs = [entry / "cwd", entry / "root", *list((entry / "fd").iterdir())]
        except OSError:
            refs = [entry / "cwd", entry / "root"]
        for reference in refs:
            try:
                value = reference.resolve(strict=True)
            except OSError:
                continue
            assert not any(value == path or path in value.parents for path in paths), "PROCESS_REFERENCE"
    before = shutil.disk_usage(root).free
    if apply:
        for path in paths:
            assert path.resolve() == path
            if path.name == "node_modules":
                shutil.rmtree(path)
            else:
                path.unlink()
        for files in protected.values():
            for filename, expected in files.items():
                file = Path(filename)
                if isinstance(expected, list):
                    assert file.is_symlink() and os.readlink(file) == expected[1]
                else:
                    assert file.is_file() and hashlib.sha256(file.read_bytes()).hexdigest() == expected
    assert containers_before == subprocess.check_output(
        ["docker", "ps", "-a", "--no-trunc", "--format", "{{.ID}} {{.Names}} {{.Image}} {{.State}}"], text=True)
    assert images_before == subprocess.check_output(
        ["docker", "image", "ls", "--no-trunc", "--format", "{{.ID}} {{.Repository}} {{.Tag}}"], text=True)
    assert volumes_before == subprocess.check_output(["docker", "volume", "ls", "-q"], text=True)
    after = shutil.disk_usage(root).free
    print(json.dumps({
        "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "status": "PASS_APPLIED" if apply else "PASS_DRY_RUN", "applied": apply,
        "paths": [str(path) for path in paths], "archives": archive_evidence,
        "protected_files_checked": sum(len(files) for files in protected.values()),
        "containers_images_volumes_unchanged": True, "free_before": before, "free_after": after,
        "gain_bytes": after - before if apply else 0,
        "df_h": subprocess.check_output(["df", "-h", str(root)], text=True),
        "build_minimum_met": after >= 8 * 1024**3,
    }, indent=2))
except Exception as error:
    safe_reason = str(error) if isinstance(error, (AssertionError, RuntimeError)) else None
    if safe_reason and not re.fullmatch("[A-Z_]{1,80}", safe_reason):
        safe_reason = None
    print(json.dumps({"status": "BLOCKED", "error_class": type(error).__name__, "reason": safe_reason,
                      "details_withheld": True, "apply_requested": apply}))
    raise SystemExit(1) from None
