"""Fail-closed MIDAS resume from the active rollback after migrations.

ACK is injected by run-resume-v4.py. This program never applies migrations.
"""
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
CURRENT = "5cad23907f92c1321b2aedb5781a5c4fb79f830f"
CANDIDATE = "6b59ae690b2718cce4149f4b14f93479b0a2b86e"
ROLLBACK = CURRENT
CURRENT_IMAGE = "sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16"
CANDIDATE_IMAGE = "sha256:4f5fbfbb89d4a319d4336aaf8ac6c3686b2879c44a50af5e5121497f0f3e305a"
PROPOSAL_SHA256 = "4effb4f7af52bcf47a733624b2c487193b2215087beca1c365c1fca3f5a6e14c"
PUBLIC_ORIGIN = "https://midas.purama.dev"
EXPECTED_NODE = "24.22.0"
TARGETS = ["app", "watchdog", "live-worker", "analysis-worker"]
NAMES = ["purama-midas", "purama-midas-watchdog", "purama-midas-live-worker", "purama-midas-analysis-worker"]
GUARDS = {"LIVE_TRADING_ENABLED": "false", "MIDAS_D2_DECISION": "A", "NIYAMA_LIVE_EXECUTION": "DENIED"}
META = ("MIDAS_DEPLOY_ROOT", "MIDAS_IMAGE_TAG")
VAULT = ROOT / "runtime/.env"
MIN_ROOT_FREE = 8 * 1024**3
MIGRATIONS = {
    "20261020170000_stripe_webhook_ledger.sql": "a069c872885098168f24ea78fd6e582819062393126451eee41f78e2b602d09f",
    "20261020190000_live_execution_identity_guards.sql": "539361fb69bd22ac81a8d91a59c3fe61661fda5beaf5ccd014c85e17277fadf1",
    "20261025093000_client_legal_write_boundary.sql": "050bc6438640ab9fb97e203b1fc468802f1bb2b01613516b54354639bcde1829",
    "20261025120000_live_execution_state_machine.sql": "287f804a5f9b05cabafa0f6f9005fa276aca234f14a00aebda288c018d892789",
}
DB = ["docker", "exec", "-i", "purama-midas-supabase-db-production", "psql",
      "-X", "-U", "supabase_admin", "-d", "postgres", "-At", "-v", "ON_ERROR_STOP=1"]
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


def execute_logs(command, reason, *, timeout=60):
    result = subprocess.run(command, text=True, capture_output=True, timeout=timeout)
    require(result.returncode == 0, reason)
    return result.stdout + result.stderr


def validate_ack(ack, now):
    require(ack.get("status") == "AUTHORIZED_COORDINATED_WINDOW", "ACK_MISSING")
    start = dt.datetime.fromisoformat(ack["window_start_utc"])
    end = dt.datetime.fromisoformat(ack["window_end_utc"])
    require(start <= now < end - dt.timedelta(minutes=15), "WINDOW_INVALID")
    require(ack.get("proposal_sha256") == PROPOSAL_SHA256, "ACK_PROPOSAL_MISMATCH")
    require(ack.get("candidate") == CANDIDATE and ack.get("candidate_image") == CANDIDATE_IMAGE,
            "ACK_CANDIDATE_MISMATCH")
    require(ack.get("rollback") == ROLLBACK and ack.get("rollback_image") == CURRENT_IMAGE,
            "ACK_ROLLBACK_MISMATCH")
    require(ack.get("services") == TARGETS, "ACK_SCOPE_MISMATCH")
    require(ack.get("public_origin") == PUBLIC_ORIGIN, "ACK_PUBLIC_ORIGIN_MISMATCH")
    require(dict(zip(ack.get("migrations", []), ack.get("migration_hashes", []), strict=True)) == MIGRATIONS,
            "ACK_MIGRATION_MISMATCH")


def validate_backup_age(name, now):
    stamp = dt.datetime.strptime(name, "%Y%m%dT%H%M%SZ").replace(tzinfo=dt.timezone.utc)
    require(0 <= (now - stamp).total_seconds() <= 7200, "BACKUP_TOO_OLD")


def validate_registry_rows(rows):
    parsed = {}
    for line in rows.splitlines():
        filename, checksum, count = line.split("|", 2)
        require(filename not in parsed and count == "1", "MIGRATION_DUPLICATE")
        parsed[filename] = checksum
    require(parsed == MIGRATIONS, "MIGRATION_REGISTRY_DRIFT")


def validate_runtime_rows(states, tag, expected_envs):
    require(len(states) == len(NAMES), "RUNTIME_SERVICE_COUNT")
    for row in states:
        name = row["Name"].lstrip("/")
        require(name in NAMES, "RUNTIME_SERVICE_SCOPE")
        require(row["State"].get("Health", {}).get("Status") == "healthy", "HEALTH_TIMEOUT")
        require(row["RestartCount"] == 0, "RUNTIME_RESTARTED")
        require(row["Image"] in (CURRENT_IMAGE, CANDIDATE_IMAGE), "RUNTIME_IMAGE_ID_MISMATCH")
        require(row["Config"]["Image"] == "purama-midas:" + tag, "RUNTIME_IMAGE_MISMATCH")
        actual = dict(line.split("=", 1) for line in row["Config"]["Env"] if "=" in line)
        require(actual.get("NODE_VERSION") == EXPECTED_NODE, "NODE_VERSION_DRIFT")
        require(all(actual.get(k) == v for k, v in GUARDS.items()), "RUNTIME_GUARD_CHANGED")
        prior = expected_envs[name]
        require({k: v for k, v in actual.items() if k not in META} ==
                {k: v for k, v in prior.items() if k not in META}, "RUNTIME_ENVIRONMENT_DRIFT")


def maintenance_conflict(executable, args):
    return executable in ("apt", "apt-get", "dpkg", "pg_basebackup") or (
        executable in ("docker", "docker-compose", "docker-buildx") and
        re.search(r"\b(build|buildx|up|down|restart|stop|start|prune|rm|pull|load)\b", args) is not None)


def snapshot():
    return dict(line.split(" ", 1) for line in execute(
        ["docker", "ps", "-a", "--no-trunc", "--format", "{{.Names}} {{.ID}} {{.Image}} {{.State}}"],
        "CONTAINER_LIST_FAILED").splitlines())


def financial_state():
    return json.loads(execute(DB, "FINANCIAL_READ_FAILED", data=FINANCIAL_SQL + ";"))


def metadata_bytes(raw, tag):
    require(tag in (CANDIDATE, ROLLBACK), "INVALID_DEPLOYMENT_TAG")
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
                   "COMPOSE_FAILED", env=env, timeout=240)


def inspect_runtime():
    return json.loads(execute(["docker", "inspect", *NAMES], "CONTAINER_INSPECT_FAILED"))


def wait_runtime(tag, expected_envs):
    deadline = time.monotonic() + 180
    while True:
        states = inspect_runtime()
        try:
            validate_runtime_rows(states, tag, expected_envs)
            return states
        except RuntimeError as error:
            if str(error) not in ("HEALTH_TIMEOUT", "RUNTIME_RESTARTED") or time.monotonic() >= deadline:
                raise
            time.sleep(5)


def main(ack):
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    os.umask(0o077)
    check_only = "--check-only" in sys.argv
    metadata_changed = False
    rollout_started = False
    lock = None
    phase = "authorization"
    try:
        now = dt.datetime.now(dt.timezone.utc)
        validate_ack(ack, now)
        require(shutil.disk_usage(ROOT).free >= MIN_ROOT_FREE, "DISK_PRESSURE")
        require(int(next(line.split()[1] for line in Path("/proc/meminfo").read_text().splitlines()
                         if line.startswith("MemAvailable:"))) * 1024 >= 1024**3, "MEMORY_PRESSURE")
        for p in Path("/proc").iterdir():
            if not p.name.isdigit() or int(p.name) == os.getpid():
                continue
            try:
                parts = (p / "cmdline").read_bytes().split(b"\0")
                executable = Path(parts[0].decode()).name
                args = " ".join(part.decode(errors="replace") for part in parts)
            except (OSError, IndexError):
                continue
            require(not maintenance_conflict(executable, args), "CONCURRENT_MAINTENANCE")
        if not check_only:
            lock = os.open(ROOT / "runtime/.metaapi-rotation.lock", os.O_RDWR | os.O_NOFOLLOW)
            info = os.fstat(lock)
            require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == 0
                    and stat.S_IMODE(info.st_mode) == 0o600, "UNSAFE_LOCK")
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        phase = "baseline"
        raw = VAULT.read_bytes()
        values = dict(line.split("=", 1) for line in raw.decode().splitlines()
                      if "=" in line and not line.startswith("#"))
        require(values.get("MIDAS_IMAGE_TAG") == CURRENT, "BASELINE_CHANGED")
        require(values.get("LIVE_TRADING_ENABLED") == "false", "RUNTIME_GUARD_CHANGED")
        new_raw = metadata_bytes(raw, CANDIDATE)
        require(metadata_bytes(new_raw, ROLLBACK) == raw, "NON_METADATA_VAULT_DIFFERENCE")
        before = snapshot()
        before_states = inspect_runtime()
        expected_envs = {row["Name"].lstrip("/"): dict(
            line.split("=", 1) for line in row["Config"]["Env"] if "=" in line) for row in before_states}
        validate_runtime_rows(before_states, CURRENT, expected_envs)
        before_financial = financial_state()
        require(before_financial["halt"] is True and before_financial["intents"] == 0
                and before_financial["positions"] == 0, "FINANCIAL_BASELINE_UNEXPECTED")
        staging = ROOT / "staging/runtime/.env"
        staging_hash = hashlib.sha256(staging.read_bytes()).digest()
        backup = Path(ack["backup"])
        require(backup.parent == ROOT / "backups" and backup.stat().st_mode & 0o777 == 0o700, "BACKUP_INVALID")
        validate_backup_age(backup.name, now)
        for manifest in ("SHA256SUMS", "ENCRYPTED_SHA256SUMS"):
            execute(["sha256sum", "-c", str(backup / manifest)], "BACKUP_INTEGRITY_FAILED")
        for tag, expected in ((ROLLBACK, CURRENT_IMAGE), (CANDIDATE, CANDIDATE_IMAGE)):
            actual = execute(["docker", "image", "inspect", "purama-midas:" + tag, "--format", "{{.Id}}"],
                             "IMAGE_MISSING").strip()
            require(actual == expected, "IMAGE_DRIFT")
            config = json.loads(compose(tag, ["config", "--format", "json"]))
            rendered = json.dumps(config)
            require("midas.purama.dev" in rendered and "midas.purama.ai" not in rendered,
                    "PUBLIC_ORIGIN_DRIFT")
            for service in TARGETS:
                require(all(config["services"][service]["environment"].get(k) == v for k, v in GUARDS.items()),
                        "COMPOSE_GUARD_CHANGED")
        node = execute(["docker", "run", "--rm", "--network", "none", "--read-only", "--cap-drop", "ALL",
                        "--memory", "128m", "--cpus", "0.25", "purama-midas:" + CANDIDATE,
                        "node", "--version"], "NODE_CHECK_FAILED").strip().lstrip("v")
        require(node == EXPECTED_NODE, "NODE_VERSION_DRIFT")
        for filename, expected_hash in MIGRATIONS.items():
            migration = ROOT / "releases" / CANDIDATE / "source/supabase/migrations" / filename
            require(hashlib.sha256(migration.read_bytes()).hexdigest() == expected_hash, "MIGRATION_DRIFT")
        registry_sql = ("SELECT filename,checksum,count(*) FROM public.midas_schema_migrations WHERE filename IN ("
                        + ",".join(repr(name) for name in MIGRATIONS) + ") GROUP BY filename,checksum ORDER BY filename;")
        validate_registry_rows(execute(DB, "MIGRATION_REGISTRY_READ_FAILED", data=registry_sql))
        objects_sql = """SELECT jsonb_build_object(
          'ledger',to_regclass('midas.stripe_webhook_events') IS NOT NULL,
          'ledger_rls',(SELECT relrowsecurity FROM pg_class WHERE oid='midas.stripe_webhook_events'::regclass),
          'claim',to_regprocedure('midas.claim_stripe_webhook_event(text,text,text,text,uuid)') IS NOT NULL,
          'guarded',EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='midas' AND p.proname='prepare_live_execution_intent_guarded'),
          'legal',EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='midas' AND p.proname='schedule_account_deletion'),
          'state_trigger',EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='enforce_live_execution_state_transition' AND NOT tgisinternal));"""
        objects = json.loads(execute(DB, "MIGRATION_OBJECT_READ_FAILED", data=objects_sql))
        require(all(objects.values()), "MIGRATION_OBJECT_MISSING")
        if check_only:
            output({"status": "PASS_CHECK_ONLY_V4", "ack_verified": True, "backup_verified": True,
                    "rollback_baseline_verified": True, "candidate_verified": True, "node": node,
                    "migrations_registered_exact": 4, "migration_objects_verified": True,
                    "public_origin": PUBLIC_ORIGIN, "writes": 0, "orders": 0})
            return
        phase = "metadata"
        replace_metadata(raw, new_raw)
        metadata_changed = True
        output({"phase": "rollout_start", "candidate": CANDIDATE, "services": TARGETS,
                "migrations_replayed": 0, "live": False})
        phase = "rollout"
        rollout_started = True
        compose(CANDIDATE, ["up", "-d", "--no-build", "--no-deps", "--force-recreate", *TARGETS])
        states = wait_runtime(CANDIDATE, expected_envs)
        phase = "invariants"
        require(VAULT.read_bytes() == new_raw, "VAULT_DRIFT")
        require(hashlib.sha256(staging.read_bytes()).digest() == staging_hash, "STAGING_DRIFT")
        require(financial_state() == before_financial, "FINANCIAL_STATE_DRIFT")
        require(shutil.disk_usage(ROOT).free >= MIN_ROOT_FREE, "POST_ROLLOUT_DISK_PRESSURE")
        after = snapshot()
        require({k: v for k, v in before.items() if k not in NAMES} ==
                {k: v for k, v in after.items() if k not in NAMES}, "OTHER_CONTAINER_DRIFT")
        registry_after = execute(DB, "MIGRATION_REGISTRY_READ_FAILED", data=registry_sql)
        validate_registry_rows(registry_after)
        phase = "preflight"
        release = ROOT / "releases" / CANDIDATE
        preflight = execute(["bash", str(release / "source/deploy/ovh/production-preflight.sh")],
                            "PREFLIGHT_FAILED", env=dict(os.environ, MIDAS_DEPLOY_ROOT=str(release),
                            MIDAS_IMAGE_TAG=CANDIDATE, **GUARDS))
        require("PREFLIGHT_OK" in preflight and not any(
            line.startswith("FAIL ") for line in preflight.splitlines()), "PREFLIGHT_FAILED")
        phase = "logs"
        for name in NAMES:
            logs = execute_logs(["docker", "logs", "--since", "5m", name], "LOG_READ_FAILED")
            require(re.search(r"(?i)(fatal|panic|uncaught exception)", logs) is None, "FATAL_LOG_ENTRY")
        phase = "public"
        for path in ("/login", "/api/status"):
            with urllib.request.urlopen(PUBLIC_ORIGIN + path, timeout=20) as response:
                require(response.status == 200, "PUBLIC_HTTPS_FAILED")
        receipt = {"status": "PASS_DEPLOYMENT_RESUME_V4",
                   "checked_at": dt.datetime.now(dt.timezone.utc).isoformat(),
                   "candidate": CANDIDATE, "candidate_image": CANDIDATE_IMAGE,
                   "services": [{"name": row["Name"], "image": row["Image"],
                                 "health": row["State"]["Health"]["Status"],
                                 "restarts": row["RestartCount"]} for row in states],
                   "backup": str(backup), "migrations_replayed": 0,
                   "migrations_registered_exact": 4, "financial_state_unchanged": True,
                   "staging_unchanged": True, "other_containers_unchanged": True,
                   "live_enabled": False, "niyama": "DENIED", "preflight": "PREFLIGHT_OK",
                   "public_origin": PUBLIC_ORIGIN, "https": 200, "api": 200,
                   "tls_verified": True, "rollback_executed": False, "orders_sent": 0,
                   "root_free_bytes": shutil.disk_usage(ROOT).free,
                   "minimum_root_free_bytes": MIN_ROOT_FREE}
        receipt_path = ROOT / "runtime/deployment-resume-6b59ae6-20261026.json"
        with receipt_path.open("x") as stream:
            json.dump(receipt, stream, indent=2)
            stream.write("\n")
        output(receipt)
    except Exception as error:
        reason = str(error) if isinstance(error, RuntimeError) and re.fullmatch("[A-Z_]{1,100}", str(error)) else type(error).__name__
        output({"status": "FAIL", "phase": phase, "reason": reason,
                "rollout_started": rollout_started, "private_details_withheld": True})
        if metadata_changed or rollout_started:
            try:
                if metadata_changed:
                    replace_metadata(new_raw, metadata_bytes(raw, ROLLBACK))
                if rollout_started:
                    compose(ROLLBACK, ["up", "-d", "--no-build", "--no-deps", "--force-recreate", *TARGETS])
                    wait_runtime(ROLLBACK, expected_envs)
                require(financial_state() == before_financial, "ROLLBACK_FINANCIAL_DRIFT")
                require(shutil.disk_usage(ROOT).free >= MIN_ROOT_FREE, "ROLLBACK_DISK_PRESSURE")
                output({"rollback": "PASS", "image": ROLLBACK, "migrations_preserved": True,
                        "secrets_preserved": True, "orders_sent": 0})
            except Exception as rollback_error:
                output({"rollback": "BLOCKED", "error_class": type(rollback_error).__name__,
                        "private_details_withheld": True})
        raise SystemExit(1) from None
    finally:
        if lock is not None:
            os.close(lock)


if __name__ == "__main__":
    main(ACK)
