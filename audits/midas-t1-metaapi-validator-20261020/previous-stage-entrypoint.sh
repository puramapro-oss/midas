if [[ ${1:-} == '--stage-metaapi' || ${1:-} == '--self-test-metaapi' ]]; then
  stage_code=$(base64 <<'PY_STAGE'
import base64, hmac, json, os, pathlib, stat, sys, tempfile

def validate_candidate(token, account_id):
    if not 10 <= len(token) <= 4096 or token != token.strip() or any(c in token for c in '\r\n\0'):
        raise ValueError('TOKEN_FORMAT')
    parts = token.split('.')
    if len(parts) != 3:
        raise ValueError('TOKEN_FORMAT')
    try:
        claims = json.loads(base64.urlsafe_b64decode(parts[1] + '=' * (-len(parts[1]) % 4)))
        rules = claims['accessRules']
        if not isinstance(rules, list) or not rules:
            raise ValueError()
        methods = set()
        roles = set()
        for rule in rules:
            resources = rule['resources']
            if not isinstance(resources, list) or not resources:
                raise ValueError()
            for resource in resources:
                # Signed token claims use strings, not issuance API objects.
                if not isinstance(resource, str):
                    raise ValueError()
                fields = resource.split(':')
                if len(fields) != 3 or fields[0] != 'account' or not fields[1] or fields[2] != account_id or '*' in fields[2]:
                    raise ValueError()
            if rule.get('application') == 'metaapi-api' and rule.get('service') == 'rest':
                methods.update(rule.get('methods', []))
                roles.update(rule.get('roles', []))
            elif rule.get('id') == 'metaapi-rest-api':
                methods.update(rule.get('methods', []))
                roles.update(rule.get('roles', []))
        required = {'metaapi-api:rest:public:trade:calculateMargin', 'metaapi-api:rest:public:trade:trade'}
        if not required <= methods or not {'reader', 'writer'} <= roles:
            raise ValueError()
    except Exception:
        raise ValueError('ACCOUNT_SCOPED_READER_WRITER_AND_MARGIN_TRADE_REQUIRED') from None
    # Claims are NOT signature verification or proof that trading is authorized.

def stage_candidate(target, token):
    if target.is_symlink():
        raise ValueError('UNSAFE_STAGING_FILE')
    try:
        fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    except FileExistsError:
        info = target.stat()
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != 0o600:
            raise ValueError('UNSAFE_STAGING_FILE') from None
        if not hmac.compare_digest(target.read_bytes(), token.encode()):
            raise ValueError('DIFFERENT_CANDIDATE_ALREADY_STAGED_NO_OVERWRITE') from None
        return
    with os.fdopen(fd, 'w') as out:
        out.write(token)
        out.flush()
        os.fsync(out.fileno())

try:
    if os.environ.get('MIDAS_STAGE_SELF_TEST') == '1':
        claims = {'accessRules': [{'id': 'metaapi-rest-api', 'resources': ['account:fixture-owner:fixture-account'],
                  'roles': ['reader', 'writer'], 'methods': ['metaapi-api:rest:public:trade:calculateMargin',
                  'metaapi-api:rest:public:trade:trade']}]}
        fixture = 'fixture.' + base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip('=') + '.fixture'
        validate_candidate(fixture, 'fixture-account')
        claims['accessRules'][0]['resources'] = ['account:*:fixture-account']
        scoped = 'fixture.' + base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip('=') + '.fixture'
        validate_candidate(scoped, 'fixture-account')
        claims['accessRules'][0]['resources'] = ['account:fixture-owner:*']
        broad = 'fixture.' + base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip('=') + '.fixture'
        try: validate_candidate(broad, 'fixture-account')
        except ValueError: pass
        else: raise AssertionError('ALL_ACCOUNTS_ACCEPTED')
        claims['accessRules'][0]['resources'] = ['account:fixture-owner:fixture-account']
        for invalid, account in [(fixture, 'foreign-account'), ('not-a-token', 'fixture-account')]:
            try: validate_candidate(invalid, account)
            except ValueError: pass
            else: raise AssertionError('INVALID_SCOPE_ACCEPTED')
        claims['accessRules'][0]['roles'] = ['reader']
        reader = 'fixture.' + base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip('=') + '.fixture'
        try: validate_candidate(reader, 'fixture-account')
        except ValueError: pass
        else: raise AssertionError('READER_ACCEPTED')
        with tempfile.TemporaryDirectory(prefix='midas-metaapi-stage-test-') as folder:
            target = pathlib.Path(folder) / 'candidate.secret'
            stage_candidate(target, fixture)
            stage_candidate(target, fixture)
            assert stat.S_IMODE(target.stat().st_mode) == 0o600
            try: stage_candidate(target, reader)
            except ValueError: pass
            else: raise AssertionError('CANDIDATE_OVERWRITTEN')
            assert target.read_text() == fixture
            link = pathlib.Path(folder) / 'link.secret'
            link.symlink_to(target)
            try: stage_candidate(link, fixture)
            except ValueError: pass
            else: raise AssertionError('SYMLINK_ACCEPTED')
        print('PASS fictive MetaApi staging: scope, methods, roles, mode0600, idempotence, no overwrite, no symlink; no network')
        raise SystemExit(0)
    raw = sys.stdin.buffer.read(4097)
    if len(raw) > 4096:
        raise ValueError('TOKEN_TOO_LONG')
    token = raw.decode('utf-8')
    runtime = pathlib.Path('/opt/purama/apps/midas/runtime')
    vault = runtime / '.env'
    info = vault.stat()
    if vault.is_symlink() or info.st_uid != 0 or stat.S_IMODE(info.st_mode) != 0o600:
        raise ValueError('VAULT_PERMISSIONS')
    env = dict(line.split('=', 1) for line in vault.read_text().splitlines() if '=' in line and not line.startswith('#'))
    if env.get('LIVE_TRADING_ENABLED') != 'false':
        raise ValueError('LIVE_BOUNDARY')
    validate_candidate(token, env['METAAPI_ACCOUNT_ID'])
    stage_candidate(runtime / 'metaapi-token.secret', token)
    print('PASS candidate staged privately on OVH; existing token/DSN/services unchanged; provider validation and installation still required')
except Exception as error:
    # No raw exception, credential, claim or provider response is printed.
    reason = str(error) if isinstance(error, ValueError) and str(error).isupper() else type(error).__name__
    print('FAIL secure staging: ' + reason + '; active vault unchanged', file=sys.stderr)
    raise SystemExit(1)
PY_STAGE
)
  if [[ ${1:-} == '--self-test-metaapi' ]]; then
    MIDAS_STAGE_SELF_TEST=1 python3 -c "import base64;exec(base64.b64decode('$stage_code'))"
    exit 0
  fi
  candidate=$(/usr/bin/osascript -l JavaScript <<'JXA_STAGE'
const app = Application.currentApplication();
app.includeStandardAdditions = true;
app.displayDialog('Collez le token MetaApi autorisé pour le seul compte Vantage existant. Dépôt privé uniquement : aucune activation du trading.', {
  defaultAnswer: '', hiddenAnswer: true, buttons: ['Annuler', 'Déposer'],
  defaultButton: 'Déposer', cancelButton: 'Annuler', withTitle: 'MIDAS — Token MetaApi'
}).textReturned;
JXA_STAGE
)
  trap 'unset candidate stage_code' EXIT
  if (( ${#candidate} < 10 || ${#candidate} > 4096 )); then
    printf 'FAIL format du token; rien envoyé\n' >&2
    exit 1
  fi
  printf '%s' "$candidate" | ssh -o BatchMode=yes -o ConnectTimeout=10 purama-ovh \
    "python3 -c \"import base64;exec(base64.b64decode('$stage_code'))\""
  exit 0
fi
