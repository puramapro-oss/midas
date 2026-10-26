#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
ulimit -c 0 2>/dev/null || true

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
if [[ ${1:-} == '--self-test' ]]; then
  exec python3 -B "$script_dir/metaapi-demo-stage.test.py"
fi
if [[ ${1:-} != '--stage' ]]; then
  printf 'Usage: --stage (dépôt privé MT5 démo) ou --self-test.\n' >&2
  exit 1
fi

stage_code=$(python3 - "$script_dir" <<'PY_CODE'
import base64
from pathlib import Path
import sys
root = Path(sys.argv[1])
maintenance = base64.b64encode((root / "metaapi-token-maintenance.py").read_bytes()).decode()
stage = base64.b64encode((root / "metaapi-demo-stage.py").read_bytes()).decode()
code = ("import base64, types\n"
        "maintenance = types.ModuleType('maintenance')\n"
        f"exec(base64.b64decode('{maintenance}'), maintenance.__dict__)\n"
        f"exec(base64.b64decode('{stage}'))\n")
print(base64.b64encode(code.encode()).decode())
PY_CODE
)
candidate=$(/usr/bin/osascript -l JavaScript <<'JXA_STAGE'
const app = Application.currentApplication();
app.includeStandardAdditions = true;
app.displayDialog('Collez le jeton MetaApi limité au compte Vantage MT5 démo existant. Il ne sera ni affiché ni écrit dans les journaux.', {
  defaultAnswer: '', hiddenAnswer: true, buttons: ['Annuler', 'Vérifier et déposer'],
  defaultButton: 'Vérifier et déposer', cancelButton: 'Annuler', withTitle: 'MIDAS — Accès MT5 démo séparé'
}).textReturned;
JXA_STAGE
)
trap 'unset candidate stage_code' EXIT
if (( ${#candidate} < 10 || ${#candidate} > 4096 )); then
  printf 'FAIL TOKEN_FORMAT; rien envoyé.\n' >&2
  exit 1
fi
printf '%s' "$candidate" | ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 purama-ovh \
  "python3 -B -c \"import base64;exec(base64.b64decode('$stage_code'))\""
