"""Reload the four MIDAS services after token-only rotation; automatic token rollback."""
import datetime as dt
import fcntl
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import resource
import stat
import subprocess
import sys
import time
import urllib.request

def emit(row):
    print(json.dumps(row), flush=True)

def containers():
    return dict(line.split(" ", 1) for line in subprocess.check_output(
        ["docker", "ps", "-a", "--format", "{{.Names}} {{.ID}} {{.State}}"], text=True).splitlines())

def database_state():
    sql = f"""SELECT json_build_object(
      'halt',(SELECT trading_halted FROM public.system_settings WHERE id=1),
      'consents',(SELECT json_agg(row_to_json(a) ORDER BY provider)
        FROM midas.live_trading_authorizations a WHERE user_id='{rotation.OWNER}'),
      'risk',(SELECT json_agg(row_to_json(r) ORDER BY provider)
        FROM midas.user_risk_settings r WHERE user_id='{rotation.OWNER}'));"""
    return json.loads(subprocess.check_output(["docker", "exec", "purama-midas-supabase-db-production",
        "psql", "-U", "supabase_admin", "-d", "postgres", "-At", "-c", sql], text=True))

def healthy():
    for attempt in range(75):
        states = json.loads(subprocess.check_output(["docker", "inspect", *rotation.CONTAINERS], text=True))
        if all(s["State"].get("Health", {}).get("Status") == "healthy" for s in states):
            return states
        if attempt % 10 == 0:
            emit({"phase": "health_wait", "healthy": sum(s["State"].get("Health", {}).get("Status") == "healthy" for s in states)})
        time.sleep(2)
    raise ValueError("HEALTH_TIMEOUT")

resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
os.umask(0o077)
runtime = rotation.ROOT / "runtime"
backup = Path(sys.argv[1])
lock = os.open(runtime / ".metaapi-rotation.lock", os.O_RDWR | os.O_NOFOLLOW)
reload_started = False
try:
    info = os.fstat(lock)
    rotation.require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == 0
        and stat.S_IMODE(info.st_mode) == 0o600, "UNSAFE_LOCK")
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    raw = rotation.private_read(runtime / ".env")
    env = rotation.parse_vault(raw)
    rotation.require(backup.parent == runtime and backup.name.startswith("metaapi-rotation-") and not backup.is_symlink(), "BACKUP_PATH")
    rotation.require(backup.stat().st_uid == 0 and stat.S_IMODE(backup.stat().st_mode) == 0o700, "BACKUP_PERMISSIONS")
    old = rotation.private_read(backup / "previous-token.secret", 4096).decode()
    receipt = json.loads(rotation.private_read(backup / "receipt.json"))
    candidate = rotation.private_read(runtime / "metaapi-token.secret", 4096)
    rotation.require(hmac.compare_digest(candidate.decode(), env["METAAPI_TOKEN"]), "CANDIDATE_NOT_ACTIVE")
    rotation.require(hmac.compare_digest(hashlib.sha256(candidate).hexdigest(), receipt["candidate_sha256"])
        and env["METAAPI_ACCOUNT_ID"] == receipt["account"] and env["METAAPI_REGION"] == receipt["region"], "BACKUP_RECEIPT")
    rotation.require(not hmac.compare_digest(old, candidate.decode()), "OLD_TOKEN_NOT_DISTINCT")
    rotation.protected_runtime(env)
    for path in Path("/proc").iterdir():
        if not path.name.isdigit():
            continue
        try:
            parts = (path / "cmdline").read_bytes().split(b"\0")
            name, args = Path(parts[0].decode()).name, b" ".join(parts).decode(errors="replace")
        except (OSError, IndexError):
            continue
        rotation.require(not (name in ("apt", "apt-get", "dpkg") or name == "docker"
            and re.search(r"\b(build|buildx|compose|prune)\b", args)), "CONCURRENT_MAINTENANCE")
    release = Path(env["MIDAS_DEPLOY_ROOT"])
    rotation.require(release.parent == rotation.ROOT / "releases"
        and env["MIDAS_IMAGE_TAG"] == "813580358398ad2aea348d655d3ad9e9401e8010", "DEPLOYMENT_CHANGED")
    child = {**os.environ, "MIDAS_DEPLOY_ROOT": str(release),
        "MIDAS_IMAGE_TAG": env["MIDAS_IMAGE_TAG"], "LIVE_TRADING_ENABLED": "false"}
    compose = ["docker", "compose", "--project-name", "purama-midas", "--env-file", str(runtime / ".env"),
        "-f", str(release / "source/deploy/ovh/compose.yaml")]
    rotation.require(subprocess.run(compose + ["config", "--quiet"], env=child, capture_output=True).returncode == 0, "COMPOSE_INVALID")
    before = containers()
    db_before = database_state()
    staging_before = rotation.private_read(rotation.ROOT / "staging/runtime/.env")
    emit({"phase": "recreate", "services": ["app", "watchdog", "live-worker", "analysis-worker"],
          "image_unchanged": True, "backup_root_only": True, "live_enabled": False})
    reload_started = True
    result = subprocess.run(compose + ["up", "-d", "--no-build", "--no-deps", "--force-recreate",
        "app", "watchdog", "live-worker", "analysis-worker"], env=child, capture_output=True)
    rotation.require(result.returncode == 0, "COMPOSE_RELOAD_FAILED")
    states = healthy()
    for state in states:
        actual = dict(item.split("=", 1) for item in state["Config"]["Env"] if "=" in item)
        rotation.require(all(actual.get(k) == v for k, v in rotation.GUARDS.items())
            and hmac.compare_digest(actual.get("METAAPI_TOKEN", ""), candidate.decode())
            and state["Config"]["Image"] == "purama-midas:" + env["MIDAS_IMAGE_TAG"], "SERVICE_VERIFY_FAILED")
    rotation.require(raw == rotation.private_read(runtime / ".env"), "VAULT_CHANGED")
    rotation.require(staging_before == rotation.private_read(rotation.ROOT / "staging/runtime/.env"), "STAGING_CHANGED")
    rotation.require(db_before == database_state(), "FINANCIAL_STATE_CHANGED")
    after = containers()
    rotation.require({k: v for k, v in before.items() if k not in rotation.CONTAINERS} ==
        {k: v for k, v in after.items() if k not in rotation.CONTAINERS}, "FOREIGN_CONTAINER_DRIFT")
    preflight = subprocess.run(["bash", str(release / "source/deploy/ovh/production-preflight.sh")],
        env=child, capture_output=True, text=True)
    rotation.require(preflight.returncode == 0 and "PREFLIGHT_OK" in preflight.stdout
        and not any(line.startswith("FAIL ") for line in preflight.stdout.splitlines()), "PREFLIGHT_FAILED")
    with urllib.request.urlopen("https://midas.purama.dev/login", timeout=15) as response:
        rotation.require(response.status == 200, "HTTPS_FAILED")
    rotation.protected_runtime(env)
    emit({"status": "PASS", "checked_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "services_healthy": 4, "token_loaded": True, "candidate_active": True,
        "old_token_backup": str(backup), "backup_verified": True, "rollback_executed": False,
        "risk_and_consents_unchanged": True, "staging_unchanged": True, "other_containers_unchanged": True,
        "preflight": "PREFLIGHT_OK", "preflight_pass_count": sum(s.startswith("PASS ") for s in preflight.stdout.splitlines()),
        "https_login": 200, "tls_verification_enabled": True, "live_enabled": False,
        "image": env["MIDAS_IMAGE_TAG"], "trade_endpoint_calls": 0})
except Exception as error:
    reason = str(error) if isinstance(error, ValueError) and re.fullmatch(r"[A-Z0-9_]+", str(error)) else type(error).__name__
    emit({"status": "FAIL", "reason": reason, "reload_started": reload_started, "details_withheld": True})
    if reload_started:
        try:
            rotation.rollback_token(runtime, backup)
            result = subprocess.run(compose + ["up", "-d", "--no-build", "--no-deps", "--force-recreate",
                "app", "watchdog", "live-worker", "analysis-worker"], env=child, capture_output=True)
            rotation.require(result.returncode == 0, "ROLLBACK_RELOAD_FAILED")
            healthy()
            emit({"rollback": "PASS", "live_enabled": False})
        except Exception as rollback_error:
            emit({"rollback": "BLOCKED", "error_class": type(rollback_error).__name__, "details_withheld": True})
    raise SystemExit(1) from None
finally:
    os.close(lock)
