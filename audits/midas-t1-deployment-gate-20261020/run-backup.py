"""No secrets are transported by this wrapper; run the existing OVH backup."""
import argparse
import json
from pathlib import Path
import subprocess

base = Path(__file__).resolve().parent
parser = argparse.ArgumentParser(description="MIDAS backup harness")
parser.add_argument("--preflight", action="store_true", help="verify without creating a backup")
args = parser.parse_args()
mode = "preflight" if args.preflight else "backup"
hashes = json.loads((base / "backup-script-hashes.json").read_text())
result = subprocess.run(
    ["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10",
     "purama-ovh", "python3 -B -"],
    input="SCRIPT_HASHES=" + repr(hashes) + "\nHARNESS_MODE=" + repr(mode) + "\n" +
          (base / "backup.py").read_text(), text=True,
)
raise SystemExit(result.returncode)
