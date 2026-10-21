#!/usr/bin/env python3
"""Native isolated qualification for the 190000 identity-guard migration.

Synthetic data only. No Docker, TCP listener, production DSN, Stripe replay,
provider request, financial order, or shared PostgreSQL resource is used.
"""

from concurrent.futures import ThreadPoolExecutor
import datetime
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time


ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
BIN = Path("/opt/homebrew/bin")
PORT = "55846"
USER_A = "11111111-1111-4111-8111-111111111111"
USER_B = "22222222-2222-4222-8222-222222222222"
BASE_MIGRATIONS = [
    "20261016020000_live_execution_foundation.sql",
    "20261016040000_live_partial_fill_deltas.sql",
    "20261016050000_live_provider_position_ids.sql",
    "20261017101500_live_account_admission.sql",
]
TARGET_MIGRATION = "20261020190000_live_execution_identity_guards.sql"


def main() -> int:
    for name in ("initdb", "pg_ctl", "psql"):
        if not (BIN / name).is_file():
            raise SystemExit(f"LOCAL_POSTGRES_BINARY_MISSING:{name}")

    cluster = Path(tempfile.mkdtemp(prefix="midas-t1-pg190000-", dir="/private/tmp"))
    cluster.chmod(0o700)
    data = cluster / "data"
    socket = cluster / "socket"
    socket.mkdir(mode=0o700)
    log = cluster / "postgres.log"
    environment = {
        key: os.environ[key]
        for key in ("PATH", "HOME", "USER", "TMPDIR", "LANG")
        if key in os.environ
    }
    environment.update({"LC_ALL": "C", "PGDATABASE": "postgres"})
    tests: list[dict] = []
    sources: list[dict] = []
    started = False
    failure = None
    crash_recoveries = 0

    def command(argv, *, sql=None, check=True, timeout=45, env=None):
        result = subprocess.run(
            argv,
            input=sql,
            text=True,
            capture_output=True,
            env=env or environment,
            timeout=timeout,
        )
        if check and result.returncode:
            raise RuntimeError(result.stderr.strip()[-4000:] or result.stdout.strip()[-4000:])
        return result

    def psql(sql, *, check=True, timeout=45, application_name=None):
        env = dict(environment)
        if application_name:
            env["PGAPPNAME"] = application_name
        return command(
            [
                str(BIN / "psql"), "-X", "-h", str(socket), "-p", PORT,
                "-d", "postgres", "-U", "midas_fixture", "-v", "ON_ERROR_STOP=1",
                "-A", "-t", "-q",
            ],
            sql=sql,
            check=check,
            timeout=timeout,
            env=env,
        )

    def scalar(sql):
        return psql(sql).stdout.strip()

    def record(name, passed, evidence):
        tests.append({"name": name, "status": "PASS" if passed else "FAIL", "evidence": evidence})

    def start():
        command(
            [
                str(BIN / "pg_ctl"), "-D", str(data), "-l", str(log), "-w", "-t", "20",
                "-o",
                " ".join([
                    "-c listen_addresses=''",
                    f"-c unix_socket_directories='{socket}'",
                    f"-p {PORT}",
                    "-c shared_buffers=16MB",
                    "-c max_connections=40",
                    "-c fsync=on",
                    "-c full_page_writes=on",
                    "-c synchronous_commit=on",
                ]),
                "start",
            ]
        )

    def stop(mode="fast"):
        return command(
            [str(BIN / "pg_ctl"), "-D", str(data), "-m", mode, "-w", "-t", "20", "stop"],
            check=False,
        )

    def literal(value):
        return "'" + str(value).replace("'", "''") + "'"

    def intent(key, *, owner=USER_A, symbol="EURUSD", operation="open", quantity=0.01):
        return {
            "idempotencyKey": key,
            "ownerId": owner,
            "credentialOwnerId": owner,
            "provider": "metaapi",
            "symbol": symbol,
            "side": "buy" if operation == "open" else "sell",
            "type": "market",
            "quantity": quantity,
            "stopLoss": 1.05,
            "takeProfit": 1.15,
            "expectedPrice": 1.10,
            "operation": operation,
        }

    def revision(owner=USER_A):
        return scalar(f"SELECT midas.live_execution_revision('{owner}','metaapi');")

    def prepare(payload, expected_revision, *, check=True):
        owner = payload["ownerId"]
        durable_key = f"{owner}:metaapi:{payload['idempotencyKey']}"
        statement = (
            "SELECT midas.prepare_live_execution_intent_guarded("
            f"{literal(durable_key)},'{owner}','metaapi',NULL,"
            f"{literal(payload['idempotencyKey'])},{literal(json.dumps(payload))}::jsonb,"
            f"{literal(expected_revision)});"
        )
        return psql(statement, check=check), durable_key

    def mark(durable_key, state, receipt, *, check=True):
        receipt_sql = "NULL" if receipt is None else f"{literal(json.dumps(receipt))}::jsonb"
        return psql(
            "SELECT midas.mark_live_execution_intent("
            f"{literal(durable_key)},{literal(state)},{receipt_sql},NULL);",
            check=check,
        )

    def receipt(order="order-190000", position="position-190000", quantity=0.005, fees=0.01):
        return {
            "providerOrderId": order,
            "providerPositionId": position,
            "clientOrderId": "synthetic-native-190000",
            "status": "partially_filled",
            "filledQuantity": quantity,
            "averagePrice": 1.10,
            "fees": fees,
            "observedAt": 1000,
        }

    try:
        command([str(BIN / "initdb"), "-D", str(data), "-U", "midas_fixture", "-A", "trust", "--no-instructions"])
        start()
        started = True
        psql(
            """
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
"""
        )
        for name in BASE_MIGRATIONS + [TARGET_MIGRATION]:
            path = (ROOT / "supabase" / "migrations" / name).resolve()
            if path.parent != (ROOT / "supabase" / "migrations").resolve():
                raise RuntimeError("MIGRATION_PATH_NOT_ALLOWED")
            body = path.read_bytes()
            sources.append({"path": str(path.relative_to(ROOT)), "sha256": hashlib.sha256(body).hexdigest()})
            psql(body.decode())
        psql(f"INSERT INTO auth.users VALUES ('{USER_A}'),('{USER_B}');")

        durability = json.loads(scalar(
            "SELECT json_build_object("
            "'listen_addresses',current_setting('listen_addresses'),"
            "'fsync',current_setting('fsync'),"
            "'full_page_writes',current_setting('full_page_writes'),"
            "'synchronous_commit',current_setting('synchronous_commit'),"
            "'server_version',current_setting('server_version'));"
        ))
        record(
            "private_socket_and_durable_wal",
            durability["listen_addresses"] == ""
            and durability["fsync"] == "on"
            and durability["full_page_writes"] == "on"
            and durability["synchronous_commit"] == "on",
            durability,
        )

        acl = json.loads(scalar(
            "SELECT json_build_object("
            "'prepare_service',has_function_privilege('service_role','midas.prepare_live_execution_intent_guarded(text,uuid,text,uuid,text,jsonb,text)','EXECUTE'),"
            "'mark_service',has_function_privilege('service_role','midas.mark_live_execution_intent(text,text,jsonb,text)','EXECUTE'),"
            "'apply_service',has_function_privilege('service_role','midas.apply_live_execution_fill(text)','EXECUTE'),"
            "'apply_anon',has_function_privilege('anon','midas.apply_live_execution_fill(text)','EXECUTE'),"
            "'apply_authenticated',has_function_privilege('authenticated','midas.apply_live_execution_fill(text)','EXECUTE'));"
        ))
        record(
            "restricted_function_acl",
            acl == {
                "prepare_service": True,
                "mark_service": True,
                "apply_service": False,
                "apply_anon": False,
                "apply_authenticated": False,
            },
            acl,
        )

        expected_revision = revision()
        concurrency_payloads = [intent(f"concurrent-{number:02d}") for number in range(16)]

        def concurrent_prepare(payload):
            result, durable_key = prepare(payload, expected_revision, check=False)
            inserted = False
            if result.returncode == 0:
                inserted = json.loads(result.stdout)["inserted"] is True
            rejection = next(
                (name for name in ("RISK_SNAPSHOT_STALE", "LIVE_ACCOUNT_UNRESOLVED") if name in result.stderr),
                None,
            )
            return {"returncode": result.returncode, "inserted": inserted, "rejection": rejection, "key": durable_key}

        with ThreadPoolExecutor(max_workers=16) as pool:
            prepare_results = list(pool.map(concurrent_prepare, concurrency_payloads))
        inserted = [item for item in prepare_results if item["inserted"]]
        rejected = [item for item in prepare_results if item["returncode"] != 0 and item["rejection"]]
        record(
            "concurrent_prepare_serializes_one_account",
            len(inserted) == 1 and len(rejected) == 15,
            {
                "workers": 16,
                "inserted": len(inserted),
                "risk_snapshot_stale": sum(item["rejection"] == "RISK_SNAPSHOT_STALE" for item in rejected),
                "unresolved": sum(item["rejection"] == "LIVE_ACCOUNT_UNRESOLVED" for item in rejected),
            },
        )
        winning_key = inserted[0]["key"] if inserted else "missing"

        cumulative_receipt = receipt()

        def concurrent_mark(_):
            result = mark(winning_key, "submitted", cumulative_receipt, check=False)
            return {"returncode": result.returncode, "error": result.stderr.strip()[-300:]}

        with ThreadPoolExecutor(max_workers=16) as pool:
            mark_results = list(pool.map(concurrent_mark, range(16)))
        position = json.loads(scalar(
            f"SELECT json_build_object('quantity',signed_quantity,'fees',fees_today,'position',provider_position_id) "
            f"FROM midas.live_positions WHERE user_id='{USER_A}' AND provider='metaapi' AND symbol='EURUSD';"
        ))
        applied = json.loads(scalar(
            f"SELECT json_build_object('quantity',applied_filled_quantity,'fees',applied_fees) "
            f"FROM midas.live_execution_intents WHERE durable_key={literal(winning_key)};"
        ))
        record(
            "concurrent_cumulative_receipt_accounts_once",
            all(item["returncode"] == 0 for item in mark_results)
            and position == {"quantity": 0.005, "fees": 0.01, "position": "position-190000"}
            and applied == {"quantity": 0.005, "fees": 0.01},
            {"workers": 16, "successes": sum(item["returncode"] == 0 for item in mark_results), "position": position, "applied": applied},
        )

        before_crash = scalar(
            f"SELECT json_build_object("
            "'intent',(SELECT row_to_json(i) FROM midas.live_execution_intents i WHERE durable_key=" + literal(winning_key) + "),"
            f"'position',(SELECT row_to_json(p) FROM midas.live_positions p WHERE user_id='{USER_A}' AND provider='metaapi' AND symbol='EURUSD'),"
            "'risk',(SELECT row_to_json(r) FROM midas.live_daily_risk r WHERE user_id='" + USER_A + "' AND provider='metaapi'));"
        )
        stop("immediate")
        started = False
        start()
        started = True
        crash_recoveries += 1
        after_crash = scalar(
            f"SELECT json_build_object("
            "'intent',(SELECT row_to_json(i) FROM midas.live_execution_intents i WHERE durable_key=" + literal(winning_key) + "),"
            f"'position',(SELECT row_to_json(p) FROM midas.live_positions p WHERE user_id='{USER_A}' AND provider='metaapi' AND symbol='EURUSD'),"
            "'risk',(SELECT row_to_json(r) FROM midas.live_daily_risk r WHERE user_id='" + USER_A + "' AND provider='metaapi'));"
        )
        record(
            "committed_state_survives_immediate_crash_and_wal_recovery",
            before_crash == after_crash,
            {"snapshot_equal": before_crash == after_crash, "crash_recovery": 1},
        )

        pending_payload = intent("uncommitted-crash", owner=USER_B, symbol="GBPUSD")
        pending_revision = revision(USER_B)
        pending_key = f"{USER_B}:metaapi:{pending_payload['idempotencyKey']}"
        pending_sql = (
            "BEGIN; SELECT midas.prepare_live_execution_intent_guarded("
            f"{literal(pending_key)},'{USER_B}','metaapi',NULL,"
            f"{literal(pending_payload['idempotencyKey'])},{literal(json.dumps(pending_payload))}::jsonb,"
            f"{literal(pending_revision)}); SELECT pg_sleep(60); COMMIT;"
        )
        pending_env = dict(environment)
        pending_env["PGAPPNAME"] = "midas_native_uncommitted_crash"
        pending_process = subprocess.Popen(
            [
                str(BIN / "psql"), "-X", "-h", str(socket), "-p", PORT,
                "-d", "postgres", "-U", "midas_fixture", "-v", "ON_ERROR_STOP=1", "-q",
            ],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            env=pending_env,
        )
        assert pending_process.stdin is not None
        pending_process.stdin.write(pending_sql)
        pending_process.stdin.close()
        visible = False
        for _ in range(50):
            if scalar("SELECT count(*) FROM pg_stat_activity WHERE application_name='midas_native_uncommitted_crash' AND state='active';") == "1":
                visible = True
                break
            time.sleep(0.1)
        stop("immediate")
        started = False
        pending_process.wait(timeout=10)
        start()
        started = True
        crash_recoveries += 1
        pending_count = int(scalar(f"SELECT count(*) FROM midas.live_execution_intents WHERE durable_key={literal(pending_key)};"))
        record(
            "uncommitted_intent_rolls_back_after_immediate_crash",
            visible and pending_count == 0,
            {"transaction_observed_active": visible, "rows_after_recovery": pending_count, "crash_recovery": 2},
        )

        unknown_payload = intent("unknown-adoption", owner=USER_B, symbol="USDJPY")
        unknown_result, unknown_key = prepare(unknown_payload, revision(USER_B))
        mark(unknown_key, "unknown", None)
        adoption = mark(unknown_key, "confirmed", receipt("adopted-order", "adopted-position"), check=False)
        unknown_state = scalar(f"SELECT state FROM midas.live_execution_intents WHERE durable_key={literal(unknown_key)};")
        record(
            "unknown_order_identity_is_not_adopted",
            json.loads(unknown_result.stdout)["inserted"] is True
            and adoption.returncode != 0
            and "UNKNOWN_ORDER_ADOPTION_NOT_AUTHORIZED" in adoption.stderr
            and unknown_state == "unknown",
            {"rejection": "UNKNOWN_ORDER_ADOPTION_NOT_AUTHORIZED" if "UNKNOWN_ORDER_ADOPTION_NOT_AUTHORIZED" in adoption.stderr else "unexpected", "state": unknown_state},
        )

        numeric_string = mark(
            winning_key,
            "submitted",
            {
                "providerOrderId": "order-190000",
                "providerPositionId": "position-190000",
                "filledQuantity": "0.006",
                "averagePrice": 1.10,
                "fees": 0.012,
            },
            check=False,
        )
        record(
            "numeric_strings_are_rejected",
            numeric_string.returncode != 0 and "INVALID_PROVIDER_NUMERIC_FIELD" in numeric_string.stderr,
            {"rejection": "INVALID_PROVIDER_NUMERIC_FIELD" if "INVALID_PROVIDER_NUMERIC_FIELD" in numeric_string.stderr else "unexpected"},
        )

        unsupported = intent("unsupported-modify", owner=USER_B, symbol="AUDUSD")
        unsupported["operation"] = "modify"
        unsupported_result, _ = prepare(unsupported, revision(USER_B), check=False)
        record(
            "sltp_modify_is_not_implicitly_supported",
            unsupported_result.returncode != 0 and "UNSUPPORTED_LIVE_OPERATION" in unsupported_result.stderr,
            {"rejection": "UNSUPPORTED_LIVE_OPERATION" if "UNSUPPORTED_LIVE_OPERATION" in unsupported_result.stderr else "unexpected"},
        )

        log_text = log.read_text(errors="replace")
        record(
            "postgres_log_confirms_crash_recovery",
            crash_recoveries == 2
            and log_text.count("database system was interrupted") >= 2
            and log_text.count("database system is ready to accept connections") >= 3,
            {
                "crash_recoveries": crash_recoveries,
                "interrupted_markers": log_text.count("database system was interrupted"),
                "ready_markers": log_text.count("database system is ready to accept connections"),
            },
        )
    except Exception as error:
        failure = str(error)
    finally:
        if started:
            stop("fast")
        cluster_stopped = not (data / "postmaster.pid").exists()
        cluster_removed = False
        if cluster_stopped and cluster.parent == Path("/private/tmp") and cluster.name.startswith("midas-t1-pg190000-"):
            shutil.rmtree(cluster)
            cluster_removed = not cluster.exists()
        result = {
            "timestamp_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "mode": "synthetic_isolated_native_postgresql_190000",
            "status": "BLOCKED" if failure else ("FAIL" if any(test["status"] == "FAIL" for test in tests) else "PASS"),
            "failure": failure,
            "production_environment_changed": False,
            "stripe_replay_executed": False,
            "provider_requests": 0,
            "financial_orders": 0,
            "cluster_directory": str(cluster),
            "cluster_stopped": cluster_stopped,
            "cluster_removed": cluster_removed,
            "source_migrations": sources,
            "tests": tests,
            "passed": sum(test["status"] == "PASS" for test in tests),
            "failed": sum(test["status"] == "FAIL" for test in tests),
        }
        (HERE / "native-190000-result.json").write_text(json.dumps(result, indent=2) + "\n")
        print(json.dumps(result, indent=2))
    return 2 if failure else (1 if any(test["status"] == "FAIL" for test in tests) else 0)


if __name__ == "__main__":
    raise SystemExit(main())
