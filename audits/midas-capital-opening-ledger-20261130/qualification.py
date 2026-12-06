"""Opening scenarios and SOURCE-ONLY SQL executor for a T05 private OCI cluster.

No cluster lifecycle, second supervisor, recovery or import-side effects. The
operator must separately admit exact SQL, executor, fixtures, binaries, socket,
roles, baselines, transaction settings and lease before invoking main. No test
result is created by writing or reading this candidate.

Amounts below are synthetic exact DECIMAL account-currency values, not EUR/USD
conversion evidence or financial permission. SQL owner fixtures are allowed ONLY
in a disposable cluster; no client/Jev/service direct producer-table grant.
"""

CONTRACT = {
    "status": "NOT_EXECUTED",
    "currency": "USD",
    "current_net_credit": "10000",
    "midnight_net_credit": "10000",
    "credit_excluded": "5000",
    "initial_daily_loss": "0",
    "initial_broker_exposure": "0",
    "initial_risk_revision": "1",
    "risk_limit": "100",
    "producers": (
        "authenticated physical identity + policy + all-author UTC snapshot",
        "authenticated intent fingerprint + net sizing/stop/cost proof",
        "authenticated cumulative fill/close evidence + current snapshot loss",
        "qualified server commit-before-response boundary",
    ),
    "runner_requirements": (
        "one operator/runner; fresh private cluster; never historical f091 path",
        "separate real concurrent connections, barriers and committed readback",
        "fresh per-scenario fixture; raw SQL failure must abort scenario",
        "all RPC calls run as service_role, producer fixtures as isolated DB owner",
        "exact owner/account/env/common decision identity for both authors",
        "capture snapshot/reservation/consumption/event counts and exact money",
        "compare full historical schema/ACL before/after empty down",
        "exit0 + complete coherent evidence + proved shutdown; else FAIL/UNKNOWN",
    ),
}

# Each action is a specification for the future existing runner, not a mocked
# success. Bracketed references denote outputs from earlier committed actions.
# `stage_intent` authenticates and pins the full canonical fingerprint; it must
# not be substituted with an RPC caller's verified/cost/committed booleans.
SCENARIOS = (
    {
        "id": "concurrent-authors-006",
        "arrange": "fresh snapshot; two staged decisions MIDAS/Jev; each netRisk=60, quantity=1",
        "actions": (
            "barrier: reserve both on independent sessions, expected riskRevision=1",
            "read committed accounts/reservations on independent owner connection",
        ),
        "assert": ("exactly one successful reservation", "other refuses stale or risk limit",
                   "sum(reserve+exposure)=60", "one risk revision increment", "no consumptions"),
    },
    {
        "id": "idempotency-and-physical-alias",
        "arrange": "one physical account, two author connection aliases; one canonical request risk=60",
        "actions": ("concurrent identical reserve; replay after client restart",
                    "same key/different content; different key/same decision; different key/same intent",
                    "attempt second account row with same provider/env/physical ID"),
        "assert": ("one stable reservation ID and fingerprint", "all replays created=false",
                   "all conflicts refuse without mutation", "physical alias UNIQUE rejects second budget"),
    },
    {
        "id": "consume-concurrent-and-response-loss",
        "arrange": "reserved risk=60 with authenticated fresh identity/policy/intent",
        "actions": ("concurrent consume same reservation on independent sessions",
                    "discard winner response only AFTER observed database commit",
                    "restart client and PG cleanly, then replay consume and reserve"),
        "assert": ("one durable immutable consumption", "only initial consume winner=true",
                   "replays winner=false", "state=unknown; reserve=60; exposure=0",
                   "no second dispatch right; lost response never a permit"),
        "not_covered": "clean restart is not abrupt crash/fsync or actual PostgREST response-loss qualification",
    },
    {
        "id": "stale-policy-fence-and-missing-provenance",
        "arrange": "separate fresh fixture for each fault, preserve original fingerprint",
        "actions": ("reserve/consume with expired/future snapshot, wrong UTC day or risk revision",
                    "change snapshotRevision, policyRevision or account fence between reserve/consume",
                    "omit authenticated intent evidence, expire it, or give wrong hash/cost ref",
                    "wrong owner, account, environment, currency, unknown aliases/costs, blocked account"),
        "assert": ("all unsafe admissions refuse", "no consumption created",
                   "existing reserve/fence/state unchanged", "no fallback defaults/FX/credit used"),
    },
    {
        "id": "net-credit-daily-and-position-limits",
        "arrange": "current net=10000, UTC midnight net=8000; gross credit must not enlarge either",
        "actions": ("risk=101 rejects position limit", "risk=81 rejects smaller-capital daily limit",
                    "daily loss=10, broker exposure=20, existing reserve=30: risk=21 rejects",
                    "same fixture risk=20 succeeds exactly at 80 daily bound"),
        "assert": ("exact decimal comparisons", "no credit or JS float rounding",
                   "all old reserves and external/pre-existing risk counted"),
    },
    {
        "id": "partial-fill-duplicate-out-of-order",
        "arrange": "consumed reservation qty=1 risk=60; authenticated current snapshot",
        "actions": ("stage fill E1 eventRevision=1 cumulativeQty=0.4 exposureRisk=24; reconcile",
                    "replay E1 concurrently and after restart",
                    "stage E2 revision=2 cumulativeQty=0.7 exposureRisk=42; reconcile",
                    "stage unique E3 revision=3 cumulativeQty=0.6 exposureRisk=36; reconcile",
                    "attempt distinct eventId with duplicate revision=1; expect UNIQUE staging rejection"),
        "assert": ("after E1 reserve=36 exposure=24", "after E2 reserve=18 exposure=42",
                   "each event applied at most once; total coverage=60",
                   "E3 outcome=stale; reserve=18 exposure=42 coverage=60 unchanged, no release",
                   "duplicate revision staging rejection is separate from reconcile stale branch",
                   "fence and consumption retained"),
    },
    {
        "id": "conflicting-fill-and-definitive-close",
        "arrange": "separate fixtures after partial fill reserve=36 exposure=24",
        "actions": ("nonclosed fill exposure decreases or cumQty exceeds original => held",
                    "overrun exposure exceeds reserved+exposure => account blocks, risk retained",
                    "closed proof with nonzero exposure/expired snapshot refuses",
                    "authenticated definitive zero-risk close, current snapshot includes realized loss"),
        "assert": ("contradictions never release old reserve", "account blocks on discrepancy",
                   "valid close alone yields reserve=0 exposure=0 state=closed",
                   "consume replay still loses; no fence deletion or new emission"),
    },
    {
        "id": "pre-existing-reconciliation",
        "arrange": "snapshot includes bounded pre-existing risk=70 from every author, net capital=10000",
        "actions": ("new risk=31 refuses", "risk=30 succeeds at bound",
                    "unknown/unbounded pre-existing position => no admissible authenticated snapshot",
                    "fill event for unbound reservation or wrong account refuses"),
        "assert": ("external risk never omitted/subtracted on alias", "no invented ledger import of old position",
                   "pre-existing observations authenticated by future producer, never client flags"),
    },
    {
        "id": "acl-rls-immutability-and-down",
        "arrange": "migration on empty isolated schema plus pinned historical schema/ACL baseline",
        "actions": ("anon/authenticated cannot call RPC or read/write any new table",
                    "service_role can execute only three opening RPCs, cannot directly mutate producers/fences",
                    "owner attempts UPDATE/DELETE/TRUNCATE of immutable consume/evidence/receipts => rejects",
                    "down with any account/reservation/evidence/fence refuses transactionally",
                    "separate virgin migration/down then compare full schema/ACL to baseline"),
        "assert": ("RLS enabled; zero client policies", "PUBLIC execute revoked on every helper/RPC",
                   "no historical ACL/data changed", "no CASCADE", "empty rollback restores baseline only"),
    },
)

LIMITS = (
    "NOT a real broker, strategy, EUR/USD unit conversion or permission qualification",
    "No producer bindings or PostgREST commit configuration supplied by these five files",
    "No abrupt crash, real lost RPC response, interhost ordering or fsync test executed",
    "No SQL/fixtures/initdb/AST/test is executed by defining or reading this recipe",
    "Application rollback preserves database fences/reserves and keeps financial stop engaged",
)

# SOURCE CANDIDATE ONLY. Runtime admission is a separate T05/T1 decision.
# Imports define an executor; importing this module NEVER connects or writes.
import argparse
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
import hashlib
import json
import os
from pathlib import Path
import re
import selectors
import signal
import stat
import subprocess
import sys
import threading
import time
import uuid

SQL_SHA = 'a2b3492e40ef6704f3b249f3a6fbe87ec6021e67974a3318c43bdb16910c7003'
DOWN_SHA = '948afd48a55de0069fbd8b47cb50475c10a634ff4dd735c049f8177d6de4eb43'
FIELDS = ('version', 'ownerId', 'accountId', 'environment', 'currency', 'currencyDigits',
          'decisionId', 'intentId', 'idempotencyKey', 'operation', 'target', 'orderFingerprint',
          'quantity', 'netRisk', 'snapshotRevision', 'riskRevision', 'policyRevision',
          'accountFence', 'costEvidenceRef')
TABLES = ('portfolios', 'accounts', 'intent_evidence', 'reservations', 'consumptions', 'fill_evidence', 'fill_receipts')
RPCS = ('reserve_capital_opening(uuid,uuid,jsonb,text)',
        'consume_capital_opening(uuid,uuid,uuid,text,bigint,uuid)',
        'reconcile_capital_opening(uuid,uuid,text)')
OWNER = '11111111-1111-4111-8111-111111111111'
OTHER = '22222222-2222-4222-8222-222222222222'


def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)


def digest(body):
    return hashlib.sha256(body).hexdigest()


def literal(value):
    return "'" + str(value).replace("'", "''") + "'"


def identifier(value):
    require(isinstance(value, str) and re.fullmatch(r'[a-z][a-z0-9_]{0,62}', value),
            'SYNTHETIC_IDENTIFIER_REQUIRED')
    return '"' + value + '"'


def private_json(path, expected_hash=None):
    path = Path(path)
    require(path.is_absolute() and not path.is_symlink(), 'PRIVATE_JSON_PATH_REQUIRED')
    fd = os.open(str(path), os.O_RDONLY | os.O_NOFOLLOW)
    try:
        info = os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid()
                and not info.st_mode & 0o077 and info.st_size <= 65536, 'PRIVATE_JSON_OWNER_MODE_SIZE')
        with os.fdopen(fd, 'rb', closefd=False) as stream:
            body = stream.read(65537)
        require(len(body) <= 65536, 'PRIVATE_JSON_OVERSIZE')
    finally:
        os.close(fd)
    if expected_hash is not None:
        require(digest(body) == expected_hash, 'ADMISSION_MANIFEST_HASH_MISMATCH')
    return json.loads(body)


class OpeningSQLExecutor:
    """Own psql handles only. OCI/PG lifecycle/quotas/authority belong to T05.

    No initdb, pg_ctl, process discovery, PID adoption, Docker or remote client.
    The manifest pins metadata; ONLY the operator validates its authorization.
    """
    def __init__(self, manifest, manifest_hash):
        self.m = manifest
        self.manifest_hash = manifest_hash
        self.handles = set()
        self.lock = threading.RLock()
        self.cancelled = threading.Event()
        self.pending = None
        self.finalizing = False
        self.results = []
        self.evidence = []
        self.counter = 0
        self.deadline = time.monotonic() + manifest['seconds']
        self.db = manifest['databases']['scenarios']
        self.virgin = manifest['databases']['virgin']
        require(self.db != self.virgin, 'DISTINCT_DATABASES_REQUIRED')
        for name in (self.db, self.virgin, manifest['ownerRole']):
            identifier(name)
        require(manifest['format'] == 'midas-opening-oci-sql-v1'
                and manifest['operator'] == 'T05'
                and manifest['scope'] == 'fresh-private-oci-opening-only'
                and os.getuid() == manifest['uid'] and os.getuid() != 0,
                'EXACT_PRIVATE_OPERATOR_BINDING_REQUIRED')
        require(isinstance(manifest['seconds'], int) and 30 <= manifest['seconds'] <= 210,
                'ADMITTED_ACTIVE_DEADLINE_REQUIRED')
        require(re.fullmatch(r'[a-zA-Z0-9_-]{8,24}', manifest['nonce']), 'ADMISSION_NONCE_8_TO_24_REQUIRED')
        self.prefix = 'opening_' + manifest['nonce']
        self.psql = Path(manifest['psql']['path'])
        require(self.psql.is_absolute() and not self.psql.is_symlink()
                and self.psql.is_file() and os.access(self.psql, os.X_OK)
                and digest(self.psql.read_bytes()) == manifest['psql']['sha256'], 'PSQL_BINARY_PIN_MISMATCH')
        self.socket = Path(manifest['cluster']['socketDirectory'])
        require(self.socket.is_absolute() and not self.socket.is_symlink()
                and self.socket.stat().st_uid == os.getuid()
                and not self.socket.stat().st_mode & 0o077, 'PRIVATE_UNIX_SOCKET_DIRECTORY_REQUIRED')
        port = manifest['cluster']['port']
        require(isinstance(port, int) and 1024 <= port <= 65535, 'EXACT_PORT_REQUIRED')
        socket_file = self.socket / ('.s.PGSQL.' + str(port))
        require(not socket_file.is_symlink() and stat.S_ISSOCK(socket_file.stat().st_mode)
                and socket_file.stat().st_uid == os.getuid(), 'PRIVATE_UNIX_SOCKET_REQUIRED')
        self.env = {'LC_ALL': 'C', 'LANG': 'C', 'HOME': '/nonexistent',
                    'PGPASSFILE': '/dev/null', 'PGSERVICEFILE': '/dev/null',
                    'PGSYSCONFDIR': '/nonexistent', 'PGCONNECT_TIMEOUT': '3'}
        self.sources = {}
        root = Path(__file__).resolve().parents[2]
        for key, path, sha in (
                ('migration', root / 'supabase/migrations/20261130010000_live_execution_opening_ledger.sql', SQL_SHA),
                ('down', Path(__file__).with_name('down.sql'), DOWN_SHA)):
            body = path.read_bytes()
            require(digest(body) == sha == manifest['sources'][key], 'SQL_PAYLOAD_PIN_MISMATCH')
            self.sources[key] = body.decode('utf8')
        require(manifest['sources']['executor'] == digest(Path(__file__).read_bytes()),
                'EXECUTOR_SELF_PIN_MISMATCH')
        require(manifest['sources']['bootstrap'] and manifest['admissionReceiptSha256']
                and manifest['cluster']['generation'], 'OPERATOR_PROVENANCE_PINS_REQUIRED')

    def interrupted(self, signum, _frame):
        self.pending = signum
        self.cancelled.set()
        if self.finalizing:
            raise KeyboardInterrupt('FINAL_PUBLICATION_INTERRUPTED')

    def checkpoint(self):
        require(not self.cancelled.is_set(), 'EXECUTION_INTERRUPTED')
        require(time.monotonic() < self.deadline, 'ADMITTED_ACTIVE_DEADLINE_EXCEEDED')

    def reap(self, process):
        # Popen handle is our acquisition proof. No PID supplied by SQL/JSON.
        if process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=3)
        else:
            process.wait(timeout=3)
        require(process.poll() is not None, 'OWN_PSQL_NOT_REAPED')

    def command(self, argv, payload=b'', app=None):
        self.checkpoint()
        require(len(payload) <= 524288, 'SQL_INPUT_LIMIT')
        process = None
        selector = None
        result = [bytearray(), bytearray()]
        try:
            # Handler records only: no async exception between Popen and assignment.
            with self.lock:
                self.checkpoint()
                environment = dict(self.env)
                environment['PGAPPNAME'] = app or self.prefix
                process = subprocess.Popen(argv, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                           stderr=subprocess.PIPE, env=environment, close_fds=True)
                self.handles.add(process)
            self.checkpoint()
            selector = selectors.DefaultSelector()
            for pipe, index in ((process.stdout, 0), (process.stderr, 1)):
                os.set_blocking(pipe.fileno(), False)
                selector.register(pipe, selectors.EVENT_READ, index)
            os.set_blocking(process.stdin.fileno(), False)
            if payload:
                selector.register(process.stdin, selectors.EVENT_WRITE, 2)
            else:
                process.stdin.close()
            sent = 0
            end = min(self.deadline, time.monotonic() + 15)
            while selector.get_map():
                self.checkpoint()
                require(time.monotonic() < end, 'OWN_PSQL_COMMAND_TIMEOUT')
                for event, _ in selector.select(timeout=0.05):
                    if event.data == 2:
                        try:
                            sent += os.write(event.fd, payload[sent:sent + 16384])
                        except BrokenPipeError:
                            sent = len(payload)
                        if sent == len(payload):
                            selector.unregister(event.fileobj)
                            event.fileobj.close()
                    else:
                        chunk = os.read(event.fd, 8192)
                        if not chunk:
                            selector.unregister(event.fileobj)
                        else:
                            require(sum(map(len, result)) + len(chunk) <= 1048576,
                                    'COMBINED_OUTPUT_LIMIT')
                            result[event.data].extend(chunk)
            code = process.wait(timeout=max(0.01, min(3, end - time.monotonic())))
            return code, result[0].decode('utf8'), result[1].decode('utf8')
        finally:
            try:
                if process is not None:
                    self.reap(process)
            finally:
                if selector is not None:
                    selector.close()
                if process is not None:
                    for pipe in (process.stdin, process.stdout, process.stderr):
                        if pipe is not None:
                            pipe.close()
                    with self.lock:
                        if process.poll() is not None:
                            self.handles.discard(process)

    def sql(self, sql, database=None, role=None, expected=None, app=None, allowed_errors=()):
        require(role is None or role in ('service_role', 'anon', 'authenticated'), 'ROLE_NOT_ALLOWED')
        db = database or self.db
        require(db in (self.db, self.virgin), 'DATABASE_OUTSIDE_ADMISSION')
        prefix = ("\\set VERBOSITY verbose\n"
                  "SET statement_timeout='12s'; SET lock_timeout='10s'; SET client_min_messages=warning;\n")
        if role:
            prefix += 'SET ROLE ' + identifier(role) + ';\n'
        args = [str(self.psql), '-X', '-w', '-qAt', '-h', str(self.socket),
                '-p', str(self.m['cluster']['port']), '-U', self.m['ownerRole'],
                '-d', db, '-v', 'ON_ERROR_STOP=1']
        code, out, err = self.command(args, (prefix + sql + '\n').encode('utf8'), app)
        if code == 3 and allowed_errors:
            for state, message in allowed_errors:
                if re.search(r'ERROR:\s+' + re.escape(state) + ':', err) and message in err:
                    return {'sqlstate': state, 'message': message, 'exit': code}
        if expected is not None:
            state, message = expected
            require(code == 3 and re.search(r'ERROR:\s+' + re.escape(state) + ':', err)
                    and message in err, 'EXPECTED_SQL_REFUSAL_NOT_OBSERVED:' + state + ':' + message)
            return {'sqlstate': state, 'message': message, 'exit': code}
        require(code == 0, 'UNEXPECTED_SQL_FAILURE:' + err[-2000:])
        return out.strip()

    def value(self, sql, **kwargs):
        return json.loads(self.sql(sql, **kwargs), parse_float=Decimal)

    def check(self, ok, name, evidence=None):
        self.checkpoint()
        require(ok, 'ORACLE_FAILED:' + name)
        self.evidence.append({'oracle': name, 'status': 'PASS', 'evidence': evidence})

    def portfolio(self, **changes):
        fields = dict(id=str(uuid.uuid4()), environment='demo', currency='USD', currency_digits=2,
                      snapshot_evidence='SYNTHETIC_PORTFOLIO', snapshot_revision=1,
                      current_net_credit='10000', midnight_net_credit='10000', adjusted_daily_loss='0',
                      broker_exposure='0', all_authors_complete=True, costs_bounded=True, blocked=False)
        fields.update(changes)
        names = ','.join(identifier(x) for x in fields)
        vals = [str(v).lower() if isinstance(v, bool) else literal(v) for v in fields.values()]
        self.sql('INSERT INTO midas.capital_opening_portfolios (' + names
                 + ',utc_day,observed_at,valid_until) VALUES (' + ','.join(vals)
                 + ",(clock_timestamp() AT TIME ZONE 'UTC')::date,clock_timestamp()-interval '1second',"
                   "clock_timestamp()+interval '5minutes');")
        return fields['id']

    def account(self, **changes):
        self.counter += 1
        aid, fence = str(uuid.uuid4()), str(uuid.uuid4())
        portfolio = changes.pop('portfolio_id', None)
        if portfolio is None:
            portfolio = self.portfolio(**{key: changes[key] for key in ('current_net_credit', 'midnight_net_credit')
                                         if key in changes})
        fields = dict(id=aid, portfolio_id=portfolio, owner_id=OWNER, provider='capital', environment='demo',
                      physical_account_id='synthetic-' + aid, currency='USD', currency_digits=2,
                      identity_evidence='SYNTHETIC_OWNER_FIXTURE', policy_evidence='SYNTHETIC_POLICY',
                      snapshot_evidence='SYNTHETIC_SNAPSHOT', policy_revision='policy-v1',
                      snapshot_revision=1, risk_revision=1, fence=fence,
                      current_net_credit='10000', midnight_net_credit='10000', adjusted_daily_loss='0',
                      broker_exposure='0', all_authors_complete=True, costs_bounded=True,
                      aliases_resolved=True, blocked=False)
        fields.update(changes)
        names = ','.join(identifier(x) for x in fields)
        vals = [str(v).lower() if isinstance(v, bool) else literal(v) for v in fields.values()]
        self.sql('INSERT INTO midas.capital_opening_accounts (' + names
                 + ',utc_day,observed_at,valid_until) VALUES (' + ','.join(vals)
                 + ",(clock_timestamp() AT TIME ZONE 'UTC')::date,clock_timestamp()-interval '1second',"
                   "clock_timestamp()+interval '5minutes');")
        return fields

    def request(self, account, risk='60', **changes):
        token = str(uuid.uuid4())
        req = dict(version='opening-v1', ownerId=account['owner_id'], accountId=account['id'], environment='demo',
                   currency='USD', currencyDigits='2', decisionId='decision-' + token,
                   intentId='intent-' + token, idempotencyKey='key-' + token, operation='openPosition',
                   target='SYNTHETIC_EURUSD_NOT_BROKER', orderFingerprint='a' * 64, quantity='1',
                   netRisk=risk, snapshotRevision=str(account['snapshot_revision']), riskRevision='1',
                   policyRevision=account['policy_revision'], accountFence=account['fence'],
                   costEvidenceRef='SYNTHETIC_NET_COST')
        req.update(changes)
        fp = digest(''.join(str(len(req[k].encode('utf8'))) + ':' + req[k] for k in FIELDS).encode('utf8'))
        return req, fp

    def stage(self, request, fingerprint, expired=False):
        self.sql('INSERT INTO midas.capital_opening_intent_evidence '
                 '(account_id,decision_id,fingerprint,cost_evidence_ref,evidence_ref,observed_at,valid_until) VALUES ('
                 + ','.join(literal(request[k]) for k in ('accountId', 'decisionId')) + ','
                 + literal(fingerprint) + ',' + literal(request['costEvidenceRef'])
                 + ",'SYNTHETIC_OWNER_INTENT',clock_timestamp()-interval '2minutes',clock_timestamp()"
                 + ("-interval '1minute'" if expired else "+interval '5minutes'") + ');')

    def reserve_sql(self, request, fingerprint, owner=OWNER):
        return 'SELECT midas.reserve_capital_opening(' + literal(owner) + ',' + literal(request['accountId']) \
               + ',' + literal(json.dumps(request)) + '::jsonb,' + literal(fingerprint) + ');'

    def reserve(self, account, risk='60'):
        req, fp = self.request(account, risk)
        self.stage(req, fp)
        row = self.value(self.reserve_sql(req, fp), role='service_role')
        self.check(row['created'] is True, 'reservation-created')
        return req, fp, row

    def consume_sql(self, account, fp, row):
        return 'SELECT midas.consume_capital_opening(' + ','.join(literal(v) for v in (
            OWNER, account['id'], row['reservationId'], fp, row['riskRevision'], account['fence'])) + ');'

    def update_account(self, account, assignments):
        self.sql('UPDATE midas.capital_opening_accounts SET risk_revision=risk_revision+1,'
                 'snapshot_revision=snapshot_revision+1,' + assignments + ' WHERE id=' + literal(account['id']) + ';')

    def reservation_state(self, row):
        return self.value("SELECT json_build_object('reserve',reserved_risk::text,'exposure',exposure_risk::text,"
                          "'quantity',cumulative_quantity::text,'state',state,'fillRevision',fill_revision,"
                          "'consumed',(SELECT count(*) FROM midas.capital_opening_consumptions WHERE reservation_id=r.id))"
                          ' FROM midas.capital_opening_reservations r WHERE id=' + literal(row['reservationId']) + ';')

    def snapshot(self, account):
        return self.sql("SELECT jsonb_build_object('account',(SELECT to_jsonb(a) FROM midas.capital_opening_accounts a WHERE id="
                        + literal(account['id']) + "),'rows',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY id),'[]')"
                        ' FROM midas.capital_opening_reservations r WHERE account_id=' + literal(account['id'])
                        + "),'consumptions',(SELECT count(*) FROM midas.capital_opening_consumptions c JOIN "
                        'midas.capital_opening_reservations r ON r.id=c.reservation_id WHERE r.account_id='
                        + literal(account['id']) + '));')

    def concurrent(self, account, statements, role='service_role', refusals=(), portfolio=False):
        relation, key = ('portfolios', account['portfolio_id']) if portfolio else ('accounts', account['id'])
        # Block account in a separately observed owner transaction, then verify
        # BOTH RPC sessions really wait on database locks before releasing it.
        tag = self.prefix + '_' + uuid.uuid4().hex[:8]
        blocker = tag + '_b'
        apps = [tag + '_0', tag + '_1']
        with ThreadPoolExecutor(max_workers=3) as pool:
            hold = pool.submit(self.sql, 'BEGIN; SELECT id FROM midas.capital_opening_' + relation + ' WHERE id='
                               + literal(key) + ' FOR UPDATE; SELECT pg_sleep(4); COMMIT;', app=blocker)
            end = min(self.deadline, time.monotonic() + 2)
            while self.sql("SELECT count(*) FROM pg_stat_activity WHERE application_name=" + literal(blocker)
                          + " AND wait_event='PgSleep';") != '1':
                self.checkpoint()
                require(time.monotonic() < end, 'BARRIER_OWNER_NOT_OBSERVED')
                time.sleep(0.025)
            require(len(statements) == 2, 'EXACT_TWO_CONCURRENT_SESSIONS_REQUIRED')
            jobs = [pool.submit(self.sql, text, role=role, app=app, allowed_errors=refusals)
                    for text, app in zip(statements, apps)]
            end = min(self.deadline, time.monotonic() + 2)
            while self.sql('SELECT count(*) FROM pg_stat_activity WHERE application_name IN ('
                          + ','.join(literal(x) for x in apps) + ") AND wait_event_type='Lock';") != '2':
                self.checkpoint()
                require(time.monotonic() < end, 'TWO_REAL_LOCK_WAITERS_NOT_OBSERVED')
                time.sleep(0.025)
            self.check(True, 'two-independent-lock-waiters', apps)
            hold.result()
            return [job.result() for job in jobs]

    def fill(self, account, row, event, revision, quantity, exposure, closed=False, snapshot=1, expected=None):
        self.sql('INSERT INTO midas.capital_opening_fill_evidence '
                 '(account_id,event_id,reservation_id,snapshot_revision,event_revision,cumulative_quantity,'
                 'exposure_risk,definitive_closed,evidence_ref) VALUES ('
                 + ','.join(literal(v) for v in (account['id'], event, row['reservationId'], snapshot,
                                                revision, quantity, exposure))
                 + ',' + ('true' if closed else 'false') + ",'SYNTHETIC_OWNER_FILL');", expected=expected)

    def reconcile_sql(self, account, event):
        return 'SELECT midas.reconcile_capital_opening(' + ','.join(literal(x) for x in (OWNER, account['id'], event)) + ');'

    def coverage(self, row, reserve, exposure):
        state = self.reservation_state(row)
        self.check(Decimal(state['reserve']) == Decimal(reserve)
                   and Decimal(state['exposure']) == Decimal(exposure), 'exact-coverage', state)
        return state

    def schema_snapshot(self, database):
        # Explicit SQL-catalog coverage, not a pg_dump replacement. The external
        # operator must additionally certify full schema/ACL dump equality; the
        # report keeps that independent gate NON_TESTED until a bound receipt.
        sql = """SELECT jsonb_build_object(
          'namespaces',(SELECT coalesce(jsonb_agg(jsonb_build_array(nspname,pg_get_userbyid(nspowner),nspacl) ORDER BY nspname),'[]') FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname<>'information_schema'),
          'relations',(SELECT coalesce(jsonb_agg(jsonb_build_array(n.nspname,c.relname,c.relkind,pg_get_userbyid(c.relowner),c.relacl,c.relrowsecurity,c.relforcerowsecurity,c.reloptions) ORDER BY n.nspname,c.relname),'[]') FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'),
          'columns',(SELECT coalesce(jsonb_agg(jsonb_build_array(n.nspname,c.relname,a.attnum,a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,a.attacl,pg_get_expr(d.adbin,d.adrelid)) ORDER BY n.nspname,c.relname,a.attnum),'[]') FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_attrdef d ON d.adrelid=c.oid AND d.adnum=a.attnum WHERE a.attnum>0 AND NOT a.attisdropped AND n.nspname !~ '^pg_' AND n.nspname<>'information_schema'),
          'constraints',(SELECT coalesce(jsonb_agg(jsonb_build_array(n.nspname,c.conname,pg_get_constraintdef(c.oid,true)) ORDER BY n.nspname,c.conname,pg_get_constraintdef(c.oid,true)),'[]') FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'),
          'indexes',(SELECT coalesce(jsonb_agg(jsonb_build_array(schemaname,tablename,indexname,indexdef) ORDER BY schemaname,indexname),'[]') FROM pg_indexes WHERE schemaname !~ '^pg_' AND schemaname<>'information_schema'),
          'functions',(SELECT coalesce(jsonb_agg(jsonb_build_array(n.nspname,p.proname,pg_get_function_identity_arguments(p.oid),pg_get_functiondef(p.oid),pg_get_userbyid(p.proowner),p.proacl) ORDER BY n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)),'[]') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE p.prokind IN ('f','p') AND n.nspname !~ '^pg_' AND n.nspname<>'information_schema'),
          'types',(SELECT coalesce(jsonb_agg(jsonb_build_array(n.nspname,t.typname,t.typtype,pg_get_userbyid(t.typowner),t.typacl,format_type(t.typbasetype,t.typtypmod),t.typnotnull,t.typdefault) ORDER BY n.nspname,t.typname),'[]') FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname !~ '^pg_' AND n.nspname<>'information_schema'),
          'triggers',(SELECT coalesce(jsonb_agg(jsonb_build_array(n.nspname,c.relname,t.tgname,pg_get_triggerdef(t.oid,true),t.tgenabled) ORDER BY n.nspname,c.relname,t.tgname),'[]') FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE NOT t.tgisinternal AND n.nspname !~ '^pg_' AND n.nspname<>'information_schema'),
          'policies',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY schemaname,tablename,policyname),'[]') FROM pg_policies p WHERE schemaname !~ '^pg_' AND schemaname<>'information_schema'),
          'defaultAcl',(SELECT coalesce(jsonb_agg(jsonb_build_array(pg_get_userbyid(d.defaclrole),n.nspname,d.defaclobjtype,d.defaclacl) ORDER BY d.defaclrole,n.nspname,d.defaclobjtype),'[]') FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid=d.defaclnamespace),
          'roles',(SELECT jsonb_agg(jsonb_build_array(rolname,rolsuper,rolinherit,rolcreaterole,rolcreatedb,rolcanlogin,rolreplication,rolbypassrls,rolconfig) ORDER BY rolname) FROM pg_roles),
          'memberships',(SELECT coalesce(jsonb_agg(jsonb_build_array(pg_get_userbyid(roleid),pg_get_userbyid(member),admin_option) ORDER BY roleid,member),'[]') FROM pg_auth_members)
        );"""
        return self.sql(sql, database=database)

    def preflight(self):
        code, version, _ = self.command([str(self.psql), '--version'])
        require(code == 0 and version.strip() == self.m['psql']['version'], 'PSQL_VERSION_MISMATCH')
        for database in (self.db, self.virgin):
            self.identity(database)
            baseline = self.schema_snapshot(database)
            require(digest(baseline.encode()) == self.m['baselineCatalogSha256'][database],
                    'ACTUAL_BASELINE_CATALOG_MISMATCH')
            require(self.sql("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "
                             "WHERE n.nspname='midas' AND c.relname LIKE 'capital_opening_%';",
                             database=database) == '0', 'FRESH_DATABASE_REQUIRED')
            require(self.sql('SELECT count(*) FROM auth.users;', database=database) == '0',
                    'EMPTY_SYNTHETIC_AUTH_REQUIRED')
            require(self.sql("SELECT count(*) FROM pg_stat_activity WHERE datname=" + literal(database)
                             + " AND pid<>pg_backend_pid();", database=database) == '0',
                    'DATABASE_HAS_OTHER_SESSIONS')
            self.evidence.append({'database': database, 'baselineCatalogSha256': digest(baseline.encode()),
                                  'bootstrapPin': self.m['sources']['bootstrap']})

    def table_data_snapshot(self):
        rows = self.value("SELECT coalesce(json_agg(json_build_array(n.nspname,c.relname) ORDER BY n.nspname,c.relname),'[]') "
                          "FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p') "
                          "AND n.nspname IN ('auth','midas','public');")
        require(len(rows) <= 256, 'PRIVATE_BASELINE_RELATION_LIMIT')
        result = {}
        for schema, table in rows:
            text = self.sql("SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]') FROM "
                            + identifier(schema) + '.' + identifier(table) + ' t;')
            result[schema + '.' + table] = digest(text.encode())
        return result

    def identity(self, database, expected_start=None):
        row = self.value("SELECT json_build_object('database',current_database(),'sessionRole',session_user,"
                         "'effectiveRole',current_user,'dataDirectory',current_setting('data_directory'),"
                         "'systemIdentifier',(SELECT system_identifier::text FROM pg_control_system()),"
                         "'postmasterStartedAt',pg_postmaster_start_time()::text,"
                         "'serverVersionNum',current_setting('server_version_num'),"
                         "'port',current_setting('port'),'listen',current_setting('listen_addresses'),"
                         "'unixSocketDirectories',current_setting('unix_socket_directories'),"
                         "'encoding',current_setting('server_encoding'),'fsync',current_setting('fsync'),"
                         "'fullPageWrites',current_setting('full_page_writes'),'synchronousCommit',current_setting('synchronous_commit'),"
                         "'recovery',pg_is_in_recovery(),'databaseOwner',(SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname=current_database()));",
                         database=database)
        cluster = self.m['cluster']
        expected = {'database': database, 'sessionRole': self.m['ownerRole'],
                    'effectiveRole': self.m['ownerRole'], 'databaseOwner': self.m['ownerRole'],
                    'dataDirectory': cluster['dataDirectory'], 'systemIdentifier': cluster['systemIdentifier'],
                    'postmasterStartedAt': expected_start or cluster['postmasterStartedAt'],
                    'serverVersionNum': str(cluster['serverVersionNum']), 'port': str(cluster['port']),
                    'listen': '', 'unixSocketDirectories': str(self.socket), 'encoding': 'UTF8',
                    'fsync': 'on', 'fullPageWrites': 'on', 'synchronousCommit': 'on', 'recovery': False}
        require(row == expected, 'ACTUAL_CLUSTER_SESSION_IDENTITY_MISMATCH')
        self.evidence.append({'clusterSessionIdentity': row, 'generation': cluster['generation']})
        return row

    def install(self, database):
        self.sql(self.sources['migration'], database=database)
        self.sql('INSERT INTO auth.users(id) VALUES (' + literal(OWNER) + '),(' + literal(OTHER) + ');',
                 database=database)

    def case_concurrency(self):
        account = self.account()
        one, fp1 = self.request(account)
        two, fp2 = self.request(account)
        self.stage(one, fp1)
        self.stage(two, fp2)
        results = self.concurrent(account, [self.reserve_sql(one, fp1), self.reserve_sql(two, fp2)],
                                  refusals=(('55000', 'OPENING_ACCOUNT_UNPROVEN_OR_STALE'),
                                            ('55000', 'OPENING_RISK_LIMIT')))
        successes = [json.loads(r) for r in results if isinstance(r, str)]
        self.check(len(successes) == 1 and successes[0]['created'] is True,
                   'one-of-two-concurrent-reservations', results)
        self.check(self.value('SELECT json_build_array(count(*),sum(reserved_risk+exposure_risk)::text) '
                              'FROM midas.capital_opening_reservations WHERE account_id=' + literal(account['id']) + ';')
                   == [1, '60'], 'single-reservation-risk-60')
        self.check(self.sql('SELECT risk_revision FROM midas.capital_opening_accounts WHERE id='
                            + literal(account['id']) + ';') == '2', 'one-account-revision-increment')
        self.check(self.sql('SELECT count(*) FROM midas.capital_opening_consumptions;') == '0',
                   'reserve-does-not-consume')

        portfolio = self.portfolio()
        accounts = [self.account(portfolio_id=portfolio, owner_id=owner) for owner in (OWNER, OTHER)]
        requests = [self.request(account) for account in accounts]
        for request, fp in requests:
            self.stage(request, fp)
        results = self.concurrent(accounts[0], [self.reserve_sql(req, fp, owner=req['ownerId']) for req, fp in requests],
                                  refusals=(('55000', 'OPENING_RISK_LIMIT'),), portfolio=True)
        successes = [json.loads(result) for result in results if isinstance(result, str)]
        self.check(len(successes) == 1 and successes[0]['created'] is True, 'two-accounts-one-common-budget')
        self.check(self.sql('SELECT sum(r.reserved_risk+r.exposure_risk)::text '
                            'FROM midas.capital_opening_reservations r '
                            'JOIN midas.capital_opening_accounts a ON a.id=r.account_id '
                            'WHERE a.portfolio_id=' + literal(portfolio) + ';') == '60', 'shared-risk-60-of-100')

        portfolio = self.portfolio()
        accounts = [self.account(portfolio_id=portfolio) for _ in range(2)]
        requests = [self.request(account) for account in accounts]
        for request, fp in requests:
            self.stage(request, fp)
        statements = ['BEGIN ISOLATION LEVEL REPEATABLE READ; '
                      + self.reserve_sql(req, fp) + ' COMMIT;' for req, fp in requests]
        results = self.concurrent(accounts[0], statements,
                                  refusals=(('40001', 'could not serialize access due to concurrent update'),),
                                  portfolio=True)
        self.check(sum(isinstance(result, str) and json.loads(result)['created'] is True for result in results) == 1
                   and sum(isinstance(result, dict) and result['sqlstate'] == '40001' for result in results) == 1,
                   'one-repeatable-read-winner-one-serialization-failure')
        self.check(self.sql('SELECT sum(r.reserved_risk+r.exposure_risk)::text '
                            'FROM midas.capital_opening_reservations r '
                            'JOIN midas.capital_opening_accounts a ON a.id=r.account_id '
                            'WHERE a.portfolio_id=' + literal(portfolio) + ';') == '60',
                   'repeatable-read-shared-row-update-prevents-overcommit')

    def case_idempotency(self):
        account = self.account()
        req, fp = self.request(account)
        self.stage(req, fp)
        text = self.reserve_sql(req, fp)
        results = [json.loads(x) for x in self.concurrent(account, [text, text])]
        self.check(sum(r['created'] for r in results) == 1
                   and len({r['reservationId'] for r in results}) == 1, 'concurrent-idempotent-reserve', results)
        replay = self.value(text, role='service_role')
        self.check(not replay['created'] and replay['reservationId'] == results[0]['reservationId'],
                   'new-client-session-replay-same-reservation')
        before = self.snapshot(account)
        for changes in ({'netRisk': '59'}, {'idempotencyKey': 'different-key-123'},
                        {'decisionId': 'different-decision-123'}, {'intentId': 'different-intent-123'}):
            other, other_fp = self.request(account, **{**req, **changes})
            self.sql(self.reserve_sql(other, other_fp), role='service_role',
                     expected=('22023', 'OPENING_IDEMPOTENCY_CONFLICT'))
        self.check(before == self.snapshot(account), 'conflicts-preserve-state')
        columns = 'id,portfolio_id,owner_id,provider,environment,physical_account_id,currency,currency_digits,identity_evidence,policy_evidence,snapshot_evidence,policy_revision,snapshot_revision,risk_revision,fence,utc_day,observed_at,valid_until,current_net_credit,midnight_net_credit,adjusted_daily_loss,broker_exposure,all_authors_complete,costs_bounded,aliases_resolved,blocked'
        select = literal(str(uuid.uuid4())) + ',' + ','.join(columns.split(',')[1:])
        self.sql('INSERT INTO midas.capital_opening_accounts(' + columns + ') SELECT ' + select
                 + ' FROM midas.capital_opening_accounts WHERE id=' + literal(account['id']) + ';',
                 expected=('23505', 'duplicate key value violates unique constraint'))

    def case_consume(self):
        account = self.account()
        req, fp, row = self.reserve(account)
        text = self.consume_sql(account, fp, row)
        results = [json.loads(x) for x in self.concurrent(account, [text, text])]
        self.check(sum(r['winner'] for r in results) == 1, 'single-committed-consume-winner', results)
        # Independent readback proves SQL commit before discarding winner value.
        state = self.coverage(row, '60', '0')
        self.check(state['consumed'] == 1 and state['state'] == 'unknown', 'committed-unknown-retains-risk', state)
        results = None  # deliberately discard; this is NOT an actual lost RPC ACK
        self.check(self.value(text, role='service_role')['winner'] is False,
                   'new-client-session-never-recovers-emission-right')
        restart = self.restart_handshake(row)
        self.check(self.value(text, role='service_role')['winner'] is False,
                   'consume-replay-remains-loser')
        self.check(self.value(self.reserve_sql(req, fp), role='service_role')['created'] is False,
                   'reserve-replay-cannot-reset-consumption')
        self.coverage(row, '60', '0')
        return restart

    def restart_handshake(self, row):
        path = self.m.get('restartAckPath')
        if not path:
            self.evidence.append({'oracle': 'operator-clean-PG-restart', 'status': 'NON_TESTE',
                                  'reason': 'No admitted operator handshake; executor never restarts PG'})
            return False
        nonce = uuid.uuid4().hex
        print(json.dumps({'event': 'T05_RESTART_REQUEST', 'nonce': nonce, 'manifestSha256': self.manifest_hash,
                          'clusterGeneration': self.m['cluster']['generation'],
                          'systemIdentifier': self.m['cluster']['systemIdentifier'],
                          'oldPostmasterStartedAt': self.m['cluster']['postmasterStartedAt'],
                          'reservationId': row['reservationId']}), flush=True)
        end = min(self.deadline, time.monotonic() + 25)
        while not Path(path).exists():
            self.checkpoint()
            require(time.monotonic() < end, 'OPERATOR_RESTART_ACK_TIMEOUT')
            time.sleep(0.1)
        ack = private_json(path)
        require(ack['nonce'] == nonce and ack['manifestSha256'] == self.manifest_hash
                and ack['clusterGeneration'] == self.m['cluster']['generation']
                and ack['systemIdentifier'] == self.m['cluster']['systemIdentifier']
                and ack['oldPostmasterStartedAt'] == self.m['cluster']['postmasterStartedAt']
                and ack['newPostmasterStartedAt'] != ack['oldPostmasterStartedAt']
                and ack['operator'] == 'T05' and ack['reservationId'] == row['reservationId'],
                'EXACT_RESTART_ACK_BINDING_MISMATCH')
        self.identity(self.db, expected_start=ack['newPostmasterStartedAt'])
        self.identity(self.virgin, expected_start=ack['newPostmasterStartedAt'])
        self.check(True, 'operator-clean-restart-same-system-identity', ack)
        return True

    def case_stale(self):
        faults = (
            ("valid_until=clock_timestamp()-interval '1second',observed_at=clock_timestamp()-interval '1minute'", 'OPENING_ACCOUNT_UNPROVEN_OR_STALE'),
            ("observed_at=clock_timestamp()+interval '1minute',valid_until=clock_timestamp()+interval '2minutes'", 'OPENING_ACCOUNT_UNPROVEN_OR_STALE'),
            ("utc_day=utc_day-1", 'OPENING_ACCOUNT_UNPROVEN_OR_STALE'),
            ("policy_revision='policy-v2'", 'OPENING_DISPATCH_REVALIDATION'),
            ("fence=gen_random_uuid()", 'OPENING_DISPATCH_REVALIDATION'),
            ("snapshot_evidence='SYNTHETIC_NEW_SNAPSHOT'", 'OPENING_DISPATCH_REVALIDATION'),
        )
        for change, message in faults:
            account = self.account()
            _, fp, row = self.reserve(account)
            self.update_account(account, change)
            # Match current risk revision so snapshot/fence gates are exercised.
            row['riskRevision'] = self.sql('SELECT risk_revision FROM midas.capital_opening_accounts WHERE id='
                                           + literal(account['id']) + ';')
            before = self.snapshot(account)
            self.sql(self.consume_sql(account, fp, row), role='service_role', expected=('55000', message))
            self.check(before == self.snapshot(account), 'stale-consume-no-mutation:' + message)
        for fault in ('absent', 'expired', 'wrong-cost', 'wrong-hash', 'stale-risk', 'environment', 'currency', 'owner', 'account', 'costs', 'aliases', 'blocked'):
            account = self.account()
            req, fp = self.request(account)
            if fault in ('environment', 'currency', 'owner', 'account', 'stale-risk'):
                changes = {'environment': ('environment', 'live'), 'currency': ('currency', 'EUR'),
                           'owner': ('ownerId', OTHER), 'account': ('accountId', str(uuid.uuid4())),
                           'stale-risk': ('riskRevision', '2')}
                key, val = changes[fault]
                req, fp = self.request(account, **{**req, key: val})
            if fault != 'absent':
                if fault == 'account':
                    # Missing account cannot accept producer evidence FK.
                    pass
                else:
                    self.stage(req, ('0' * 64 if fault == 'wrong-hash' else fp), expired=fault == 'expired')
            if fault in ('costs', 'aliases', 'blocked'):
                column = {'costs': 'costs_bounded', 'aliases': 'aliases_resolved', 'blocked': 'blocked'}[fault]
                if fault == 'blocked':
                    self.sql('UPDATE midas.capital_opening_accounts SET risk_revision=risk_revision+1,blocked=true WHERE id='
                             + literal(account['id']) + ';')
                else:
                    # CHECK constraints reject any unproved account publication.
                    self.sql('UPDATE midas.capital_opening_accounts SET risk_revision=risk_revision+1,'
                             + column + '=false WHERE id=' + literal(account['id']) + ';',
                             expected=('23514', 'check constraint'))
                    continue
            if fault == 'wrong-cost':
                req, fp = self.request(account, **{**req, 'costEvidenceRef': 'OTHER_COST'})
            before = self.snapshot(account)
            expected = ('22023', 'OPENING_CANONICAL_REQUEST_REQUIRED') if fault == 'owner' else (
                ('55000', 'OPENING_ACCOUNT_IDENTITY') if fault == 'account' else (
                ('55000', 'OPENING_ACCOUNT_UNPROVEN_OR_STALE') if fault in ('stale-risk', 'blocked') else (
                ('55000', 'OPENING_SNAPSHOT_BINDING') if fault in ('environment', 'currency') else
                ('55000', 'OPENING_AUTHENTICATED_INTENT_REQUIRED'))))
            self.sql(self.reserve_sql(req, fp), role='service_role', expected=expected)
            self.check(before == self.snapshot(account), 'unsafe-reserve-no-mutation:' + fault)
        account = self.account()
        _, fp, row = self.reserve(account)
        self.sql(self.consume_sql(account, fp, {**row, 'riskRevision': '1'}), role='service_role',
                 expected=('55000', 'OPENING_ACCOUNT_UNPROVEN_OR_STALE'))
        self.sql(self.consume_sql(account, fp, {**row, 'reservationId': str(uuid.uuid4())}), role='service_role',
                 expected=('P0001', 'OPENING_RESERVATION_BINDING'))
        account = self.account()
        req, fp = self.request(account)
        self.stage(req, fp, expired=True)
        before = self.snapshot(account)
        self.sql(self.reserve_sql(req, fp), role='service_role',
                 expected=('55000', 'OPENING_AUTHENTICATED_INTENT_REQUIRED'))
        self.check(before == self.snapshot(account), 'expired-intent-refuses-before-reserve')

        account = self.account()
        request, fp, row = self.reserve(account)
        self.update_account(account, "snapshot_evidence='SYNTHETIC_SUPERSEDING_SNAPSHOT'")
        state = self.reservation_state(row)
        self.check(state['state'] == 'closed' and state['reserve'] == '0' and state['consumed'] == 0,
                   'snapshot-releases-only-unconsumed')
        replay = self.value(self.reserve_sql(request, fp), role='service_role')
        self.check(not replay['created'] and replay['state'] == 'closed'
                   and replay['reservationId'] == row['reservationId'], 'superseded-idempotent-tombstone')
        self.sql(self.consume_sql(account, fp, {**row, 'riskRevision': '3'}), role='service_role',
                 expected=('55000', 'OPENING_DISPATCH_REVALIDATION'))
        account, fp, row = self.consumed_fixture()
        self.update_account(account, "snapshot_evidence='SYNTHETIC_SUPERSEDING_SNAPSHOT'")
        state = self.reservation_state(row)
        self.check(state['state'] == 'unknown' and state['reserve'] == '60' and state['consumed'] == 1,
                   'superseding-snapshot-retains-unknown')
        self.check(not self.value(self.consume_sql(account, fp, row), role='service_role')['winner'],
                   'unknown-retry-never-wins')

    def case_limits(self):
        for risk in ('101', '81'):
            account = self.account(midnight_net_credit='8000')
            req, fp = self.request(account, risk)
            self.stage(req, fp)
            self.sql(self.reserve_sql(req, fp), role='service_role', expected=('55000', 'OPENING_RISK_LIMIT'))
            self.check(self.sql('SELECT count(*) FROM midas.capital_opening_reservations WHERE account_id='
                                + literal(account['id']) + ';') == '0', 'credit-cannot-inflate-limit:' + risk)
        account = self.account(midnight_net_credit='8000', adjusted_daily_loss='10', broker_exposure='20')
        self.reserve(account, '30')
        for risk, expected in (('21', True), ('20', False)):
            req, fp = self.request(account, risk, riskRevision='2')
            self.stage(req, fp)
            result = self.sql(self.reserve_sql(req, fp), role='service_role',
                              expected=('55000', 'OPENING_RISK_LIMIT') if expected else None)
            if not expected:
                self.check(json.loads(result)['created'], 'exact-daily-bound-80')
        self.check(self.sql('SELECT sum(reserved_risk+exposure_risk)::text FROM midas.capital_opening_reservations WHERE account_id='
                            + literal(account['id']) + ';') == '50', 'daily-loss10-external20-ledger50-equals80')

    def consumed_fixture(self):
        account = self.account()
        _, fp, row = self.reserve(account)
        self.check(self.value(self.consume_sql(account, fp, row), role='service_role')['winner'],
                   'synthetic-fixture-consumed')
        return account, fp, row

    def case_fills(self):
        account, _, row = self.consumed_fixture()
        self.fill(account, row, 'E1', 1, '0.4', '24')
        self.check(self.value(self.reconcile_sql(account, 'E1'), role='service_role')['outcome'] == 'applied', 'E1-applied')
        self.coverage(row, '36', '24')
        duplicates = [json.loads(x) for x in self.concurrent(account, [self.reconcile_sql(account, 'E1')] * 2)]
        self.check(all(not x['applied'] for x in duplicates), 'duplicate-fill-concurrent-no-transfer')
        self.check(not self.value(self.reconcile_sql(account, 'E1'), role='service_role')['applied'],
                   'duplicate-fill-new-client-no-transfer')
        self.fill(account, row, 'E2', 2, '0.7', '42')
        self.value(self.reconcile_sql(account, 'E2'), role='service_role')
        self.coverage(row, '18', '42')
        self.fill(account, row, 'E3', 3, '0.6', '36')
        self.check(self.value(self.reconcile_sql(account, 'E3'), role='service_role')['outcome'] == 'stale', 'E3-new-revision-regressive-cumulative-stale')
        self.coverage(row, '18', '42')
        self.fill(account, row, 'different-E1', 1, '0.4', '24', expected=('23505', 'capital_opening_fill_evidence_reservation_id_event_revision_key'))
        state = self.coverage(row, '18', '42')
        self.check(state['consumed'] == 1, 'stale-and-duplicate-never-remove-consumption')

    def case_close(self):
        for name, quantity, exposure, closed in (
                ('decreasing', '0.5', '20', False), ('overquantity', '1.1', '24', False),
                ('overexposure', '0.5', '70', False), ('bad-close', '0.4', '24', True),
                ('expired-close', '0.4', '0', True), ('valid-close', '0.4', '0', True)):
            account, fp, row = self.consumed_fixture()
            self.fill(account, row, 'partial', 1, '0.4', '24')
            self.value(self.reconcile_sql(account, 'partial'), role='service_role')
            if name == 'expired-close':
                self.update_account(account, "observed_at=clock_timestamp()-interval '2minutes',valid_until=clock_timestamp()-interval '1minute'")
            snap = 2 if name == 'expired-close' else 1
            self.fill(account, row, name, 2, quantity, exposure, closed, snapshot=snap)
            if name in ('bad-close', 'expired-close'):
                before = self.snapshot(account)
                self.sql(self.reconcile_sql(account, name), role='service_role',
                         expected=('P0001', 'OPENING_DEFINITIVE_CLOSE_UNPROVEN'))
                self.check(before == self.snapshot(account), 'unproved-close-retains-risk:' + name)
            else:
                outcome = self.value(self.reconcile_sql(account, name), role='service_role')
                if name == 'valid-close':
                    self.check(outcome['outcome'] == 'applied', 'definitive-close-applied')
                    state = self.coverage(row, '0', '0')
                    self.check(state['state'] == 'closed' and state['consumed'] == 1, 'close-keeps-fence')
                    self.check(not self.value(self.consume_sql(account, fp, row), role='service_role')['winner'],
                               'closed-never-reemits')
                else:
                    self.check(outcome['outcome'] == 'held', 'conflict-held:' + name)
                    self.coverage(row, '36', '70' if name == 'overexposure' else '24')
                    self.check(self.sql('SELECT blocked FROM midas.capital_opening_accounts WHERE id='
                                        + literal(account['id']) + ';') == 't', 'contradiction-blocks-account')

    def case_existing(self):
        for risk in ('31', '30'):
            account = self.account(broker_exposure='70')
            req, fp = self.request(account, risk)
            self.stage(req, fp)
            result = self.sql(self.reserve_sql(req, fp), role='service_role',
                              expected=('55000', 'OPENING_RISK_LIMIT') if risk == '31' else None)
            if risk == '30':
                self.check(json.loads(result)['created'], 'external70-new30-exact-bound')
        account = self.account(blocked=True)
        req, fp = self.request(account)
        self.stage(req, fp)
        self.sql(self.reserve_sql(req, fp), role='service_role', expected=('55000', 'OPENING_ACCOUNT_UNPROVEN_OR_STALE'))
        # No account/evidence is fabricated for unknown pre-existing positions.
        self.sql(self.reconcile_sql(account, 'unbound-event'), role='service_role',
                 expected=('P0001', 'OPENING_AUTHENTICATED_FILL_REQUIRED'))
        other_account, _, row = self.consumed_fixture()
        self.fill(account, row, 'wrong-account', 99, '0.1', '6')
        self.sql(self.reconcile_sql(account, 'wrong-account'), role='service_role',
                 expected=('P0001', 'OPENING_FILL_ACCOUNT_MISMATCH'))

    def case_acl_down(self):
        self.check(self.sql("SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "
                            "WHERE n.nspname='midas' AND c.relname IN ("
                            + ','.join(literal('capital_opening_' + t) for t in TABLES)
                            + ') AND relrowsecurity;') == '7', 'all-seven-tables-RLS')
        self.check(self.sql("SELECT count(*) FROM pg_policies WHERE schemaname='midas' AND tablename LIKE 'capital_opening_%';") == '0',
                   'zero-client-policies')
        for role in ('anon', 'authenticated', 'service_role'):
            for table in TABLES:
                name = 'midas.capital_opening_' + table
                self.check(self.sql('SELECT has_table_privilege(' + literal(role) + ',' + literal(name)
                                    + ",'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER');") == 'f',
                           'no-direct-table-privilege:' + role + ':' + table)
                for statement in ('SELECT * FROM ' + name + ';', 'DELETE FROM ' + name + ';',
                                  'TRUNCATE ' + name + ';'):
                    self.sql(statement, role=role, expected=('42501', 'permission denied'))
            for rpc in RPCS:
                self.check(self.sql('SELECT has_function_privilege(' + literal(role) + ',' + literal('midas.' + rpc)
                                    + ",'EXECUTE');") == ('t' if role == 'service_role' else 'f'),
                           'RPC-privilege:' + role + ':' + rpc)
        self.check(self.sql("SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace,"
                            "LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x "
                            "WHERE n.nspname='midas' AND (p.proname LIKE '%capital_opening%' OR p.proname LIKE 'capital_opening%') "
                            "AND x.grantee=0 AND x.privilege_type='EXECUTE';") == '0', 'PUBLIC-execute-revoked')
        for role in ('anon', 'authenticated'):
            for text in ("SELECT midas.reserve_capital_opening(NULL,NULL,NULL,NULL);",
                         "SELECT midas.consume_capital_opening(NULL,NULL,NULL,NULL,NULL,NULL);",
                         "SELECT midas.reconcile_capital_opening(NULL,NULL,NULL);"):
                self.sql(text, role=role, expected=('42501', 'permission denied'))
        for helper in ('capital_opening_immutable()', 'capital_opening_account_guard()',
                       'capital_opening_reservation_guard()', 'capital_opening_check(uuid,uuid,bigint)',
                       'capital_opening_portfolio_guard()', 'capital_opening_touch_portfolio()',
                       'capital_opening_release_superseded()', 'capital_opening_lock_portfolio(uuid)',
                       'capital_opening_available(midas.capital_opening_portfolios)'):
            for role in ('anon', 'authenticated', 'service_role'):
                self.check(self.sql('SELECT has_function_privilege(' + literal(role) + ','
                                    + literal('midas.' + helper) + ",'EXECUTE');") == 'f',
                           'helper-privilege-denied:' + role + ':' + helper)
        account, _, row = self.consumed_fixture()
        self.fill(account, row, 'immutable', 1, '0.4', '24')
        self.value(self.reconcile_sql(account, 'immutable'), role='service_role')
        for table in ('intent_evidence', 'consumptions', 'fill_evidence', 'fill_receipts'):
            for statement in ('UPDATE midas.capital_opening_' + table + ' SET '
                              + {'intent_evidence': 'evidence_ref=evidence_ref', 'consumptions': 'fingerprint=fingerprint',
                                 'fill_evidence': 'evidence_ref=evidence_ref', 'fill_receipts': 'outcome=outcome'}[table] + ';',
                              'DELETE FROM midas.capital_opening_' + table + ';',
                              'TRUNCATE midas.capital_opening_' + table
                              + (',midas.capital_opening_fill_receipts' if table == 'fill_evidence' else '') + ';'):
                self.sql(statement, expected=('55000', 'OPENING_RECEIPT_IMMUTABLE'))
        before = self.table_data_snapshot()
        before_schema = self.schema_snapshot(self.db)
        self.sql(self.sources['down'], expected=('55000', 'OPENING_ROLLBACK_DEPENDENT_DATA_REFUSED'))
        self.check(before == self.table_data_snapshot() and before_schema == self.schema_snapshot(self.db),
                   'nonempty-down-refuses-preserves-all-baseline-and-opening-data')
        # Virgin DB has no fixtures: exact additive migration/down only.
        baseline = self.schema_snapshot(self.virgin)
        self.sql(self.sources['migration'], database=self.virgin)
        self.sql(self.sources['down'], database=self.virgin)
        self.check(baseline == self.schema_snapshot(self.virgin), 'virgin-catalog-and-ACL-equality')
        self.evidence.append({'oracle': 'complete-external-schema-dump-and-ACL', 'status': 'NON_TESTE',
                              'reason': 'SQL catalog coverage is explicit, not a complete pg_dump; T05 independent full-schema proof required'})
        return False

    def execute(self):
        self.preflight()
        self.install(self.db)
        cases = (self.case_concurrency, self.case_idempotency, self.case_consume,
                 self.case_stale, self.case_limits, self.case_fills, self.case_close,
                 self.case_existing, self.case_acl_down)
        for spec, fn in zip(SCENARIOS, cases):
            start = len(self.evidence)
            try:
                complete = fn()
                status = 'PARTIEL' if complete is False else 'PASS'
                self.results.append({'id': spec['id'], 'status': status, 'evidence': self.evidence[start:]})
            except BaseException:
                self.results.append({'id': spec['id'], 'status': 'FAIL', 'evidence': self.evidence[start:]})
                raise
        return all(case['status'] == 'PASS' for case in self.results)


def main():
    parser = argparse.ArgumentParser(description='Source candidate: opening SQL only on T05 private OCI PG')
    parser.add_argument('--admission-manifest', required=True, type=Path)
    parser.add_argument('--admission-sha256', required=True)
    args = parser.parse_args()
    manifest = private_json(args.admission_manifest, args.admission_sha256)
    executor = OpeningSQLExecutor(manifest, args.admission_sha256)
    previous = {}
    failure = None
    complete = False
    try:
        for signum in (signal.SIGTERM, signal.SIGINT):
            previous[signum] = signal.getsignal(signum)
            signal.signal(signum, executor.interrupted)
        try:
            complete = executor.execute()
        except BaseException as error:
            failure = type(error).__name__ + ':' + str(error)
        finally:
            executor.cancelled.set()
            with executor.lock:
                remaining = list(executor.handles)
            for process in remaining:
                try:
                    executor.reap(process)
                except BaseException as error:
                    failure = (failure or '') + ';OWN_PSQL_CLEANUP_FAILED:' + str(error)
            require(all(p.poll() is not None for p in remaining), 'OWN_PSQL_REAP_UNKNOWN')
        # No child acquisition remains. Late interruptions escape publication.
        executor.finalizing = True
        if executor.pending is not None:
            failure = (failure or '') + ';SIGNAL:' + str(executor.pending)
        seen = {case['id'] for case in executor.results}
        for spec in SCENARIOS:
            if spec['id'] not in seen:
                executor.results.append({'id': spec['id'], 'status': 'NON_TESTE'})
        report = {'scope': 'SYNTHETIC_PRIVATE_OPENING_SQL_ONLY', 'manifestSha256': args.admission_sha256,
                  'status': 'FAIL' if failure else ('PASS' if complete else 'PARTIEL'),
                  'failure': failure, 'scenarios': executor.results,
                  'preflightAndAllOracles': executor.evidence, 'ownPsqlReaped': True,
                  'serverStopped': 'NOT_ASSERTED_T05_ONLY', 'providerRequests': 0, 'orders': 0,
                  'financialAuthority': False, 'commonJevBudgetQualified': False,
                  'PostgRESTCommitQualified': False, 'limits': LIMITS}
        output = json.dumps(report, default=str)
        require(len(output.encode()) <= 1048576, 'FINAL_REPORT_LIMIT')
        print(output, flush=True)
        return 1 if failure else (0 if complete else 2)
    finally:
        for signum, handler in previous.items():
            signal.signal(signum, handler)


if __name__ == '__main__':
    raise SystemExit(main())
