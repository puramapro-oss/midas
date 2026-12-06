import base64
import json
from pathlib import Path
import subprocess
import sys

audit = Path(__file__).resolve().parent
root = audit.parents[1]
helper = base64.b64encode((root / "deploy/ovh/metaapi-token-maintenance.py").read_bytes()).decode()
probe = base64.b64encode((audit / "catalog-probe.py").read_bytes()).decode()
assert sys.argv[1:] in ([], ["--expanded"], ["--final"])
mode = sys.argv[1][2:] if sys.argv[1:] else "resume"
resume = base64.b64encode((audit / ("catalog-" + mode + ".py")).read_bytes()).decode()
evidence = base64.b64encode((audit / "catalog-trace.jsonl").read_bytes()).decode()
payload = ("import base64, types, json\nrotation=types.ModuleType('rotation')\n"
    f"exec(base64.b64decode('{helper}'),rotation.__dict__)\n"
    "catalog=types.ModuleType('catalog');catalog.rotation=rotation\n"
    f"exec(base64.b64decode('{probe}'),catalog.__dict__)\n"
    f"previous_rows=[json.loads(line) for line in base64.b64decode('{evidence}').decode().splitlines()]\n"
    f"exec(base64.b64decode('{resume}'))\n")
process = subprocess.Popen(["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10",
    "purama-ovh", "python3 -B -"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
process.stdin.write(payload)
process.stdin.close()
with (audit / ("catalog-" + mode + "-trace.jsonl")).open("x") as output:
    for line in process.stdout:
        output.write(line)
        output.flush()
        row = json.loads(line)
        if row["event"] not in ("request", "market_review") or row.get("market_sample_pass"):
            print(line, end="", flush=True)
raise SystemExit(process.wait())
