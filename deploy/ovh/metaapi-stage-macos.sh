#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
ulimit -c 0 2>/dev/null || true

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
if [[ ${1:-} == '--self-test-metaapi' ]]; then
  exec python3 -B "$script_dir/metaapi-stage.test.py"
fi
if [[ ${1:-} != '--stage-metaapi' ]]; then
  printf 'Usage: --stage-metaapi (dépôt privé) ou --self-test-metaapi (valeurs fictives).\n' >&2
  exit 1
fi

# Code only in argv. The credential travels only through an anonymous stdin pipe.
stage_code=$(python3 - "$script_dir" <<'PY_CODE'
import base64
from pathlib import Path
import sys
root = Path(sys.argv[1])
maintenance = base64.b64encode((root / "metaapi-token-maintenance.py").read_bytes()).decode()
stage = base64.b64encode((root / "metaapi-stage.py").read_bytes()).decode()
code = ("import base64, types\n"
        "rotation = types.ModuleType('rotation')\n"
        f"exec(base64.b64decode('{maintenance}'), rotation.__dict__)\n"
        f"exec(base64.b64decode('{stage}'))\n")
print(base64.b64encode(code.encode()).decode())
PY_CODE
)
candidate=$(/usr/bin/osascript -l JavaScript <<'JXA_STAGE'
const app = Application.currentApplication();
app.includeStandardAdditions = true;
app.displayDialog('Collez le même nouveau token MetaApi. Seuls les résultats des contrôles seront affichés. Le coffre actif et le trading restent inchangés.', {
  defaultAnswer: '', hiddenAnswer: true, buttons: ['Annuler', 'Vérifier et déposer'],
  defaultButton: 'Vérifier et déposer', cancelButton: 'Annuler', withTitle: 'MIDAS — Diagnostic privé MetaApi'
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
