"""Validate the exact coordinator receipt and stream redacted deployment evidence."""
import ast
import hashlib
import json
from pathlib import Path
import subprocess
import sys

base = Path(__file__).resolve().parent
root = Path("/Users/matissdornier/purama")
expected_ack = "d4255d3e701c02551a1f1a5e0a73ad8ce7c0d57b71e77ee81a457e14502aed5a"
paths = [
    base / "authorization.json",
    root / ".coord/handoffs/MIDAS-T1-20261012/ACK-FINAL16-MIDAS-20261020.json",
    root / ".coord/handoffs/FINAL16-20261012/T01/MIDAS-DEPLOYMENT-WINDOW-20261020/ACK.json",
]
for path in paths:
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected_ack:
        raise SystemExit("ACK_INTEGRITY_FAILED")
ack = json.loads(paths[0].read_text())
migration = subprocess.check_output([
    "git", "show", ack["candidate"] + ":supabase/migrations/" + ack["compatible_migration"]
], cwd=base.parents[1])
source = (base / "deploy.py").read_text()
ast.parse(source)
check_only = sys.argv[1:] == ["--check-only"]
if sys.argv[1:] not in ([], ["--check-only"]):
    raise SystemExit("INVALID_ARGUMENTS")
payload = "ACK=" + repr(ack) + "\nMIGRATION_SHA256=" + repr(hashlib.sha256(migration).hexdigest()) + "\n" + source
command = ["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10",
           "purama-ovh", "python3 -B -" + (" --check-only" if check_only else "")]
result = subprocess.run(command, input=payload, text=True, capture_output=True, timeout=600)
try:
    rows = [json.loads(line) for line in result.stdout.splitlines() if line.strip()]
except Exception:
    raise SystemExit("INVALID_REDACTED_RECEIPT") from None
name = "check-only.jsonl" if check_only else "deployment.jsonl"
with (base / name).open("x") as stream:
    for row in rows:
        stream.write(json.dumps(row) + "\n")
        print(json.dumps(row), flush=True)
raise SystemExit(result.returncode)
