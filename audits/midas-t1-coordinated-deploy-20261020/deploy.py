"""Pinned four-service deployment with invariant checks and automatic image rollback."""
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import resource
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = Path("/opt/purama/apps/midas")
BASE = "813580358398ad2aea348d655d3ad9e9401e8010"
CANDIDATE = "f630067fcbf7a4e51aa8a111da992094e26216e5"
TARGETS = ["app", "watchdog", "live-worker", "analysis-worker"]
NAMES = ["purama-midas", "purama-midas-watchdog", "purama-midas-live-worker", "purama-midas-analysis-worker"]
GUARDS = {"LIVE_TRADING_ENABLED": "false", "MIDAS_D2_DECISION": "A", "NIYAMA_LIVE_EXECUTION": "DENIED"}
META = ("MIDAS_DEPLOY_ROOT", "MIDAS_IMAGE_TAG")
VAULT = ROOT / "runtime/.env"
DB = ["docker", "exec", "-i", "purama-midas-supabase-db-production", "psql",
      "-U", "supabase_admin", "-d", "postgres", "-At", "-v", "ON_ERROR_STOP=1"]
FINANCIAL_SQL = """SELECT jsonb_build_object(
 'halt',(SELECT trading_halted FROM public.system_settings WHERE id=1),
 'consents',(SELECT jsonb_agg(to_jsonb(t) ORDER BY user_id,provider) FROM midas.live_trading_authorizations t),
 'risks',(SELECT jsonb_agg(to_jsonb(t) ORDER BY user_id,provider) FROM midas.user_risk_settings t),
 'intents',(SELECT count(*) FROM midas.live_execution_intents),
 'positions',(SELECT count(*) FROM midas.live_positions))"""


def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def output(row):
    print(json.dumps(row), flush=True)


def execute(command, reason, *, data=None, env=None, timeout=60):
    result = subprocess.run(command, input=data, env=env, text=True, capture_output=True, timeout=timeout)
    require(result.returncode == 0, reason)
    return result.stdout


def snapshot():
    return dict(line.split(" ", 1) for line in execute(
        ["docker", "ps", "-a", "--no-trunc", "--format", "{{.Names}} {{.ID}} {{.Image}} {{.State}}"],
        "CONTAINER_LIST_FAILED").splitlines())


def financial_state():
    return json.loads(execute(DB, "FINANCIAL_READ_FAILED", data=FINANCIAL_SQL + ";"))


def metadata_bytes(raw, tag):
    require(tag in (BASE, CANDIDATE), "INVALID_DEPLOYMENT_TAG")
    updated = raw
    for key, value in (("MIDAS_DEPLOY_ROOT", str(ROOT / "releases" / tag)), ("MIDAS_IMAGE_TAG", tag)):
        updated, count = re.subn(rb"(?m)^" + key.encode() + rb"=[^\r\n]*",
                                key.encode() + b"=" + value.encode(), updated)
        require(count == 1, "DEPLOYMENT_METADATA_NOT_UNIQUE")
    return updated


def replace_metadata(expected, replacement):
    require(VAULT.read_bytes() == expected, "CONCURRENT_VAULT_CHANGE")
    info = VAULT.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == 0
            and stat.S_IMODE(info.st_mode) == 0o600, "UNSAFE_VAULT")
    fd, name = tempfile.mkstemp(prefix=".deployment-metadata-", dir=VAULT.parent)
    try:
        os.fchmod(fd, 0o600)
        os.fchown(fd, info.st_uid, info.st_gid)
        with os.fdopen(fd, "wb") as stream:
            stream.write(replacement)
            stream.flush()
            os.fsync(stream.fileno())
        require(VAULT.read_bytes() == expected, "CONCURRENT_VAULT_CHANGE")
        os.replace(name, VAULT)
        parent = os.open(VAULT.parent, os.O_RDONLY)
        try:
            os.fsync(parent)
        finally:
            os.close(parent)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def compose(tag, arguments):
    release = ROOT / "releases" / tag
    env = dict(os.environ, MIDAS_DEPLOY_ROOT=str(release), MIDAS_IMAGE_TAG=tag, **GUARDS)
    return execute(["docker", "compose", "--project-name", "purama-midas", "--env-file", str(VAULT),
                    "-f", str(release / "source/deploy/ovh/compose.yaml"), *arguments],
                   "COMPOSE_FAILED", env=env, timeout=180)


def check_runtime(tag, expected_envs, wait=False):
    deadline = time.monotonic() + (180 if wait else 0)
    while True:
        states = json.loads(execute(["docker", "inspect", *NAMES], "CONTAINER_INSPECT_FAILED"))
        if all(row["State"].get("Health", {}).get("Status") == "healthy" for row in states):
            break
        require(wait and time.monotonic() < deadline, "HEALTH_TIMEOUT")
        output({"phase": "waiting_health", "healthy": sum(
            row["State"].get("Health", {}).get("Status") == "healthy" for row in states)})
        time.sleep(5)
    for row in states:
        actual = dict(line.split("=", 1) for line in row["Config"]["Env"] if "=" in line)
        require(row["Config"]["Image"] == "purama-midas:" + tag, "RUNTIME_IMAGE_MISMATCH")
        require(all(actual.get(k) == v for k, v in GUARDS.items()), "RUNTIME_GUARD_CHANGED")
        prior = expected_envs[row["Name"].lstrip("/")]
        require({k: v for k, v in actual.items() if k not in META} ==
                {k: v for k, v in prior.items() if k not in META}, "RUNTIME_ENVIRONMENT_DRIFT")
    return [{"name": row["Name"], "health": row["State"]["Health"]["Status"],
             "image": row["Config"]["Image"], "restarts": row["RestartCount"]} for row in states]


resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
os.umask(0o077)
check_only = "--check-only" in sys.argv
metadata_changed = False
rollout_started = False
migration_applied = False
lock = None
phase = "authorization"
try:
    now = dt.datetime.now(dt.timezone.utc)
    require(ACK["status"] == "AUTHORIZED_COORDINATED_WINDOW", "ACK_MISSING")
    require(dt.datetime.fromisoformat(ACK["window_start_utc"]) <= now <
            dt.datetime.fromisoformat(ACK["window_end_utc"]) - dt.timedelta(minutes=15), "WINDOW_INVALID")
    require(ACK["candidate"] == CANDIDATE and ACK["rollback"] == BASE and ACK["services"] == TARGETS,
            "ACK_SCOPE_MISMATCH")
    require(shutil.disk_usage(ROOT).free >= 5 * 1024**3, "DISK_PRESSURE")
    require(int(next(line.split()[1] for line in Path("/proc/meminfo").read_text().splitlines()
                     if line.startswith("MemAvailable:"))) * 1024 >= 1024**3, "MEMORY_PRESSURE")
    phase = "maintenance"
    for p in Path("/proc").iterdir():
        if not p.name.isdigit() or int(p.name) == os.getpid():
            continue
        try:
            parts = (p / "cmdline").read_bytes().split(b"\0")
            executable = Path(parts[0].decode()).name
            args = " ".join(part.decode(errors="replace") for part in parts)
        except (OSError, IndexError):
            continue
        require(not (executable in ("apt", "apt-get", "dpkg", "pg_basebackup") or
                     executable in ("docker", "docker-compose", "docker-buildx") and
                     re.search(r"\b(build|buildx|up|down|restart|stop|start|prune|rm|pull|load)\b", args)),
                "CONCURRENT_MAINTENANCE")
    phase = "baseline"
    if not check_only:
        lock = os.open(ROOT / "runtime/.metaapi-rotation.lock", os.O_RDWR | os.O_NOFOLLOW)
        info = os.fstat(lock)
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == 0
                and stat.S_IMODE(info.st_mode) == 0o600, "UNSAFE_LOCK")
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    raw = VAULT.read_bytes()
    values = dict(line.split("=", 1) for line in raw.decode().splitlines()
                  if "=" in line and not line.startswith("#"))
    require(values["MIDAS_IMAGE_TAG"] == BASE and values["LIVE_TRADING_ENABLED"] == "false", "BASELINE_CHANGED")
    new_raw = metadata_bytes(raw, CANDIDATE)
    require(metadata_bytes(new_raw, BASE) == raw, "NON_METADATA_VAULT_DIFFERENCE")
    before = snapshot()
    before_states = json.loads(execute(["docker", "inspect", *NAMES], "CONTAINER_INSPECT_FAILED"))
    expected_envs = {row["Name"].lstrip("/"): dict(line.split("=", 1) for line in row["Config"]["Env"] if "=" in line)
                     for row in before_states}
    check_runtime(BASE, expected_envs)
    before_financial = financial_state()
    require(before_financial["halt"] is True and before_financial["intents"] == 0
            and before_financial["positions"] == 0, "FINANCIAL_BASELINE_UNEXPECTED")
    staging = ROOT / "staging/runtime/.env"
    staging_hash = hashlib.sha256(staging.read_bytes()).digest()
    backup = Path(ACK["backup"])
    require(backup.parent == ROOT / "backups" and backup.stat().st_mode & 0o777 == 0o700, "BACKUP_INVALID")
    backup_time = dt.datetime.strptime(backup.name, "%Y%m%dT%H%M%SZ").replace(tzinfo=dt.timezone.utc)
    require(0 <= (now - backup_time).total_seconds() <= 7200, "BACKUP_TOO_OLD")
    for manifest in ("SHA256SUMS", "ENCRYPTED_SHA256SUMS"):
        execute(["sha256sum", "-c", str(backup / manifest)], "BACKUP_INTEGRITY_FAILED")
    for tag, expected in ((BASE, ACK["rollback_image"]), (CANDIDATE, ACK["candidate_image"])):
        require(execute(["docker", "image", "inspect", "purama-midas:" + tag, "--format", "{{.Id}}"],
                        "IMAGE_MISSING").strip() == expected, "IMAGE_DRIFT")
        config = json.loads(compose(tag, ["config", "--format", "json"]))
        for service in TARGETS:
            require(all(config["services"][service]["environment"].get(k) == v for k, v in GUARDS.items()),
                    "COMPOSE_GUARD_CHANGED")
    migration = ROOT / "releases" / CANDIDATE / "source/supabase/migrations" / ACK["compatible_migration"]
    require(hashlib.sha256(migration.read_bytes()).hexdigest() == MIGRATION_SHA256, "MIGRATION_DRIFT")
    if check_only:
        output({"status": "PASS_CHECK_ONLY", "ack_verified": True, "backup_verified": True,
                "metadata_only_replacement_verified": True, "images_verified": True,
                "migration_verified": True, "writes": 0, "orders": 0})
        raise SystemExit(0)
    phase = "migration"
    guard_expression = FINANCIAL_SQL.removeprefix("SELECT ")
    sql = ("BEGIN; SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='30s';\n"
           "CREATE TEMP TABLE midas_deploy_financial_before ON COMMIT DROP AS " + FINANCIAL_SQL + " AS state;\n"
           + migration.read_text() +
           "\nDO $audit$ BEGIN IF (SELECT state FROM midas_deploy_financial_before) IS DISTINCT FROM (" +
           FINANCIAL_SQL + ") THEN RAISE EXCEPTION 'financial state changed'; END IF; END $audit$;\nCOMMIT;")
    execute(DB, "MIGRATION_TRANSACTION_FAILED", data=sql)
    migration_applied = True
    output({"phase": "migration_applied", "migration": ACK["compatible_migration"], "financial_rows_unchanged": True})
    phase = "metadata"
    replace_metadata(raw, new_raw)
    metadata_changed = True
    output({"phase": "rollout_start", "candidate": CANDIDATE, "services": TARGETS, "live": False})
    phase = "rollout"
    rollout_started = True
    compose(CANDIDATE, ["up", "-d", "--no-build", "--no-deps", "--force-recreate", *TARGETS])
    states = check_runtime(CANDIDATE, expected_envs, wait=True)
    phase = "invariants"
    require(VAULT.read_bytes() == new_raw, "VAULT_DRIFT")
    require(hashlib.sha256(staging.read_bytes()).digest() == staging_hash, "STAGING_DRIFT")
    require(financial_state() == before_financial, "FINANCIAL_STATE_DRIFT")
    after = snapshot()
    require({k: v for k, v in before.items() if k not in NAMES} ==
            {k: v for k, v in after.items() if k not in NAMES}, "OTHER_CONTAINER_DRIFT")
    phase = "preflight"
    release = ROOT / "releases" / CANDIDATE
    preflight = execute(["bash", str(release / "source/deploy/ovh/production-preflight.sh")], "PREFLIGHT_FAILED",
                        env=dict(os.environ, MIDAS_DEPLOY_ROOT=str(release), MIDAS_IMAGE_TAG=CANDIDATE, **GUARDS))
    require("PREFLIGHT_OK" in preflight and not any(line.startswith("FAIL ") for line in preflight.splitlines()),
            "PREFLIGHT_FAILED")
    phase = "public"
    for path in ("/login", "/api/status"):
        with urllib.request.urlopen("https://midas.purama.dev" + path, timeout=20) as response:
            require(response.status == 200, "PUBLIC_HTTPS_FAILED")
    receipt = {"status": "PASS_DEPLOYMENT", "checked_at": dt.datetime.now(dt.timezone.utc).isoformat(),
               "candidate": CANDIDATE, "services": states, "backup": str(backup),
               "migration_applied": ACK["compatible_migration"], "secret_values_unchanged": True,
               "financial_state_unchanged": True, "staging_unchanged": True, "other_containers_unchanged": True,
               "live_enabled": False, "preflight": "PREFLIGHT_OK",
               "preflight_pass_count": sum(line.startswith("PASS ") for line in preflight.splitlines()),
               "https": 200, "api": 200, "tls_verified": True, "rollback_executed": False, "orders_sent": 0}
    with (ROOT / "runtime/deployment-f630067-20261020.json").open("x") as stream:
        json.dump(receipt, stream, indent=2)
        stream.write("\n")
    output(receipt)
except Exception as error:
    reason = str(error) if isinstance(error, RuntimeError) and re.fullmatch("[A-Z_]{1,100}", str(error)) else type(error).__name__
    output({"status": "FAIL", "phase": phase, "reason": reason, "rollout_started": rollout_started,
            "migration_applied": migration_applied, "private_details_withheld": True})
    if metadata_changed or rollout_started:
        try:
            if metadata_changed:
                replace_metadata(new_raw, raw)
            if rollout_started:
                compose(BASE, ["up", "-d", "--no-build", "--no-deps", "--force-recreate", *TARGETS])
                check_runtime(BASE, expected_envs, wait=True)
            require(financial_state() == before_financial, "ROLLBACK_FINANCIAL_DRIFT")
            output({"rollback": "PASS", "image": BASE, "secrets_preserved": True,
                    "stricter_migration_preserved": migration_applied, "orders_sent": 0})
        except Exception as rollback_error:
            output({"rollback": "BLOCKED", "error_class": type(rollback_error).__name__, "private_details_withheld": True})
    raise SystemExit(1) from None
finally:
    if lock is not None:
        os.close(lock)
