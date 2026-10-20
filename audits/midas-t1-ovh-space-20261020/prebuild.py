"""Read-only resources and pinned baseline checks before an image-only build."""
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

root = Path("/opt/purama/apps/midas")
sha = "813580358398ad2aea348d655d3ad9e9401e8010"
candidate = "f630067fcbf7a4e51aa8a111da992094e26216e5"
try:
    env = dict(line.split("=", 1) for line in (root / "runtime/.env").read_text().splitlines()
               if "=" in line and not line.startswith("#"))
    assert env["MIDAS_IMAGE_TAG"] == sha and env["LIVE_TRADING_ENABLED"] == "false"
    mem = dict(line.split(":", 1) for line in Path("/proc/meminfo").read_text().splitlines())
    available = int(mem["MemAvailable"].split()[0]) * 1024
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
            maintenance.append({"pid": int(entry.name), "name": name})
    baseline = root / "releases" / sha
    rollback = subprocess.check_output(["docker", "image", "inspect", "purama-midas:" + sha,
                                        "--format", "{{.Id}}"], text=True).strip()
    packages = {}
    for folder, children, files in os.walk(baseline / "packages", followlinks=False):
        assert "node_modules" not in children
        for name in files:
            path = Path(folder) / name
            assert not path.is_symlink() and not name.startswith(".env") and not name.endswith(".secret")
            packages[str(path.relative_to(baseline))] = hashlib.sha256(path.read_bytes()).hexdigest()
    print(json.dumps({
        "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "disk_free_bytes": shutil.disk_usage(root).free, "memory_available_bytes": available,
        "cpus": os.cpu_count(), "load_average": os.getloadavg(), "maintenance": maintenance,
        "baseline_image": rollback, "candidate_release_exists": (root / "releases" / candidate).exists(),
        "baseline_packages": packages, "guards_preserved": True, "writes": 0,
        "backup_script_present": (root / "ops/releases/2c792e5556b541478ba574d1f37f06661ac899e3/backup-production.sh").is_file(),
        "latest_backup_dirs": sorted(p.name for p in (root / "backups").iterdir() if p.is_dir())[-5:],
    }, indent=2))
except Exception as error:
    print(json.dumps({"status": "BLOCKED", "error_class": type(error).__name__, "details_withheld": True}))
    raise SystemExit(1) from None
