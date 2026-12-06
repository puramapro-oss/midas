"""Compare only kill-switch fields with the predeployment backup; no restore."""
import json
from pathlib import Path
import subprocess

phase = "database"
try:
    sql = """SELECT json_build_object(
      'global_halt',(SELECT trading_halted FROM public.system_settings WHERE id=1),
      'personal',(SELECT jsonb_agg(jsonb_build_object('provider',provider,'emergency_stop',emergency_stop)
        ORDER BY provider) FROM midas.user_risk_settings
        WHERE user_id='930423a7-d4ae-4d24-a4c4-fa9edb0546b2'));"""
    current = json.loads(subprocess.check_output(
        ["docker", "exec", "-i", "purama-midas-supabase-db-production",
         "psql", "-U", "supabase_admin", "-d", "postgres", "-At", "-v", "ON_ERROR_STOP=1"], input=sql, text=True))
    phase = "backup_read"
    with Path("/opt/purama/apps/midas/backups/20261020T151812Z/postgres.dump").open("rb") as file:
        result = subprocess.run(
            ["docker", "exec", "-i", "purama-midas-supabase-db-production", "pg_restore",
             "--data-only", "--file=-", "--schema=midas", "--table=user_risk_settings"],
            stdin=file, text=True, capture_output=True)
    assert result.returncode == 0
    phase = "backup_projection"
    rows = result.stdout.splitlines()
    header = next(i for i, line in enumerate(rows) if line.startswith("COPY midas.user_risk_settings ("))
    columns = rows[header].split("(", 1)[1].split(")", 1)[0].split(", ")
    previous = []
    for line in rows[header + 1:]:
        if line == chr(92) + ".":
            break
        row = dict(zip(columns, line.split(chr(9))))
        if row.get("user_id") == "930423a7-d4ae-4d24-a4c4-fa9edb0546b2":
            previous.append({"provider": row["provider"], "emergency_stop": row["emergency_stop"] == "t"})
    previous.sort(key=lambda item: item["provider"])
    assert len(previous) == 2
    print(json.dumps({"current": current, "backup_personal": previous,
                      "personal_flags_unchanged": previous == current["personal"], "writes": 0}))
except Exception as error:
    print(json.dumps({"status": "BLOCKED", "phase": phase, "error_class": type(error).__name__,
                      "private_details_withheld": True, "writes": 0}))
    raise SystemExit(1) from None
