import base64
import json
from pathlib import Path
import re
import subprocess

audit = Path(__file__).resolve().parent
root = audit.parents[1]
installed = json.loads((audit / "token-install.json").read_text())
assert installed["vault_install"] == "PASS"
backup = installed["backup"]
assert re.fullmatch(r"/opt/purama/apps/midas/runtime/metaapi-rotation-[a-zA-Z0-9_-]+", backup)
helper = base64.b64encode((root / "deploy/ovh/metaapi-token-maintenance.py").read_bytes()).decode()
script = base64.b64encode((audit / "reload-runtime.py").read_bytes()).decode()
payload = ("import base64,types\nrotation=types.ModuleType('rotation')\n"
           f"exec(base64.b64decode('{helper}'),rotation.__dict__)\n"
           f"exec(base64.b64decode('{script}'))\n")
process = subprocess.Popen(["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
    "-o", "ConnectTimeout=10", "purama-ovh", "python3 -B - " + backup],
    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
process.stdin.write(payload)
process.stdin.close()
with (audit / "token-reload.jsonl").open("x") as output:
    for line in process.stdout:
        output.write(line)
        output.flush()
        print(line, end="", flush=True)
raise SystemExit(process.wait())
