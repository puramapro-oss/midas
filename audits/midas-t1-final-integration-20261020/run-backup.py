"""No secrets are transported by this wrapper; run the existing OVH backup."""
import json
from pathlib import Path
import subprocess

base = Path(__file__).resolve().parent
hashes = json.loads((base / "backup-script-hashes.json").read_text())
result = subprocess.run(
    ["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10",
     "purama-ovh", "python3 -B -"],
    input="SCRIPT_HASHES=" + repr(hashes) + "\n" + (base / "backup.py").read_text(), text=True,
)
raise SystemExit(result.returncode)
