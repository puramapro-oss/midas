#!/usr/bin/env bash
set +x
set -euo pipefail
umask 077
ulimit -c 0 2>/dev/null || true

here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo=$(cd -- "$here/../.." && pwd)
case ${1:-} in
  --self-test)
    exec python3 -B "$here/demo-cycle.test.py"
    ;;
  --read-only|--execute-demo-cycle) ;;
  *) printf 'Usage: --self-test | --read-only | --execute-demo-cycle\n' >&2; exit 1 ;;
esac

if [[ $1 == --execute-demo-cycle && ${MIDAS_DEMO_EXECUTION_ACK:-} != QUALIFICATION_ONLY ]]; then
  printf 'BLOCKED DEMO_EXECUTION_NOT_AUTHORIZED\n' >&2
  exit 2
fi

payload=$(python3 - "$repo" "$here" <<'PY'
import base64
from pathlib import Path
import sys
repo, here = map(Path, sys.argv[1:])
files = {
    "maintenance": repo / "deploy/ovh/metaapi-token-maintenance.py",
    "cycle": here / "demo-cycle.py",
}
encoded = {name: base64.b64encode(path.read_bytes()).decode() for name, path in files.items()}
program = ("import base64,sys,types\n"
           "maintenance=types.ModuleType('maintenance')\n"
           f"exec(base64.b64decode('{encoded['maintenance']}'),maintenance.__dict__)\n"
           f"exec(base64.b64decode('{encoded['cycle']}'))\n")
print(base64.b64encode(program.encode()).decode())
PY
)
trap 'unset payload' EXIT
if [[ $1 == --execute-demo-cycle ]]; then
  ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 purama-ovh \
    "MIDAS_DEMO_EXECUTION_ACK=QUALIFICATION_ONLY python3 -B -c \"import base64;exec(base64.b64decode('$payload'))\" --execute-demo-cycle"
else
  ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 purama-ovh \
    "python3 -B -c \"import base64;exec(base64.b64decode('$payload'))\" --read-only"
fi
