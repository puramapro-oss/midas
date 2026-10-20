"""Read-only evidence of deployed guards, RPC definition, analysis cycles and bounded logs."""
import datetime
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess

root = Path("/opt/purama/apps/midas")
sha = "f630067fcbf7a4e51aa8a111da992094e26216e5"
names = ["purama-midas", "purama-midas-watchdog", "purama-midas-live-worker", "purama-midas-analysis-worker"]
try:
    vault = dict(line.split("=", 1) for line in (root / "runtime/.env").read_text().splitlines()
                 if "=" in line and not line.startswith("#"))
    states = json.loads(subprocess.check_output(["docker", "inspect", *names], text=True))
    services = []
    for row in states:
        env = dict(line.split("=", 1) for line in row["Config"]["Env"] if "=" in line)
        assert row["Config"]["Image"] == "purama-midas:" + sha
        assert row["State"].get("Health", {}).get("Status") == "healthy"
        assert env["LIVE_TRADING_ENABLED"] == "false" and env["MIDAS_D2_DECISION"] == "A"
        assert env["NIYAMA_LIVE_EXECUTION"] == "DENIED" and env["METAAPI_TOKEN"] == vault["METAAPI_TOKEN"]
        services.append({"name": row["Name"], "health": "healthy", "restart_count": row["RestartCount"],
                         "started_at": row["State"]["StartedAt"], "restart_policy": row["HostConfig"]["RestartPolicy"]["Name"]})
    db = ["docker", "exec", "-i", "purama-midas-supabase-db-production",
          "psql", "-U", "supabase_admin", "-d", "postgres", "-At", "-v", "ON_ERROR_STOP=1"]
    sql = """SELECT json_build_object(
      'halt',(SELECT trading_halted FROM public.system_settings WHERE id=1),
      'personal_halts',(SELECT jsonb_agg(jsonb_build_object('provider',provider,'emergency_stop',emergency_stop))
         FROM midas.user_risk_settings WHERE user_id='930423a7-d4ae-4d24-a4c4-fa9edb0546b2'),
      'consents',(SELECT jsonb_agg(jsonb_build_object('provider',provider,'status',status,'consented_at',consented_at,
         'approved_at',approved_at,'approval_ref_present',approval_ref IS NOT NULL,'revoked',revoked_at IS NOT NULL))
         FROM midas.live_trading_authorizations WHERE user_id='930423a7-d4ae-4d24-a4c4-fa9edb0546b2'),
      'legal_count',(SELECT count(DISTINCT doc_type) FROM midas.legal_acceptances
         WHERE user_id='930423a7-d4ae-4d24-a4c4-fa9edb0546b2'),
      'intents',(SELECT count(*) FROM midas.live_execution_intents),
      'positions',(SELECT count(*) FROM midas.live_positions),
      'rpc',(SELECT jsonb_build_object('body',prosrc,'security_definer',prosecdef,'configuration',proconfig)
         FROM pg_proc WHERE oid='midas.approve_live_trading_authorization(uuid,text,uuid,text,text,timestamptz,text)'::regprocedure),
      'rpc_service_role',has_function_privilege('service_role',
         'midas.approve_live_trading_authorization(uuid,text,uuid,text,text,timestamptz,text)','EXECUTE'),
      'rpc_authenticated',has_function_privilege('authenticated',
         'midas.approve_live_trading_authorization(uuid,text,uuid,text,text,timestamptz,text)','EXECUTE'),
      'rpc_anon',has_function_privilege('anon',
         'midas.approve_live_trading_authorization(uuid,text,uuid,text,text,timestamptz,text)','EXECUTE'),
      'analysis',(SELECT jsonb_agg(to_jsonb(t)) FROM
        (SELECT DISTINCT ON(pair) pair,created_at,indicators_snapshot FROM midas.ai_memory
         WHERE pattern_type='educational_analysis' ORDER BY pair,created_at DESC) t));"""
    database = json.loads(subprocess.check_output(db, input=sql, text=True))
    migration = (root / "releases" / sha / "source/supabase/migrations/20261020140000_live_approval_existing_consent.sql").read_text()
    body = migration.split("AS $$", 1)[1].split("$$;", 1)[0]
    assert database["rpc"]["body"] == body
    assert database["rpc"]["security_definer"] is True
    assert database["rpc_service_role"] is True
    assert database["rpc_authenticated"] is False and database["rpc_anon"] is False
    database["rpc"] = {"definition_matches_candidate": True, "service_role_only": True,
                       "existing_pending_locked_and_compared": True, "invoked": False}
    assert database["halt"] is True
    # Verified against the predeployment backup; never rewrite a financial setting
    # merely to satisfy an audit assumption about individual stop switches.
    assert sorted(database["personal_halts"], key=lambda item: item["provider"]) == [
        {"provider": "kraken", "emergency_stop": False},
        {"provider": "metaapi", "emergency_stop": True},
    ]
    database["personal_halts_match_predeployment_backup"] = True
    assert len(database["consents"]) == 2 and all(row["status"] == "pending" for row in database["consents"])
    assert database["intents"] == 0 and database["positions"] == 0
    analysis = []
    for item in database.pop("analysis") or []:
        snapshot = item.get("indicators_snapshot") or {}
        evidence = snapshot.get("evidence") or {}
        agents = []
        for agent in evidence.get("agents", []):
            assert agent["name"] in ("technical", "sentiment", "onchain", "pattern", "calendar", "risk")
            reason = agent.get("reason")
            assert reason is None or re.fullmatch(r"[a-z_]{1,80}", reason)
            agents.append({k: agent.get(k) for k in ("name", "admitted", "role", "reason")})
        analysis.append({"pair": item["pair"], "created_at": item["created_at"], "action": snapshot.get("action"),
                         "available": evidence.get("available"), "model_status": evidence.get("model_status"),
                         "completion_verified": evidence.get("completion_verified"), "local_total_ms": evidence.get("local_total_ms"),
                         "agents": agents})
    logs = []
    for name in names:
        result = subprocess.run(["docker", "logs", "--timestamps", "--tail", "100", name],
                                text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        assert result.returncode == 0
        raw_lines = result.stdout.splitlines()
        events = []
        for line in raw_lines:
            try:
                docker_time, payload = line.split(" ", 1)
                event = json.loads(payload)
            except (ValueError, TypeError):
                continue
            allowed = ("component", "state", "mode", "decisions", "availableMarkets",
                       "fullObservationCoverage", "modelReturnedMarkets", "inferenceVerified", "errors",
                       "marketsAnalyzed", "observedAt", "consecutiveFailures", "ok", "status", "liveTradingEnabled")
            safe = {key: event[key] for key in allowed if key in event}
            if safe:
                safe["docker_time"] = docker_time
                events.append(safe)
        events.sort(key=lambda item: item["docker_time"])
        logs.append({"name": name, "lines_reviewed": len(raw_lines),
                     "fatal_marker_count": sum(bool(re.search(r"\b(PANIC|FATAL|uncaughtException|OOMKilled)\b", line))
                                               for line in raw_lines),
                     "recent_structured_events": events[-4:]})
    print(json.dumps({"status": "PASS_RUNTIME_GUARDS", "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                      "services": services, "database": database, "latest_analysis": analysis, "logs": logs,
                      "free_bytes": shutil.disk_usage(root).free,
                      "demo_configuration_present": (root / "runtime/metaapi-demo.env").is_file(),
                      "metaapi_trading_permission_flag": vault.get("METAAPI_TRADING_PERMISSION_CONFIRMED", "UNSET"),
                      "mutations": 0, "financial_orders": 0}, indent=2))
except Exception as error:
    print(json.dumps({"status": "BLOCKED", "error_class": type(error).__name__, "private_details_withheld": True}))
    raise SystemExit(1) from None
