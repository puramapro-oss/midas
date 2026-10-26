#!/usr/bin/env python3
"""Reuse the qualified read-only preflight without overwriting its receipt."""
import ast
import json
from pathlib import Path
import subprocess

base = Path(__file__).resolve().parent
original = base.parents[1] / "midas-t1-autonomous-engine-ovh-20261026/production-readonly-preflight.py"
tree = ast.parse(original.read_text())
remote = next(ast.literal_eval(node.value) for node in ast.walk(tree)
              if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "remote" for t in node.targets))
ssh = ["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10", "purama-ovh"]
result = subprocess.run(ssh + ["python3 -B -"], input=remote, text=True, capture_output=True, timeout=60)
if result.returncode:
    raise SystemExit("READ_ONLY_PREFLIGHT_FAILED; private stderr withheld")
receipt = json.loads(result.stdout)
with (base / "production-readonly.json").open("x") as f:
    json.dump(receipt, f, indent=2); f.write("\n")
print(json.dumps(receipt))
