"""Send reviewed code only through SSH stdin. Never copy a token to the Mac."""
import base64
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
audit = Path(__file__).resolve().parent
helper = base64.b64encode((root / "deploy/ovh/metaapi-token-maintenance.py").read_bytes()).decode()
probe = base64.b64encode((audit / "catalog-probe.py").read_bytes()).decode()
payload = ("import base64, types\nrotation=types.ModuleType('rotation')\n"
           f"exec(base64.b64decode('{helper}'),rotation.__dict__)\n"
           f"exec(base64.b64decode('{probe}'))\n")
process = subprocess.Popen(["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
    "-o", "ConnectTimeout=10", "purama-ovh", "python3 -B -"],
    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
process.stdin.write(payload)
process.stdin.close()
with (audit / "catalog-trace.jsonl").open("x") as output:
    for line in process.stdout:
        output.write(line)
        output.flush()
        # Full public projections retained on disk; progress output kept small.
        if '"event": "request"' not in line and '"event": "specification"' not in line:
            print(line, end="", flush=True)
        elif '"event": "request"' in line and '"operation": "specification"' in line:
            import json
            row = json.loads(line)
            if row["estimated_credits"] % 1000 == 50:
                print(line, end="", flush=True)
raise SystemExit(process.wait())
