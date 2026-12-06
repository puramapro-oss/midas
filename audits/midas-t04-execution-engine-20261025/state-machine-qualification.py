#!/usr/bin/env python3
"""Qualify live-execution state transitions on an isolated PostgreSQL cluster.

Synthetic rows only. The cluster listens on a private Unix socket and is always
removed after the run. No provider, production database, or financial API is
contacted.
"""

import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile


ROOT = Path(__file__).resolve().parents[2]
BIN = Path("/opt/homebrew/bin")
PORT = "55847"
USER_ID = "44444444-4444-4444-8444-444444444444"
MIGRATIONS = [
    "20261016020000_live_execution_foundation.sql",
    "20261016040000_live_partial_fill_deltas.sql",
    "20261016050000_live_provider_position_ids.sql",
    "20261017101500_live_account_admission.sql",
    "20261020190000_live_execution_identity_guards.sql",
]
FIX = "20261025120000_live_execution_state_machine.sql"


def main() -> int:
    for binary in ("initdb", "pg_ctl", "psql"):
        if not (BIN / binary).is_file():
            raise SystemExit(f"LOCAL_POSTGRES_BINARY_MISSING:{binary}")

    cluster = Path(tempfile.mkdtemp(prefix="midas-t04-state-machine-", dir="/private/tmp"))
    data = cluster / "data"
    socket = cluster / "socket"
    socket.mkdir(mode=0o700)
    log = cluster / "postgres.log"
    environment = {key: os.environ[key] for key in ("PATH", "HOME", "USER", "TMPDIR") if key in os.environ}
    environment.update({"LC_ALL": "C", "PGDATABASE": "postgres"})
    started = False
    results = []

    def run(argv, *, sql=None, check=True):
        completed = subprocess.run(argv, input=sql, text=True, capture_output=True, env=environment, timeout=45)
        if check and completed.returncode:
            raise RuntimeError(completed.stderr.strip()[-4000:] or completed.stdout.strip()[-4000:])
        return completed

    def psql(sql, *, check=True):
        return run([
            str(BIN / "psql"), "-X", "-h", str(socket), "-p", PORT, "-d", "postgres",
            "-U", "midas_fixture", "-v", "ON_ERROR_STOP=1", "-A", "-t", "-q",
        ], sql=sql, check=check)

    def literal(value):
        return "'" + str(value).replace("'", "''") + "'"

    def mark(key, state, *, check=True):
        receipt = None if state in ("prepared", "unknown") else {
            "providerOrderId": f"order-{key}",
            "clientOrderId": f"client-{key}",
            "status": "submitted" if state == "submitted" else state,
            "filledQuantity": 0,
            "observedAt": 1000,
        }
        receipt_sql = "NULL" if receipt is None else f"{literal(json.dumps(receipt))}::jsonb"
        return psql(
            "SELECT midas.mark_live_execution_intent("
            f"{literal(key)},{literal(state)},{receipt_sql},NULL);",
            check=check,
        )

    def prepare(key):
        intent = {
            "idempotencyKey": key,
            "ownerId": USER_ID,
            "credentialOwnerId": USER_ID,
            "provider": "metaapi",
            "symbol": "EURUSD",
            "side": "buy",
            "type": "market",
            "quantity": 0.01,
            "stopLoss": 1.05,
            "takeProfit": 1.15,
            "expectedPrice": 1.10,
            "operation": "open",
        }
        durable = f"{USER_ID}:metaapi:{key}"
        revision = psql(f"SELECT midas.live_execution_revision('{USER_ID}','metaapi');").stdout.strip()
        psql(
            "SELECT midas.prepare_live_execution_intent_guarded("
            f"{literal(durable)},'{USER_ID}','metaapi',NULL,{literal(key)},"
            f"{literal(json.dumps(intent))}::jsonb,{literal(revision)});"
        )
        return durable

    def expect_rejected(name, completed):
        passed = completed.returncode != 0 and "INVALID_LIVE_EXECUTION_STATE_TRANSITION" in completed.stderr
        results.append({"name": name, "status": "PASS" if passed else "FAIL"})

    stopped = True
    try:
        run([str(BIN / "initdb"), "-D", str(data), "-U", "midas_fixture", "-A", "trust", "--no-instructions"])
        run([
            str(BIN / "pg_ctl"), "-D", str(data), "-l", str(log), "-w", "-t", "20", "-o",
            f"-c listen_addresses='' -c unix_socket_directories='{socket}' -p {PORT} -c shared_buffers=16MB",
            "start",
        ])
        started = True
        psql("""
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE SCHEMA midas;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE midas.broker_connections(id uuid PRIMARY KEY, validation_state text, permissions text[]);
GRANT USAGE ON SCHEMA auth,midas TO anon,authenticated,service_role;
""")
        for migration in MIGRATIONS:
            psql((ROOT / "supabase" / "migrations" / migration).read_text())
        fix = ROOT / "supabase" / "migrations" / FIX
        if fix.exists():
            psql(fix.read_text())
        psql(f"INSERT INTO auth.users VALUES ('{USER_ID}');")

        durable = prepare("state-machine-01")
        mark(durable, "submitted")
        expect_rejected("submitted_cannot_regress_to_prepared", mark(durable, "prepared", check=False))
        mark(durable, "unknown")
        expect_rejected("unknown_cannot_regress_to_prepared", mark(durable, "prepared", check=False))
        mark(durable, "submitted")
        mark(durable, "rejected")
        expect_rejected("terminal_state_is_immutable", mark(durable, "submitted", check=False))

        direct = prepare("state-machine-02")
        mark(direct, "submitted")
        expect_rejected(
            "direct_table_update_cannot_bypass_state_machine",
            psql(f"UPDATE midas.live_execution_intents SET state='prepared' WHERE durable_key={literal(direct)};", check=False),
        )

        state = psql(
            f"SELECT state FROM midas.live_execution_intents WHERE durable_key={literal(durable)};"
        ).stdout.strip()
        results.append({"name": "valid_recovery_and_rejection_path", "status": "PASS" if state == "rejected" else "FAIL"})
    finally:
        if started:
            run([str(BIN / "pg_ctl"), "-D", str(data), "-m", "fast", "-w", "-t", "20", "stop"], check=False)
        stopped = not (data / "postmaster.pid").exists()
        if stopped:
            shutil.rmtree(cluster)

    payload = {
        "mode": "isolated_native_postgresql_synthetic",
        "fix_present": (ROOT / "supabase" / "migrations" / FIX).exists(),
        "financial_orders": 0,
        "provider_requests": 0,
        "production_environment_changed": False,
        "cluster_stopped": stopped,
        "cluster_removed": not cluster.exists(),
        "tests": results,
    }
    print(json.dumps(payload, indent=2))
    return 1 if any(test["status"] == "FAIL" for test in results) or not stopped else 0


if __name__ == "__main__":
    raise SystemExit(main())
