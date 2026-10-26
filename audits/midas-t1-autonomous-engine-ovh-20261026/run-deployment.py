"""Validate the append-only owner ACK and run the exact remote launcher."""
import ast
import datetime as dt
import hashlib
import json
from pathlib import Path
import subprocess

BASE = Path(__file__).resolve().parent
REPO = Path(__file__).resolve().parents[5]
PROPOSAL = BASE / "MIDAS-AUTONOMOUS-ENGINE-DEPLOYMENT-PROPOSAL.txt"
CLAIM = REPO / ".coord/MIDAS-T01-AUTONOMOUS-ENGINE-RELEASE-20261026.claim"
PROPOSAL_SHA = "34727302661de9f5ba3857f58613603d68c00b98920db616510cfd483c1ebd81"
APPROVAL = ("MIDAS_AUTONOMOUS_ENGINE_RELEASE_ACK=APPROVED; identity=Matiss Dornier; "
            "proposal_sha256=" + PROPOSAL_SHA + "; "
            "window_utc=2026-10-26T18:30:00Z/2026-10-26T19:15:00Z")

if hashlib.sha256(PROPOSAL.read_bytes()).hexdigest() != PROPOSAL_SHA:
    raise SystemExit("PROPOSAL_CHANGED")
lines = CLAIM.read_text(encoding="utf-8").splitlines()
if lines.count("ack=" + APPROVAL) != 1 or lines.count("status=ACTIVE_EXCLUSIVE_BOUNDED") != 1:
    raise SystemExit("OWNER_ACK_NOT_UNIQUE_OR_CLAIM_INACTIVE")
required = {
    "candidate_image=sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3",
    "rollback_image=sha256:c187ea3ddb3cfcbd5ff6393bf9d06b94cf207c339ab0a494d0d6f69049f0407f",
    "services=app,watchdog,live-worker,analysis-worker",
    "migrations=verify_exact_four_no_replay",
    "financial_orders=forbidden",
}
if not required.issubset(set(lines)):
    raise SystemExit("PRODUCTION_CLAIM_CHANGED")

ack = {
    "status": "AUTHORIZED_COORDINATED_WINDOW",
    "identity": "Matiss Dornier",
    "proposal_sha256": PROPOSAL_SHA,
    "window_start_utc": "2026-10-26T18:30:00+00:00",
    "window_end_utc": "2026-10-26T19:15:00+00:00",
    "candidate": "6356c2b9478bc730523c72c98f6a9f53a164e825",
    "candidate_image": "sha256:b9c754fb5c5fbe1ca6217967f33a5285f69512d48c9704be60a208a216165ab3",
    "rollback": "a0cb6abf18f863d7ef9c72e4649973aebff36099",
    "rollback_image": "sha256:c187ea3ddb3cfcbd5ff6393bf9d06b94cf207c339ab0a494d0d6f69049f0407f",
    "services": ["app", "watchdog", "live-worker", "analysis-worker"],
    "migrations": "verify_exact_four_no_replay",
}
source = (BASE / "deploy-autonomous-engine.py").read_text(encoding="utf-8")
ast.parse(source)
payload = "ACK=" + repr(ack) + "\n" + source
command = ["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10", "purama-ovh", "python3 -B -"]
result = subprocess.run(command, input=payload, text=True, capture_output=True, timeout=900)
rows = [json.loads(line) for line in result.stdout.splitlines() if line.strip()]
stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
receipt = BASE / ("deployment-" + stamp + ".jsonl")
with receipt.open("x", encoding="utf-8") as stream:
    for row in rows:
        serialized = json.dumps(row, sort_keys=True)
        stream.write(serialized + "\n")
        print(serialized, flush=True)
if result.returncode and not rows:
    print(json.dumps({"status": "FAIL", "reason": "NO_REMOTE_RECEIPT", "stderr_withheld": True}))
raise SystemExit(result.returncode)
