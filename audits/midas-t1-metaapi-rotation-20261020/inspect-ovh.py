"""Read-only OVH state; output exclusively fixed non-secret fields."""
import datetime
import hmac
import json
import os
from pathlib import Path
import stat
import subprocess

try:
    root = Path("/opt/purama/apps/midas")
    vault = root / "runtime/.env"
    info = vault.lstat()
    assert stat.S_ISREG(info.st_mode) and info.st_uid == info.st_gid == 0
    assert stat.S_IMODE(info.st_mode) == 0o600
    lines = vault.read_text().splitlines()
    entries = [line.split("=", 1) for line in lines if "=" in line and not line.startswith("#")]
    assert sum(key == "METAAPI_TOKEN" for key, _ in entries) == 1
    values = dict(entries)
    assert values.get("LIVE_TRADING_ENABLED") == "false"
    candidate = root / "runtime/metaapi-token.secret"
    staged = {"exists": os.path.lexists(candidate)}
    if staged["exists"]:
        candidate_info = candidate.lstat()
        safe = (
            stat.S_ISREG(candidate_info.st_mode)
            and candidate_info.st_uid == candidate_info.st_gid == 0
            and stat.S_IMODE(candidate_info.st_mode) == 0o600
            and 10 <= candidate_info.st_size <= 4096
        )
        staged["safe_mode_owner_size"] = safe
        if safe:
            staged["same_as_active"] = hmac.compare_digest(
                candidate.read_bytes(), values["METAAPI_TOKEN"].encode()
            )
    names = ["purama-midas", "purama-midas-watchdog", "purama-midas-live-worker", "purama-midas-analysis-worker"]
    containers = json.loads(subprocess.check_output(["docker", "inspect", *names], text=True))
    runtime = []
    expected = {"LIVE_TRADING_ENABLED": "false", "MIDAS_D2_DECISION": "A", "NIYAMA_LIVE_EXECUTION": "DENIED"}
    for container in containers:
        env = dict(item.split("=", 1) for item in container["Config"]["Env"] if "=" in item)
        assert all(env.get(key) == value for key, value in expected.items())
        runtime.append({
            "name": container["Name"],
            "status": container["State"]["Status"],
            "health": container["State"].get("Health", {}).get("Status"),
            "guards_preserved": True,
            "token_matches_vault": hmac.compare_digest(env.get("METAAPI_TOKEN", ""), values["METAAPI_TOKEN"]),
            "image": container["Config"]["Image"],
        })
    sql = """SELECT json_build_object(
      'halt',(SELECT trading_halted FROM public.system_settings WHERE id=1),
      'consents',(SELECT json_agg(json_build_object('provider',provider,'status',status))
          FROM midas.live_trading_authorizations
          WHERE user_id='930423a7-d4ae-4d24-a4c4-fa9edb0546b2'),
      'intents',(SELECT count(*) FROM midas.live_execution_intents),
      'positions',(SELECT count(*) FROM midas.live_positions));"""
    database = json.loads(subprocess.check_output([
        "docker", "exec", "purama-midas-supabase-db-production",
        "psql", "-U", "supabase_admin", "-d", "postgres", "-At", "-c", sql,
    ], text=True))
    assert database["halt"] is True
    print(json.dumps({
        "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "vault_root_only_0600": True,
        "live_false": True,
        "candidate": staged,
        "containers": runtime,
        "database": database,
        "provider_calls": 0,
        "writes": 0,
    }))
except Exception as error:
    print(json.dumps({"status": "BLOCKED", "error_class": type(error).__name__, "details_withheld": True}))
    raise SystemExit(1) from None
