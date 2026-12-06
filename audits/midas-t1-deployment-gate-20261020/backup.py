"""Preflight or invoke the certified MIDAS backup without reading its vault."""
import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

root = Path("/opt/purama/apps/midas")
ops = root / "ops/releases/2c792e5556b541478ba574d1f37f06661ac899e3"
mode = globals().get("HARNESS_MODE", "backup")
deployed = "f630067fcbf7a4e51aa8a111da992094e26216e5"
candidate = "9ed34672d001ad424bf6f2f8dc76597b778902b2"
rollback = "5cad23907f92c1321b2aedb5781a5c4fb79f830f"
expected_images = {
    deployed: "sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f",
    candidate: "sha256:8001ce748b9cd99aaffb1c111402db086168ca788f587bba30d5073a759a6f96",
    rollback: "sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16",
}
try:
    os.umask(0o077)
    assert mode in ("preflight", "backup"), "INVALID_HARNESS_MODE"
    assert shutil.disk_usage(root).free > 5 * 1024**3, "DISK_PRESSURE"
    for name, expected in SCRIPT_HASHES.items():
        assert hashlib.sha256((ops / name).read_bytes()).hexdigest() == expected, "BACKUP_SCRIPT_DRIFT"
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
        assert not ("backup-production.sh" in args and str(root) in args), "CONCURRENT_MIDAS_BACKUP"
    names = ["purama-midas", "purama-midas-watchdog", "purama-midas-live-worker", "purama-midas-analysis-worker"]
    containers = json.loads(subprocess.check_output(["docker", "inspect", *names], text=True))
    for row in containers:
        env = dict(line.split("=", 1) for line in row["Config"]["Env"] if "=" in line)
        assert row["Image"] == expected_images[deployed]
        assert row["State"].get("Running") is True
        assert row["State"].get("Health", {}).get("Status") == "healthy"
        assert env["LIVE_TRADING_ENABLED"] == "false"
        assert env["MIDAS_D2_DECISION"] == "A" and env["NIYAMA_LIVE_EXECUTION"] == "DENIED"
    images = {}
    for sha, expected in expected_images.items():
        images[sha] = subprocess.check_output(
            ["docker", "image", "inspect", "purama-midas:" + sha, "--format", "{{.Id}}"], text=True).strip()
        assert images[sha] == expected, "IMAGE_DIGEST_MISMATCH"
    command = ["docker", "ps", "-a", "--no-trunc", "--format", "{{.ID}} {{.Names}} {{.Image}} {{.State}}"]
    containers_before = subprocess.check_output(command, text=True)
    sql = """SELECT json_build_object(
      'authorizations',(SELECT jsonb_agg(to_jsonb(t) ORDER BY user_id,provider) FROM midas.live_trading_authorizations t),
      'risks',(SELECT jsonb_agg(to_jsonb(t) ORDER BY user_id,provider) FROM midas.user_risk_settings t),
      'halt',(SELECT trading_halted FROM public.system_settings WHERE id=1),
      'intents',(SELECT count(*) FROM midas.live_execution_intents),
      'positions',(SELECT count(*) FROM midas.live_positions));"""
    database = ["docker", "exec", "-i", "purama-midas-supabase-db-production",
                "psql", "-U", "supabase_admin", "-d", "postgres", "-At", "-v", "ON_ERROR_STOP=1"]
    financial_before = subprocess.check_output(database, input=sql, text=True)
    assert json.loads(financial_before)["halt"] is True
    if mode == "preflight":
        financial_after = subprocess.check_output(database, input=sql, text=True)
        assert financial_before == financial_after, "FINANCIAL_STATE_CHANGED"
        assert containers_before == subprocess.check_output(command, text=True), "CONTAINER_STATE_CHANGED"
        receipt = {
            "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "status": "PASS", "mode": "preflight", "backup_created": False,
            "containers_financial_state_unchanged": True, "images": images,
            "four_services_healthy": True, "live_trading_enabled": False,
            "niyama_live_execution": "DENIED", "kill_switch": "armed",
            "free_bytes": shutil.disk_usage(root).free, "deployed": False,
            "orders_sent": 0,
        }
        print(json.dumps(receipt, indent=2))
        raise SystemExit(0)
    result = subprocess.run(["bash", str(ops / "backup-production.sh")], text=True, capture_output=True)
    assert result.returncode == 0, "BACKUP_FAILED_PRIVATE_OUTPUT_WITHHELD"
    lines = [line for line in result.stdout.splitlines() if line.startswith("BACKUP_OK ")]
    assert len(lines) == 1, "BACKUP_RECEIPT_MISSING"
    target = Path(lines[0].split(" ", 1)[1])
    assert target.parent == root / "backups" and re.fullmatch(r"\d{8}T\d{6}Z", target.name)
    assert target.stat().st_mode & 0o777 == 0o700 and target.stat().st_uid == 0
    assert all(file.stat().st_mode & 0o777 == 0o600 and file.stat().st_uid == 0
               for file in target.iterdir() if file.is_file())
    for manifest in ("SHA256SUMS", "ENCRYPTED_SHA256SUMS"):
        assert subprocess.run(["sha256sum", "-c", str(target / manifest)], capture_output=True).returncode == 0
    assert len(list(target.glob("*.cms"))) == 5
    with (target / "postgres.dump").open("rb") as stream:
        listing = subprocess.run(
            ["docker", "exec", "-i", "purama-midas-supabase-db-production", "pg_restore", "--list"],
            stdin=stream, capture_output=True, text=True)
    assert listing.returncode == 0 and "midas live_trading_authorizations" in listing.stdout
    assert "midas user_risk_settings" in listing.stdout
    financial_after = subprocess.check_output(database, input=sql, text=True)
    assert financial_before == financial_after, "FINANCIAL_STATE_CHANGED"
    assert containers_before == subprocess.check_output(command, text=True), "CONTAINER_STATE_CHANGED"
    receipt = {
        "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(), "status": "PASS",
        "path": str(target), "encrypted_files": 5, "plaintext_and_cipher_checksums_valid": True,
        "directory_mode": "0700", "files_mode": "0600", "owner": "root",
        "postgres_archive_list_valid": True, "financial_tables_in_archive": True,
        "containers_financial_state_unchanged": True,
        "images": images, "free_bytes": shutil.disk_usage(root).free,
        "deployed": False, "orders_sent": 0,
    }
    print(json.dumps(receipt, indent=2))
except Exception as error:
    reason = str(error) if isinstance(error, (AssertionError, RuntimeError)) else None
    if reason and not re.fullmatch("[A-Z_]{1,100}", reason):
        reason = None
    print(json.dumps({"status": "BLOCKED", "error_class": type(error).__name__,
                      "reason": reason, "private_details_withheld": True, "deployed": False}))
    raise SystemExit(1) from None
