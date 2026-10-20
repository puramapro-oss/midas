import json
from pathlib import Path
import re
import shutil
import subprocess

try:
    root = Path("/opt/purama/apps/midas")
    maintenance = []
    for path in Path("/proc").iterdir():
        if not path.name.isdigit():
            continue
        try:
            parts = (path / "cmdline").read_bytes().split(b"\0")
            name = Path(parts[0].decode()).name
            args = b" ".join(parts).decode(errors="replace")
        except (OSError, IndexError):
            continue
        if name in ("apt", "apt-get", "dpkg") or (name == "docker" and re.search(r"\b(build|buildx|compose|prune)\b", args)):
            maintenance.append(name)
    raw = subprocess.check_output(["docker", "buildx", "du", "--format", "json"], text=True)
    rows = [json.loads(line) for line in raw.splitlines()]
    candidates = [r for r in rows if "MIDAS" in r.get("Description", "") or
                  "midas" in r.get("Description", "") or r.get("CreatedAt", "").startswith("2026-10-17 15:")]
    evidence = {}
    for file in ("metaapi-alternatives-build.json", "metaapi-alternatives-deploy.json"):
        path = root / "runtime" / file
        if path.is_file():
            values = json.loads(path.read_text())
            evidence[file] = {k: values[k] for k in ("sha", "build", "image", "files_verified", "preflight") if k in values}
    public_rows = []
    for row in candidates:
        public = {k: row[k] for k in ("ID", "Reclaimable", "Shared", "Size", "CreatedAt", "LastUsedAt", "UsageCount", "Parents") if k in row}
        public["matches_midas_build_command"] = "NEXT_PRIVATE_STANDALONE=true npm run build" in row.get("Description", "")
        public_rows.append(public)
    print(json.dumps({"free_bytes": shutil.disk_usage(root).free, "concurrent_maintenance": maintenance,
        "candidates": public_rows, "certification": evidence, "writes": 0}))
except Exception as error:
    print(json.dumps({"status": "BLOCKED", "error_class": type(error).__name__, "details_withheld": True}))
    raise SystemExit(1) from None
