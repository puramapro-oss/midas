"""Execute the integrated T3/T1 contracts on a new exclusive local cluster."""
import datetime
import json
from pathlib import Path
import socket
import subprocess
import sys
import tempfile

QA = Path(__file__).resolve().parent
OUT = QA / "integrated-27b9e5a"
ROOT = Path("/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012")
BIN = Path("/opt/homebrew/opt/postgresql@18/bin")
ENV = {"PATH": "/usr/bin:/bin", "LC_ALL": "C", "PGUSER": "matissdornier"}
for port in [5643, 55439]:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", port))
cluster = Path(tempfile.mkdtemp(prefix="midasquota-t8-20261012-", dir="/private/tmp"))
data = cluster / "data"
record = {"cluster": str(cluster), "ports": [5643, 55439], "steps": [], "stopped": False}
evidence = OUT / "postgres-lifecycle.json"


def run(name, args, sql=None):
    started = datetime.datetime.now(datetime.timezone.utc).isoformat()
    result = subprocess.run(args, cwd=ROOT, env=ENV, input=sql, text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=180)
    (OUT / (name + ".log")).write_text(result.stdout)
    record["steps"].append({"name": name, "command": args, "startedAt": started, "exitCode": result.returncode})
    evidence.write_text(json.dumps(record, indent=2) + "\n")
    assert result.returncode == 0, name + " failed: see " + str(OUT / (name + ".log"))
    return result.stdout


def start(port):
    run("pg-start-" + str(port), [str(BIN / "pg_ctl"), "-D", str(data), "-l", str(cluster / (str(port) + ".log")),
        "-o", f"-h 127.0.0.1 -p {port} -k {cluster}", "-w", "start"])


def stop(name):
    run(name, [str(BIN / "pg_ctl"), "-D", str(data), "-m", "fast", "-w", "stop"])


def psql(port, database, sql, name):
    return run(name, [str(BIN / "psql"), "-X", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", str(port), "-d", database, "-At"], sql)


try:
    run("pg-init", [str(BIN / "initdb"), "-D", str(data), "--auth=trust", "--encoding=UTF8", "--locale=C", "-U", "matissdornier"])
    start(5643)
    identity = psql(5643, "postgres", "SELECT current_setting('data_directory'),current_setting('port'),version();", "pg-identity-paper")
    assert identity.startswith(str(data) + "|5643|")
    psql(5643, "postgres", "CREATE DATABASE midas_ci;", "pg-create-paper")
    run("pg-paper-command", [sys.executable, str(QA / "integrated-validation.py"), "paper-postgres"])
    stop("pg-stop-paper")
    start(55439)
    identity = psql(55439, "postgres", "SELECT current_setting('data_directory'),current_setting('port'),version();", "pg-identity-quota")
    assert identity.startswith(str(data) + "|55439|")
    run("pg-quota-command", [sys.executable, str(QA / "integrated-validation.py"), "quota-postgres", str(cluster)])
    psql(55439, "postgres", "CREATE DATABASE midas_daily_t8;", "pg-create-daily")
    psql(55439, "midas_daily_t8", """CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY, raw_user_meta_data jsonb DEFAULT '{}');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
 'SELECT nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';
CREATE PUBLICATION supabase_realtime;
""" + (ROOT / "supabase/migrations/001_initial_schema.sql").read_text() + "\nINSERT INTO auth.users(id) VALUES ('4560c612-82f2-40cd-8f5f-36c936d4a340');", "pg-schema-daily")
    run("pg-daily-command", [sys.executable, str(QA / "integrated-validation.py"), "daily-postgres"])
finally:
    if (data / "postmaster.pid").exists():
        stop("pg-stop-final")
    record["stopped"] = not (data / "postmaster.pid").exists()
    record["finishedAt"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    evidence.write_text(json.dumps(record, indent=2) + "\n")
print(json.dumps({"cluster": str(cluster), "stopped": record["stopped"], "steps": len(record["steps"])}))
