"""Build only the pinned MIDAS image; do not deploy, migrate, or change the vault."""
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import time

root = Path("/opt/purama/apps/midas")
sha = MANIFEST["candidate"]
baseline = MANIFEST["baseline"]
target = root / "releases" / sha
try:
    os.umask(0o077)
    assert MANIFEST["candidate"] == sha and MANIFEST["baseline"] == baseline
    envfile = root / "runtime/.env"
    env_before = hashlib.sha256(envfile.read_bytes()).digest()
    env = dict(line.split("=", 1) for line in envfile.read_text().splitlines()
               if "=" in line and not line.startswith("#"))
    assert env["MIDAS_IMAGE_TAG"] == baseline and env["LIVE_TRADING_ENABLED"] == "false"
    for name, expected in (MANIFEST["source"] | MANIFEST["packages"]).items():
        path = target / name
        assert path.is_file() and not path.is_symlink()
        with path.open("rb") as stream:
            assert hashlib.file_digest(stream, "sha256").hexdigest() == expected
    minimum = shutil.disk_usage(root).free
    assert minimum >= 10970698665, "DISK_PRESSURE_PREBUILD"
    mem = dict(line.split(":", 1) for line in Path("/proc/meminfo").read_text().splitlines())
    assert int(mem["MemAvailable"].split()[0]) >= 4 * 1024**2, "MEMORY_PRESSURE"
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
                    name == "docker" and re.search(r"\b(build|buildx|compose|prune)\b", args)), "CONCURRENT_MAINTENANCE"
    before = subprocess.check_output(
        ["docker", "ps", "-a", "--no-trunc", "--format", "{{.ID}} {{.Names}} {{.Image}} {{.State}}"], text=True)
    volumes_before = subprocess.check_output(["docker", "volume", "ls", "-q"], text=True)
    rollback_image = subprocess.check_output(
        ["docker", "image", "inspect", "purama-midas:" + baseline, "--format", "{{.Id}}"], text=True).strip()
    log = root / "runtime" / ("build-protection-" + sha[:7] + ".log")
    assert not log.exists(), "BUILD_LOG_ALREADY_EXISTS"
    started = time.monotonic()
    with log.open("x") as output:
        process = subprocess.Popen([
            "docker", "build", "--secret", "id=midas_env,src=" + str(envfile),
            "--label", "org.opencontainers.image.revision=" + sha,
            "-f", str(target / "source/Dockerfile"), "-t", "purama-midas:" + sha, str(target),
        ], stdout=output, stderr=subprocess.STDOUT)
        heartbeat = 0.0
        while process.poll() is None:
            free = shutil.disk_usage(root).free
            minimum = min(minimum, free)
            if free < 8 * 1024**3 + 256 * 1024**2:
                process.terminate()
                process.wait(timeout=30)
                raise RuntimeError("DISK_PRESSURE_BUILD_STOPPED")
            elapsed = time.monotonic() - started
            if elapsed - heartbeat >= 30:
                print(json.dumps({"stage": "BUILD_RUNNING", "elapsed_seconds": round(elapsed),
                                  "free_bytes": free}), flush=True)
                heartbeat = elapsed
            time.sleep(1)
    assert process.returncode == 0, "BUILD_FAILED_PRIVATE_LOG"
    image = subprocess.check_output(
        ["docker", "image", "inspect", "purama-midas:" + sha, "--format", "{{.Id}}"], text=True).strip()
    assert env_before == hashlib.sha256(envfile.read_bytes()).digest(), "VAULT_CHANGED"
    assert before == subprocess.check_output(
        ["docker", "ps", "-a", "--no-trunc", "--format", "{{.ID}} {{.Names}} {{.Image}} {{.State}}"], text=True)
    assert volumes_before == subprocess.check_output(["docker", "volume", "ls", "-q"], text=True)
    assert rollback_image == subprocess.check_output(
        ["docker", "image", "inspect", "purama-midas:" + baseline, "--format", "{{.Id}}"], text=True).strip()
    receipt = {
        "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(), "status": "PASS_BUILD_ONLY",
        "candidate": sha, "image": image, "baseline": baseline, "rollback_image": rollback_image,
        "source_files_verified": len(MANIFEST["source"]), "package_files_verified": len(MANIFEST["packages"]),
        "minimum_free_bytes": minimum, "operating_reserve_bytes": 8 * 1024**3,
        "stop_threshold_bytes": 8 * 1024**3 + 256 * 1024**2, "digest_kind": "docker_image_config_id", "free_bytes": shutil.disk_usage(root).free,
        "elapsed_seconds": round(time.monotonic() - started),
        "containers_volumes_vault_unchanged": True, "deployed": False, "orders_sent": 0,
    }
    (root / "runtime" / ("build-protection-" + sha[:7] + ".json")).write_text(json.dumps(receipt))
    print(json.dumps(receipt), flush=True)
except Exception as error:
    safe_reason = str(error) if isinstance(error, (AssertionError, RuntimeError)) else None
    if safe_reason and not re.fullmatch("[A-Z_]{1,80}", safe_reason):
        safe_reason = None
    print(json.dumps({"status": "BLOCKED_BUILD", "error_class": type(error).__name__,
                      "reason": safe_reason, "details_withheld": True, "deployed": False}), flush=True)
    raise SystemExit(1) from None
