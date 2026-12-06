#!/usr/bin/env python3
"""Private PostgreSQL WAL/integrity qualification. Synthetic rows only; no TCP.
Uses installed Homebrew binaries and actual MIDAS migrations, never Docker,
production variables, provider calls, secrets or shared databases.
"""
import argparse
import datetime
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
USER_A = '11111111-1111-4111-8111-111111111111'
USER_B = '22222222-2222-4222-8222-222222222222'
BASE_MIGRATIONS = [
    '20261016020000_live_execution_foundation.sql',
    '20261016040000_live_partial_fill_deltas.sql',
    '20261016050000_live_provider_position_ids.sql',
    '20261017101500_live_account_admission.sql',
]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--extra-migration', action='append', default=[])
    parser.add_argument('--output', default='postgres-recovery.json')
    args = parser.parse_args()
    binary = Path('/opt/homebrew/bin')
    for name in ('initdb', 'pg_ctl', 'psql'):
        if not (binary / name).is_file():
            raise SystemExit('LOCAL_POSTGRES_BINARY_MISSING')
    directory = Path(tempfile.mkdtemp(prefix='midas-t1-isolated-pg-', dir='/private/tmp'))
    directory.chmod(0o700)
    data = directory / 'data'
    socket = directory / 'socket'
    socket.mkdir(mode=0o700)
    log = directory / 'postgres.log'
    environment = {k: os.environ[k] for k in ('PATH', 'HOME', 'USER', 'TMPDIR', 'LANG') if k in os.environ}
    environment.update({'LC_ALL': 'C', 'PGDATABASE': 'postgres'})
    tests = []
    sources = []
    started = False
    failure = None

    def command(argv, *, sql=None, check=True):
        result = subprocess.run(argv, input=sql, text=True, capture_output=True, env=environment, timeout=30)
        if check and result.returncode:
            raise RuntimeError(result.stderr.strip()[-3000:])
        return result

    def query(sql, check=True):
        return command([str(binary / 'psql'), '-X', '-h', str(socket), '-p', '55843', '-d', 'postgres',
                        '-U', 'midas_fixture', '-v', 'ON_ERROR_STOP=1', '-A', '-t', '-q'], sql=sql, check=check)

    def scalar(sql):
        return query(sql).stdout.strip()

    def test(name, condition, evidence):
        tests.append({'name': name, 'status': 'PASS' if condition else 'FAIL', 'evidence': evidence})

    def start():
        command([str(binary / 'pg_ctl'), '-D', str(data), '-l', str(log), '-w', '-t', '15', '-o',
                 f"-c listen_addresses='' -c unix_socket_directories='{socket}' -p 55843 -c shared_buffers=16MB -c max_connections=10", 'start'])

    def intent(key, symbol='ETHUSD', operation='open', quantity=0.01, owner=USER_A):
        return {'idempotencyKey': key, 'ownerId': owner, 'credentialOwnerId': owner, 'provider': 'metaapi',
                'symbol': symbol, 'side': 'buy' if operation == 'open' else 'sell', 'type': 'market',
                'quantity': quantity, 'stopLoss': 2390, 'takeProfit': 2420, 'expectedPrice': 2400,
                'operation': operation}

    def literal(value):
        return "'" + str(value).replace("'", "''") + "'"

    def prepare(value, revision=None, check=True):
        owner = value['ownerId']
        if revision is None:
            revision = scalar(f"SELECT midas.live_execution_revision('{owner}','metaapi');")
        key = owner + ':metaapi:' + value['idempotencyKey']
        sql = f"SELECT midas.prepare_live_execution_intent_guarded({literal(key)},'{owner}','metaapi',NULL,{literal(value['idempotencyKey'])},{literal(json.dumps(value))}::jsonb,{literal(revision)});"
        return query(sql, check), key

    def mark(key, state, receipt, check=True):
        return query(f"SELECT midas.mark_live_execution_intent({literal(key)},{literal(state)},{literal(json.dumps(receipt))}::jsonb);", check)

    def receipt(order, position, quantity, fees, status='partially_filled'):
        return {'providerOrderId': order, 'providerPositionId': position, 'clientOrderId': 'synthetic-fixture',
                'status': status, 'filledQuantity': quantity, 'averagePrice': 2400, 'fees': fees,
                'observedAt': 1000}

    try:
        command([str(binary / 'initdb'), '-D', str(data), '-U', 'midas_fixture', '-A', 'trust', '--no-instructions'])
        start()
        started = True
        query("""
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth; CREATE SCHEMA midas;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE midas.broker_connections(id uuid PRIMARY KEY, validation_state text, permissions text[]);
GRANT USAGE ON SCHEMA auth,midas TO anon,authenticated,service_role;
""")
        for name in BASE_MIGRATIONS + args.extra_migration:
            path = (ROOT / 'supabase/migrations' / name).resolve()
            if path.parent != (ROOT / 'supabase/migrations').resolve():
                raise RuntimeError('MIGRATION_PATH_NOT_ALLOWED')
            blob = path.read_bytes()
            sources.append({'path': str(path.relative_to(ROOT)), 'sha256': hashlib.sha256(blob).hexdigest()})
            query(blob.decode())
        query(f"INSERT INTO auth.users VALUES ('{USER_A}'),('{USER_B}');")
        settings = json.loads(scalar("SELECT json_build_object('listen_addresses',current_setting('listen_addresses'),'fsync',current_setting('fsync'),'synchronous_commit',current_setting('synchronous_commit'),'server_version',current_setting('server_version'))"))
        test('isolated_socket_and_durable_wal', settings['listen_addresses'] == '' and settings['fsync'] == 'on' and settings['synchronous_commit'] == 'on', settings)

        value = intent('synthetic-open-0001')
        prepared, key = prepare(value)
        test('guarded_prepare_inserts_once', json.loads(prepared.stdout)['inserted'] is True, {'inserted': True})
        mark(key, 'submitted', receipt('order-1', 'position-1', .005, .01))
        before = json.loads(scalar(f"SELECT json_build_object('quantity',signed_quantity,'fees',fees_today,'position',provider_position_id) FROM midas.live_positions WHERE user_id='{USER_A}'"))
        command([str(binary / 'pg_ctl'), '-D', str(data), '-m', 'immediate', '-w', '-t', '15', 'stop'])
        started = False
        start()
        started = True
        after = json.loads(scalar(f"SELECT json_build_object('quantity',signed_quantity,'fees',fees_today,'position',provider_position_id) FROM midas.live_positions WHERE user_id='{USER_A}'"))
        test('wal_restart_preserves_partial_quantity_and_costs', before == after == {'quantity': .005, 'fees': .01, 'position': 'position-1'}, {'before': before, 'after': after})
        replay, _ = prepare(value)
        test('duplicate_intent_after_crash_is_not_inserted', json.loads(replay.stdout)['inserted'] is False, {'inserted': json.loads(replay.stdout)['inserted']})
        refused = prepare(intent('synthetic-other-0002'), check=False)[0]
        test('unresolved_account_blocks_another_intent', refused.returncode != 0 and 'LIVE_ACCOUNT_UNRESOLVED' in refused.stderr, {'sql_rejection': 'LIVE_ACCOUNT_UNRESOLVED' if 'LIVE_ACCOUNT_UNRESOLVED' in refused.stderr else 'unexpected'})
        for _ in range(2):
            mark(key, 'submitted', receipt('order-1', 'position-1', .005, .01))
        repeated = json.loads(scalar(f"SELECT json_build_object('quantity',signed_quantity,'fees',fees_today) FROM midas.live_positions WHERE user_id='{USER_A}'"))
        test('replayed_cumulative_fill_does_not_double_account', repeated == {'quantity': .005, 'fees': .01}, repeated)
        mark(key, 'canceled', receipt('order-1', 'position-1', .006, .012, 'canceled'))
        partial = json.loads(scalar(f"SELECT json_build_object('quantity',signed_quantity,'fees',fees_today) FROM midas.live_positions WHERE user_id='{USER_A}'"))
        test('canceled_remainder_preserves_racing_fill', partial == {'quantity': .006, 'fees': .012}, partial)
        count = scalar(f"SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','{USER_B}',false); SELECT count(*) FROM midas.live_positions;").splitlines()[-1]
        test('other_user_cannot_read_position', count == '0', {'visible_rows_for_other_user': int(count)})
        audit_update = query("UPDATE midas.live_execution_events SET state='confirmed' WHERE id=1;", check=False)
        test('audit_events_are_immutable', audit_update.returncode != 0 and 'immutable' in audit_update.stderr, {'update_rejected': audit_update.returncode != 0})

        # Proves the actual MT4 account model boundary using two provider ticket ids.
        # A second same-symbol open must not be aggregated into one arbitrary ticket.
        before_new = scalar(f"SELECT row_to_json(p) FROM midas.live_positions p WHERE user_id='{USER_A}'")
        second, secondkey = prepare(intent('synthetic-same-symbol-0003'), check=False)
        if second.returncode == 0:
            applied = mark(secondkey, 'confirmed', receipt('order-2', 'position-2', .01, .02, 'filled'), check=False)
            blocked = applied.returncode != 0
        else:
            blocked = True
        after_new = scalar(f"SELECT row_to_json(p) FROM midas.live_positions p WHERE user_id='{USER_A}'")
        summary = json.loads(after_new)
        test('distinct_mt4_tickets_are_not_merged_into_one_position', blocked and before_new == after_new,
             {'second_intent_blocked': second.returncode != 0, 'receipt_blocked': blocked,
              'position_quantity': summary['signed_quantity'], 'provider_position_id': summary['provider_position_id'],
              'expected_original_quantity': .006, 'expected_original_position': 'position-1'})
    except Exception as error:
        failure = str(error)
    finally:
        if started:
            command([str(binary / 'pg_ctl'), '-D', str(data), '-m', 'fast', '-w', '-t', '15', 'stop'], check=False)
        result = {'timestamp_utc': datetime.datetime.now(datetime.timezone.utc).isoformat(),
                  'mode': 'synthetic_isolated_postgresql', 'provider_requests': 0, 'financial_orders': 0,
                  'status': 'BLOCKED' if failure else ('FAIL' if any(t['status'] == 'FAIL' for t in tests) else 'PASS'),
                  'failure': failure,
                  'production_environment_changed': False, 'cluster_directory': str(directory),
                  'cluster_stopped': not (data / 'postmaster.pid').exists(), 'source_migrations': sources,
                  'tests': tests, 'passed': sum(t['status'] == 'PASS' for t in tests),
                  'failed': sum(t['status'] == 'FAIL' for t in tests)}
        (HERE / args.output).write_text(json.dumps(result, indent=2) + '\n')
        print(json.dumps(result, indent=2))
    return 2 if failure else (1 if any(t['status'] == 'FAIL' for t in tests) else 0)


if __name__ == '__main__':
    raise SystemExit(main())
