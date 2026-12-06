"""Remove exactly three regenerable caches of the already certified MIDAS 8135803."""
import datetime as dt
import json
from pathlib import Path
import re
import shutil
import subprocess

def output(args):
    return subprocess.check_output(args, text=True)

try:
    root = Path("/opt/purama/apps/midas")
    sha = "813580358398ad2aea348d655d3ad9e9401e8010"
    ids = ["tjkq1b7vl8pzvfilzzh4w6c91", "vtwjyzcztfori7ekkk0557dfn", "xfm585ovnp6acee77bxunhc7u"]
    build = json.loads((root / "runtime/metaapi-alternatives-build.json").read_text())
    deploy = json.loads((root / "runtime/metaapi-alternatives-deploy.json").read_text())
    assert build["sha"] == deploy["sha"] == sha and build["build"] == "PASS" and deploy["preflight"] == "PREFLIGHT_OK"
    assert (root / "releases" / sha / "source/Dockerfile").is_file()
    assert output(["docker", "image", "inspect", "purama-midas:" + sha, "--format", "{{.Id}}"]).strip() == build["image"]
    for path in Path("/proc").iterdir():
        if not path.name.isdigit():
            continue
        try:
            parts = (path / "cmdline").read_bytes().split(b"\0")
            name, args = Path(parts[0].decode()).name, b" ".join(parts).decode(errors="replace")
        except (OSError, IndexError):
            continue
        assert not (name in ("apt", "apt-get", "dpkg") or
                    name == "docker" and re.search(r"\b(build|buildx|compose|prune)\b", args)), "CONCURRENT_MAINTENANCE"
    rows = {r["ID"]: r for r in map(json.loads, output(["docker", "buildx", "du", "--format", "json"]).splitlines())}
    for ident in ids:
        row = rows[ident]
        assert row["Reclaimable"] and not row["Shared"] and row["CreatedAt"].startswith("2026-10-17 15:36:")
    assert "NEXT_PRIVATE_STANDALONE=true npm run build" in rows[ids[0]]["Description"]
    assert rows[ids[0]]["Parents"] == [ids[1]]
    assert "COPY source/" in rows[ids[1]]["Description"]
    assert rows[ids[2]]["Description"] == "local source for context"
    containers = output(["docker", "ps", "-a", "--format", "{{.Names}} {{.ID}} {{.State}}"])
    images = output(["docker", "image", "ls", "--no-trunc", "--format", "{{.Repository}} {{.Tag}} {{.ID}}"])
    before = shutil.disk_usage(root).free
    for ident in ids:
        result = subprocess.run(["docker", "buildx", "prune", "--force", "--filter", "id=" + ident], capture_output=True)
        assert result.returncode == 0, "CACHE_PRUNE_FAILED"
    assert containers == output(["docker", "ps", "-a", "--format", "{{.Names}} {{.ID}} {{.State}}"])
    assert images == output(["docker", "image", "ls", "--no-trunc", "--format", "{{.Repository}} {{.Tag}} {{.ID}}"])
    after = shutil.disk_usage(root).free
    print(json.dumps({"checked_at": dt.datetime.now(dt.timezone.utc).isoformat(), "status": "PASS",
        "cache_ids": ids, "certified_sha": sha, "containers_unchanged": True, "images_unchanged": True,
        "free_before": before, "free_after": after, "gained": after - before, "build_8_gib_met": after >= 8 * 1024**3}))
except Exception as error:
    print(json.dumps({"status": "BLOCKED", "error_class": type(error).__name__, "details_withheld": True}))
    raise SystemExit(1) from None
