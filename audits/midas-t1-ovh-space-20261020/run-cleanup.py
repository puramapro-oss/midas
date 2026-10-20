"""Send only the fixed, non-secret MIDAS cleanup allowlist over verified SSH."""
import json
from pathlib import Path
import subprocess
import sys

base = Path(__file__).resolve().parent
assert sys.argv[1:] in ([], ["--apply"])
expected = json.loads((base / "cleanup-allowlist.json").read_text())
command = "python3 -B -" + (" --apply" if sys.argv[1:] else "")
result = subprocess.run(
    ["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
     "-o", "ConnectTimeout=10", "purama-ovh", command],
    input="EXPECTED = " + repr(expected) + "\n" + (base / "cleanup.py").read_text(),
    text=True,
)
raise SystemExit(result.returncode)
