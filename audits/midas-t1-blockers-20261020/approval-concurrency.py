"""OVH fixture schema only; two sessions verify serialization, then remove it."""
import json
import re
import subprocess
import time
import uuid

# SQL_SOURCE and FIXTURE_SOURCE are injected from reviewed, local public sources.
schema = "midas_t1_approval_" + uuid.uuid4().hex[:12]
assert re.fullmatch(r"midas_t1_approval_[a-f0-9]{12}", schema)
command = ["docker", "exec", "-i", "purama-midas-supabase-db-production",
           "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "supabase_admin", "-d", "postgres"]
children = []
created = False
results = []


def query(sql):
    result = subprocess.run(command, input="SET statement_timeout='10s';\n" + sql,
                            text=True, capture_output=True, timeout=15)
    if result.returncode:
        raise RuntimeError("FIXTURE_QUERY_FAILED")
    return result.stdout.strip()


def start(sql):
    process = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                               stderr=subprocess.PIPE, text=True, bufsize=1)
    children.append(process)
    process.stdin.write("SET statement_timeout='10s'; SET lock_timeout='8s';\n" + sql + "\n")
    process.stdin.flush()
    return process


def await_lock(name):
    for _ in range(30):
        if query("SELECT count(*) FROM pg_stat_activity WHERE application_name='"
                 + name + "' AND wait_event_type='Lock';") == "1":
            return
        time.sleep(.1)
    raise RuntimeError("CONCURRENT_WAIT_NOT_OBSERVED")


fingerprint = """SELECT md5(coalesce(jsonb_agg(to_jsonb(t) ORDER BY id)::text,'[]'))
FROM midas.live_trading_authorizations t;"""
approval = f"""SELECT {schema}.approve_live_trading_authorization(
'11111111-1111-4111-8111-111111111111','metaapi',NULL,'system','fixture-v1',
(SELECT consented_at FROM {schema}.live_trading_authorizations),'fixture-only:race');"""
try:
    before = query(fingerprint)
    query(f"CREATE SCHEMA {schema} AUTHORIZATION supabase_admin; "
          f"REVOKE ALL ON SCHEMA {schema} FROM PUBLIC,anon,authenticated,service_role;")
    created = True
    fixtures = FIXTURE_SOURCE.replace("pg_temp.", schema + ".")
    fixtures = re.sub(r"CREATE TEMP TABLE ([a-z_]+)", rf"CREATE TABLE {schema}.\1", fixtures)
    function = SQL_SOURCE.replace("midas.", schema + ".").replace(
        "search_path=pg_catalog,midas", "search_path=pg_catalog," + schema)
    query(fixtures + "\n" + function)

    for direction in ["revocation-first", "approval-first"]:
        query(f"SELECT {schema}.reset_fixture();")
        first_action = (f"UPDATE {schema}.live_trading_authorizations SET status='revoked',revoked_at=now();"
                        if direction == "revocation-first" else approval)
        first = start("BEGIN; SELECT set_config('request.jwt.claim.role','service_role',true);\n"
                      + first_action + "\nSELECT 'FIXTURE_LOCK_HELD';")
        # psql has a statement timeout; only fixture statements can reach here.
        while True:
            line = first.stdout.readline()
            if not line:
                raise RuntimeError("FIXTURE_LOCK_NOT_ACQUIRED")
            if line.strip() == "FIXTURE_LOCK_HELD":
                break
        name = schema + "_" + ("a" if direction == "revocation-first" else "r")
        second_action = (approval if direction == "revocation-first" else
                         f"UPDATE {schema}.live_trading_authorizations SET status='revoked',revoked_at=now();")
        second = start(f"SET application_name='{name}'; BEGIN; "
                       "SELECT set_config('request.jwt.claim.role','service_role',true);\n"
                       + second_action + "\nCOMMIT;")
        await_lock(name)
        first.communicate("COMMIT;\n", timeout=12)
        _, error = second.communicate(timeout=12)
        if direction == "revocation-first":
            assert second.returncode != 0 and "existing pending consent required" in error
        else:
            assert second.returncode == 0
        assert first.returncode == 0
        assert query(f"SELECT status='revoked' AND revoked_at IS NOT NULL "
                     f"FROM {schema}.live_trading_authorizations;") == "t"
        results.append({"case": direction, "lock_wait_observed": True, "revocation_preserved": True})
    assert before == query(fingerprint)
finally:
    for process in children:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=5)
    if created:
        query(f"DROP SCHEMA {schema} CASCADE;")

assert query(f"SELECT count(*) FROM pg_namespace WHERE nspname='{schema}';") == "0"
print(json.dumps({"status": "PASS_ISOLATED_CONCURRENCY", "tests": len(results),
                  "results": results, "fixture_schema_removed": True,
                  "real_consents_unchanged": True, "production_function_modified": False}))
