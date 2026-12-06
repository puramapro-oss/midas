"""Fail-closed four-service promotion for the exact autonomous-engine image."""
import datetime as dt
import fcntl
import hashlib
import json
import math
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
CANDIDATE = "6356c2b9478bc730523c72c98f6a9f53a164e825"
CANDIDATE_ROOT = Path("/srv/purama-data/midas-candidate-builds") / CANDIDATE / "context"
CANDIDATE_IMAGE = "sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3"
ROLLBACK = "a0cb6abf18f863d7ef9c72e4649973aebff36099"
ROLLBACK_ROOT = ROOT / "releases" / ROLLBACK
ROLLBACK_IMAGE = "sha256:c187ea3ddb3cfcbd5ff6393bf9d06b94cf207c339ab0a494d0d6f69049f0407f"
PROPOSAL_SHA256 = "34727302661de9f5ba3857f58613603d68c00b98920db616510cfd483c1ebd81"
ARCHIVE_SHA256 = "e7f678a69a9b7920ca2abc6ca87d18e0deaab2208d40c0068f09ea22a47f7926"
PUBLIC_ORIGIN = "https://midas.purama.dev"
TARGETS = ["app", "watchdog", "live-worker", "analysis-worker"]
NAMES = ["purama-midas", "purama-midas-watchdog", "purama-midas-live-worker", "purama-midas-analysis-worker"]
GUARDS = {"LIVE_TRADING_ENABLED": "false", "MIDAS_D2_DECISION": "A", "NIYAMA_LIVE_EXECUTION": "DENIED"}
MIN_ROOT_FREE = 8 * 1024**3
PRE_ROLLOUT_MARGIN = 64 * 1024**2
VAULT = ROOT / "runtime/.env"
BACKUP = ROOT / "backups/20261026T140009Z"
META = ("MIDAS_DEPLOY_ROOT", "MIDAS_IMAGE_TAG")
MIGRATIONS = {
    "20261020170000_stripe_webhook_ledger.sql": "a069c872885098168f24ea78fd6e582819062393126451eee41f78e2b602d09f",
    "20261020190000_live_execution_identity_guards.sql": "539361fb69bd22ac81a8d91a59c3fe61661fda5beaf5ccd014c85e17277fadf1",
    "20261025093000_client_legal_write_boundary.sql": "050bc6438640ab9fb97e203b1fc468802f1bb2b01613516b54354639bcde1829",
    "20261025120000_live_execution_state_machine.sql": "287f804a5f9b05cabafa0f6f9005fa276aca234f14a00aebda288c018d892789",
}
DB = ["docker", "exec", "-i", "purama-midas-supabase-db-production", "psql", "-X", "-U", "supabase_admin", "-d", "postgres", "-At", "-v", "ON_ERROR_STOP=1"]
FINANCIAL_SQL = """SELECT jsonb_build_object(
 'halt',(SELECT trading_halted FROM public.system_settings WHERE id=1),
 'consents',(SELECT jsonb_agg(to_jsonb(t) ORDER BY user_id,provider) FROM midas.live_trading_authorizations t),
 'risks',(SELECT jsonb_agg(to_jsonb(t) ORDER BY user_id,provider) FROM midas.user_risk_settings t),
 'intents',(SELECT count(*) FROM midas.live_execution_intents),
 'positions',(SELECT count(*) FROM midas.live_positions))"""


def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def run(command, reason, *, data=None, env=None, timeout=120):
    result = subprocess.run(command, input=data, env=env, text=True, capture_output=True, timeout=timeout)
    require(result.returncode == 0, reason)
    return result.stdout


def run_logs(command, reason, *, timeout=120):
    result = subprocess.run(command, text=True, capture_output=True, timeout=timeout)
    require(result.returncode == 0, reason)
    return result.stdout + result.stderr


def reconciliation_ok(logs):
    for line in logs.splitlines():
        try:
            row = json.loads(line)
        except json.JSONDecodeError:
            continue
        if (row.get("component") == "midas-live-worker" and row.get("ok") is True and
                row.get("status") == 200 and row.get("liveTradingEnabled") is False):
            return True
    return False


def parse_heartbeat_age(value):
    age = float(value)
    require(math.isfinite(age) and 0 <= age <= 60000, "LIVE_HEARTBEAT_STALE")
    return age


def wait_reconciliation():
    deadline = time.monotonic() + 60
    while True:
        logs = run_logs(["docker", "logs", "--since", "5m", "purama-midas-live-worker"], "LOG_READ_FAILED")
        require(re.search(r"(?i)(fatal|panic|uncaught exception)", logs) is None, "LIVE_WORKER_FATAL_LOG")
        if reconciliation_ok(logs):
            heartbeat_age = parse_heartbeat_age(run([
                "docker", "exec", "purama-midas-live-worker", "node", "-e",
                "const s=require('node:fs').statSync('/tmp/midas-live-worker.heartbeat');process.stdout.write(String(Date.now()-s.mtimeMs))",
            ], "LIVE_HEARTBEAT_READ_FAILED").strip())
            return heartbeat_age
        require(time.monotonic() < deadline, "LIVE_RECONCILIATION_MISSING")
        time.sleep(5)


def emit(row):
    print(json.dumps(row, sort_keys=True), flush=True)


def sha256_file(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def validate_ack(ack, now):
    require(ack.get("status") == "AUTHORIZED_COORDINATED_WINDOW", "ACK_MISSING")
    start = dt.datetime.fromisoformat(ack["window_start_utc"])
    end = dt.datetime.fromisoformat(ack["window_end_utc"])
    require(start <= now < end - dt.timedelta(minutes=15), "WINDOW_INVALID")
    require(ack.get("identity") == "Matiss Dornier", "ACK_IDENTITY_MISMATCH")
    require(ack.get("proposal_sha256") == PROPOSAL_SHA256, "ACK_PROPOSAL_MISMATCH")
    require(ack.get("candidate") == CANDIDATE and ack.get("candidate_image") == CANDIDATE_IMAGE, "ACK_CANDIDATE_MISMATCH")
    require(ack.get("rollback") == ROLLBACK and ack.get("rollback_image") == ROLLBACK_IMAGE, "ACK_ROLLBACK_MISMATCH")
    require(ack.get("services") == TARGETS and ack.get("migrations") == "verify_exact_four_no_replay", "ACK_SCOPE_MISMATCH")


def validate_vault_baseline(values):
    require(values.get("MIDAS_IMAGE_TAG") == ROLLBACK, "BASELINE_CHANGED")
    require(values.get("LIVE_TRADING_ENABLED") == "false", "RUNTIME_GUARD_CHANGED")


def inspect_runtime():
    return json.loads(run(["docker", "inspect", *NAMES], "CONTAINER_INSPECT_FAILED"))


def env_map(row):
    return dict(item.split("=", 1) for item in row["Config"]["Env"] if "=" in item)


def validate_runtime(rows, tag, image, expected_envs):
    require(len(rows) == 4, "RUNTIME_SERVICE_COUNT")
    for row in rows:
        name = row["Name"].lstrip("/")
        require(name in NAMES, "RUNTIME_SERVICE_SCOPE")
        require(row["State"].get("Health", {}).get("Status") == "healthy", "HEALTH_TIMEOUT")
        require(row["RestartCount"] == 0, "RUNTIME_RESTARTED")
        require(row["Image"] == image and row["Config"]["Image"] == "purama-midas:" + tag, "RUNTIME_IMAGE_MISMATCH")
        actual = env_map(row)
        require(all(actual.get(key) == value for key, value in GUARDS.items()), "RUNTIME_GUARD_CHANGED")
        prior = expected_envs[name]
        require({k: v for k, v in actual.items() if k not in META} == {k: v for k, v in prior.items() if k not in META}, "RUNTIME_ENVIRONMENT_DRIFT")


def snapshot():
    return dict(line.split(" ", 1) for line in run(["docker", "ps", "-a", "--no-trunc", "--format", "{{.Names}} {{.ID}} {{.Image}} {{.State}}"], "CONTAINER_LIST_FAILED").splitlines())


def financial_state():
    return json.loads(run(DB, "FINANCIAL_READ_FAILED", data=FINANCIAL_SQL + ";"))


def registry():
    query = "SELECT filename,checksum,count(*) FROM public.midas_schema_migrations WHERE filename IN (" + ",".join(repr(name) for name in MIGRATIONS) + ") GROUP BY filename,checksum ORDER BY filename;"
    rows = {}
    for line in run(DB, "MIGRATION_REGISTRY_READ_FAILED", data=query).splitlines():
        name, digest, count = line.split("|", 2)
        require(name not in rows and count == "1", "MIGRATION_DUPLICATE")
        rows[name] = digest
    require(rows == MIGRATIONS, "MIGRATION_REGISTRY_DRIFT")
    return rows


def migration_objects():
    query = """SELECT jsonb_build_object(
      'ledger',to_regclass('midas.stripe_webhook_events') IS NOT NULL,
      'ledger_rls',(SELECT relrowsecurity FROM pg_class WHERE oid='midas.stripe_webhook_events'::regclass),
      'claim',to_regprocedure('midas.claim_stripe_webhook_event(text,text,text,text,uuid)') IS NOT NULL,
      'guarded',EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='midas' AND p.proname='prepare_live_execution_intent_guarded'),
      'legal',EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='midas' AND p.proname='schedule_account_deletion'),
      'state_trigger',EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='enforce_live_execution_state_transition' AND NOT tgisinternal));"""
    objects = json.loads(run(DB, "MIGRATION_OBJECT_READ_FAILED", data=query))
    require(all(objects.values()), "MIGRATION_OBJECT_MISSING")
    return objects


def maintenance_conflict(executable, arguments):
    return executable in ("apt", "apt-get", "dpkg", "pg_basebackup") or (
        executable in ("docker", "docker-compose", "docker-buildx") and
        re.search(r"\b(build|buildx|up|down|restart|stop|start|prune|rm|pull|load)\b", arguments) is not None)


def metadata_bytes(raw, root, tag):
    updated = raw
    for key, value in (("MIDAS_DEPLOY_ROOT", str(root)), ("MIDAS_IMAGE_TAG", tag)):
        updated, count = re.subn(rb"(?m)^" + key.encode() + rb"=[^\r\n]*", key.encode() + b"=" + value.encode(), updated)
        require(count == 1, "DEPLOYMENT_METADATA_NOT_UNIQUE")
    return updated


def replace_metadata(expected, replacement):
    require(VAULT.read_bytes() == expected, "CONCURRENT_VAULT_CHANGE")
    info = VAULT.lstat()
    require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == 0 and stat.S_IMODE(info.st_mode) == 0o600, "UNSAFE_VAULT")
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


def compose(root, tag, arguments):
    env = dict(os.environ, MIDAS_DEPLOY_ROOT=str(root), MIDAS_IMAGE_TAG=tag, **GUARDS)
    return run(["docker", "compose", "--project-name", "purama-midas", "--env-file", str(VAULT), "-f", str(root / "source/deploy/ovh/compose.yaml"), *arguments], "COMPOSE_FAILED", env=env, timeout=300)


def wait_runtime(tag, image, expected_envs):
    deadline = time.monotonic() + 180
    while True:
        rows = inspect_runtime()
        try:
            validate_runtime(rows, tag, image, expected_envs)
            return rows
        except RuntimeError as error:
            if str(error) not in ("HEALTH_TIMEOUT", "RUNTIME_RESTARTED") or time.monotonic() >= deadline:
                raise
            time.sleep(5)


def main(ack):
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    os.umask(0o077)
    lock = None
    metadata_changed = False
    rollout_started = False
    phase = "authorization"
    try:
        now = dt.datetime.now(dt.timezone.utc)
        validate_ack(ack, now)
        require(shutil.disk_usage("/").free >= MIN_ROOT_FREE + PRE_ROLLOUT_MARGIN, "DISK_PRESSURE")
        for process in Path("/proc").iterdir():
            if not process.name.isdigit() or int(process.name) == os.getpid():
                continue
            try:
                parts = (process / "cmdline").read_bytes().split(b"\0")
                executable = Path(parts[0].decode()).name
                arguments = " ".join(part.decode(errors="replace") for part in parts)
            except (OSError, IndexError):
                continue
            require(not maintenance_conflict(executable, arguments), "CONCURRENT_MAINTENANCE")
        lock = os.open(ROOT / "runtime/.metaapi-rotation.lock", os.O_RDWR | os.O_NOFOLLOW)
        lock_info = os.fstat(lock)
        require(stat.S_ISREG(lock_info.st_mode) and lock_info.st_nlink == 1 and lock_info.st_uid == 0
                and stat.S_IMODE(lock_info.st_mode) == 0o600, "UNSAFE_LOCK")
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        raw = VAULT.read_bytes()
        values = dict(line.split("=", 1) for line in raw.decode().splitlines() if "=" in line and not line.startswith("#"))
        validate_vault_baseline(values)
        candidate_raw = metadata_bytes(raw, CANDIDATE_ROOT, CANDIDATE)
        require(metadata_bytes(candidate_raw, ROLLBACK_ROOT, ROLLBACK) == raw, "NON_METADATA_VAULT_DIFFERENCE")
        before = snapshot()
        before_rows = inspect_runtime()
        expected_envs = {row["Name"].lstrip("/"): env_map(row) for row in before_rows}
        validate_runtime(before_rows, ROLLBACK, ROLLBACK_IMAGE, expected_envs)
        before_financial = financial_state()
        require(before_financial["halt"] is True and before_financial["intents"] == 0 and before_financial["positions"] == 0, "FINANCIAL_BASELINE_UNEXPECTED")
        registry()
        migration_objects()
        for manifest in ("SHA256SUMS", "ENCRYPTED_SHA256SUMS"):
            result = subprocess.run(["sha256sum", "-c", manifest], cwd=BACKUP, text=True, capture_output=True)
            require(result.returncode == 0, "BACKUP_INTEGRITY_FAILED")
        archive = CANDIDATE_ROOT.parent / "output" / ("purama-midas-" + CANDIDATE + ".docker.tar")
        require(sha256_file(archive) == ARCHIVE_SHA256, "ARCHIVE_DRIFT")
        for tag, image in ((CANDIDATE, CANDIDATE_IMAGE), (ROLLBACK, ROLLBACK_IMAGE)):
            actual = run(["docker", "image", "inspect", "purama-midas:" + tag, "--format", "{{.Id}}"], "IMAGE_MISSING").strip()
            require(actual == image, "IMAGE_DRIFT")
        compose(CANDIDATE_ROOT, CANDIDATE, ["config", "--quiet"])
        phase = "rollout"
        replace_metadata(raw, candidate_raw)
        metadata_changed = True
        rollout_started = True
        emit({"phase": "rollout_start", "candidate": CANDIDATE, "services": TARGETS, "migrations_replayed": 0, "orders_sent": 0})
        compose(CANDIDATE_ROOT, CANDIDATE, ["up", "-d", "--no-build", "--no-deps", "--force-recreate", *TARGETS])
        rows = wait_runtime(CANDIDATE, CANDIDATE_IMAGE, expected_envs)
        phase = "postflight"
        require(VAULT.read_bytes() == candidate_raw, "VAULT_DRIFT")
        require(financial_state() == before_financial, "FINANCIAL_STATE_DRIFT")
        registry()
        migration_objects()
        require(shutil.disk_usage("/").free >= MIN_ROOT_FREE, "POST_ROLLOUT_DISK_PRESSURE")
        after = snapshot()
        require({k: v for k, v in before.items() if k not in NAMES} == {k: v for k, v in after.items() if k not in NAMES}, "OTHER_CONTAINER_DRIFT")
        heartbeat_age = wait_reconciliation()
        for path in ("/", "/api/status"):
            with urllib.request.urlopen(PUBLIC_ORIGIN + path, timeout=20) as response:
                require(response.status == 200, "PUBLIC_HTTPS_FAILED")
        receipt = {"status": "PASS_AUTONOMOUS_ENGINE_DEPLOYMENT", "checked_at": dt.datetime.now(dt.timezone.utc).isoformat(), "candidate": CANDIDATE, "candidate_image": CANDIDATE_IMAGE, "services": [{"name": row["Name"].lstrip("/"), "image": row["Image"], "health": row["State"]["Health"]["Status"], "restarts": row["RestartCount"]} for row in rows], "migrations_replayed": 0, "migrations_registered_exact": 4, "financial_state_unchanged": True, "other_containers_unchanged": True, "live_worker_heartbeat_age_ms": heartbeat_age, "live_trading_enabled": False, "niyama_live_execution": "DENIED", "https": 200, "api": 200, "rollback_preserved": True, "orders_sent": 0, "root_free_bytes": shutil.disk_usage("/").free, "minimum_root_free_bytes": MIN_ROOT_FREE}
        stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        receipt_path = ROOT / ("runtime/autonomous-engine-deployment-" + stamp + ".json")
        with receipt_path.open("x", encoding="utf-8") as stream:
            stream.write(json.dumps(receipt, indent=2) + "\n")
        emit(receipt)
    except Exception as error:
        reason = str(error) if isinstance(error, RuntimeError) and re.fullmatch(r"[A-Z_]{1,100}", str(error)) else type(error).__name__
        emit({"status": "FAIL", "phase": phase, "reason": reason, "rollout_started": rollout_started, "private_details_withheld": True})
        if metadata_changed or rollout_started:
            try:
                if metadata_changed:
                    replace_metadata(candidate_raw, raw)
                if rollout_started:
                    compose(ROLLBACK_ROOT, ROLLBACK, ["up", "-d", "--no-build", "--no-deps", "--force-recreate", *TARGETS])
                    wait_runtime(ROLLBACK, ROLLBACK_IMAGE, expected_envs)
                require(financial_state() == before_financial, "ROLLBACK_FINANCIAL_DRIFT")
                emit({"rollback": "PASS", "image": ROLLBACK_IMAGE, "migrations_preserved": True, "orders_sent": 0})
            except Exception as rollback_error:
                emit({"rollback": "BLOCKED", "error_class": type(rollback_error).__name__, "private_details_withheld": True})
        raise SystemExit(1) from None
    finally:
        if lock is not None:
            os.close(lock)


if __name__ == "__main__":
    main(ACK)
