"""Execute the already staged, exact MIDAS candidate build through SSH."""
import json
from pathlib import Path
import subprocess

base = Path(__file__).resolve().parent
manifest = json.loads((base / "release-manifest.json").read_text())
result = subprocess.run(
    ["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
     "-o", "ConnectTimeout=10", "purama-ovh", "python3 -B -"],
    input="MANIFEST=" + repr(manifest) + "\n" + (base / "build-image.py").read_text(),
    text=True,
)
raise SystemExit(result.returncode)
