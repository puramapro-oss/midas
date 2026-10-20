"""Send only public test sources to OVH; never send or retrieve credentials."""
from pathlib import Path
import subprocess

here = Path(__file__).resolve().parent
root = here.parent.parent
payload = "SQL_SOURCE = " + repr((root / "supabase/migrations/20261020140000_live_approval_existing_consent.sql").read_text())
payload += "\nFIXTURE_SOURCE = " + repr((here / "approval-fixtures.sql").read_text()) + "\n"
payload += (here / "approval-concurrency.py").read_text()
result = subprocess.run(["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
                         "-o", "ConnectTimeout=10", "purama-ovh", "python3 -B -"],
                        input=payload, capture_output=True, text=True, timeout=60)
(here / "approval-concurrency.log").write_text(result.stdout)
if result.returncode:
    # Traceback can contain SQL but no credentials; retain no unreviewed stderr.
    print("ISOLATED_CONCURRENCY_FAILED_NO_SECRET_OUTPUT")
else:
    print(result.stdout.strip())
raise SystemExit(result.returncode)
