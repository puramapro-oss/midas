"""Fixed-field runtime, consent and storage report. No provider calls or writes."""
import datetime as dt
import json
from pathlib import Path
import shutil
import subprocess

root = Path("/opt/purama/apps/midas")
owner = "930423a7-d4ae-4d24-a4c4-fa9edb0546b2"
try:
    values = dict(line.split("=", 1) for line in (root / "runtime/.env").read_text().splitlines()
                  if "=" in line and not line.startswith("#"))
    assert values["LIVE_TRADING_ENABLED"] == "false" and values["MIDAS_PERSONAL_OWNER_ID"] == owner
    sql = f"""SELECT json_build_object(
      'halt',(SELECT trading_halted FROM public.system_settings WHERE id=1),
      'consents',(SELECT json_agg(json_build_object('provider',provider,'status',status,
         'credential_source',credential_source,'consented_at',consented_at,
         'approved_at',approved_at,'has_approval_ref',approval_ref IS NOT NULL,
         'revoked',revoked_at IS NOT NULL,'within_30_days',consented_at BETWEEN now()-interval '30 days' AND now(),
         'current_version',consent_version=current_setting('midas.audit_consent_version')))
         FROM midas.live_trading_authorizations WHERE user_id='{owner}'),
      'legal_documents',(SELECT json_agg(DISTINCT doc_type) FROM midas.legal_acceptances WHERE user_id='{owner}'),
      'personal_halt',(SELECT emergency_stop FROM midas.user_risk_settings WHERE user_id='{owner}' AND provider='metaapi'),
      'intents',(SELECT count(*) FROM midas.live_execution_intents),
      'positions',(SELECT count(*) FROM midas.live_positions),
      'approval_service_role',has_function_privilege('service_role',
         'midas.approve_live_trading_authorization(uuid,text,uuid,text,text,timestamptz,text)','EXECUTE'),
      'approval_authenticated',has_function_privilege('authenticated',
         'midas.approve_live_trading_authorization(uuid,text,uuid,text,text,timestamptz,text)','EXECUTE'),
      'approval_anon',has_function_privilege('anon',
         'midas.approve_live_trading_authorization(uuid,text,uuid,text,text,timestamptz,text)','EXECUTE'));"""
    version = values.get("MIDAS_LIVE_CONSENT_VERSION", "")
    assert version and len(version) < 128 and "'" not in version
    output = subprocess.check_output(["docker", "exec", "-i", "purama-midas-supabase-db-production",
        "psql", "-U", "supabase_admin", "-d", "postgres", "-At"], input=
        f"SET midas.audit_consent_version='{version}';\n"+sql, text=True)
    database = json.loads(output.splitlines()[-1])
    names = ["purama-midas", "purama-midas-watchdog", "purama-midas-live-worker", "purama-midas-analysis-worker"]
    containers = json.loads(subprocess.check_output(["docker", "inspect", *names], text=True))
    services = []
    for row in containers:
        env = dict(line.split("=", 1) for line in row["Config"]["Env"] if "=" in line)
        assert env.get("LIVE_TRADING_ENABLED") == "false"
        services.append({"name": row["Name"], "status": row["State"]["Status"],
            "health": row["State"].get("Health", {}).get("Status"),
            "image": row["Config"]["Image"],
            "working_directory": row["Config"]["Labels"].get("com.docker.compose.project.working_dir"),
            "compose_files": row["Config"]["Labels"].get("com.docker.compose.project.config_files"),
            "compose_project": row["Config"]["Labels"].get("com.docker.compose.project"),
            "guards_preserved": all(env.get(k) == v for k, v in {
                "MIDAS_D2_DECISION": "A", "NIYAMA_LIVE_EXECUTION": "DENIED"}.items()),
            "token_matches_vault": env.get("METAAPI_TOKEN") == values["METAAPI_TOKEN"]})
    free = shutil.disk_usage(root).free
    assert database["halt"] is True and database["personal_halt"] is True
    print(json.dumps({"checked_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "database": database, "services": services, "disk_free_bytes": free,
        "build_minimum_8_gib_met": free >= 8 * 1024**3,
        "metaapi_permission_flag": values.get("METAAPI_TRADING_PERMISSION_CONFIRMED", "UNSET"),
        "writes": 0, "provider_calls": 0}))
except Exception as error:
    print(json.dumps({"status": "BLOCKED", "error_class": type(error).__name__, "details_withheld": True}))
    raise SystemExit(1) from None
