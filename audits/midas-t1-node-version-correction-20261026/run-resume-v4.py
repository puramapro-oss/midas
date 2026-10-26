"""Verify the owner ACK from the canonical claim and run the V4 resume harness."""
import ast
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

base = Path(__file__).resolve().parent
repo_root = Path(__file__).resolve().parents[5]
claim = repo_root / ".coord/MIDAS-T01-NODE-VERSION-RELEASE-20261026.claim"
proposal = base / "MIDAS-NODE-VERSION-DEPLOYMENT-PROPOSAL.txt"
expected_proposal = "4effb4f7af52bcf47a733624b2c487193b2215087beca1c365c1fca3f5a6e14c"
approval = ("MIDAS_NODE_VERSION_RELEASE_ACK=APPROVED; identity=Matiss Dornier; "
            f"proposal_sha256={expected_proposal}; "
            "window_utc=2026-10-26T15:00:00Z/2026-10-26T16:00:00Z")
if hashlib.sha256(proposal.read_bytes()).hexdigest() != expected_proposal:
    raise SystemExit("PROPOSAL_CHANGED")
claim_lines = claim.read_text(encoding="utf-8").splitlines()
if claim_lines.count("ack=" + approval) != 1:
    raise SystemExit("OWNER_ACK_NOT_UNIQUE_OR_CHANGED")
required_claim = {
    "status=ACTIVE_EXCLUSIVE_BOUNDED",
    "candidate_image=sha256:4f5fbfbb89d4a319d4336aaf8ac6c3686b2879c44a50af5e5121497f0f3e305a",
    "rollback_image=sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16",
    "migrations=verify_exact_four_no_replay",
    "public_domain=midas.purama.dev",
    "financial_orders=forbidden",
}
if not required_claim.issubset(set(claim_lines)):
    raise SystemExit("PRODUCTION_CLAIM_CHANGED")

args = sys.argv[1:]
check_only = False
if args and args[0] == "--check-only":
    check_only = True
    args = args[1:]
if len(args) != 1 or not re.fullmatch(r"/opt/purama/apps/midas/backups/\d{8}T\d{6}Z", args[0]):
    raise SystemExit("usage: run-resume-v4.py [--check-only] /opt/purama/apps/midas/backups/YYYYMMDDTHHMMSSZ")

ack = {
    "status": "AUTHORIZED_COORDINATED_WINDOW",
    "identity": "Matiss Dornier",
    "proposal_sha256": expected_proposal,
    "window_start_utc": "2026-10-26T15:00:00+00:00",
    "window_end_utc": "2026-10-26T16:00:00+00:00",
    "candidate": "6b59ae690b2718cce4149f4b14f93479b0a2b86e",
    "candidate_image": "sha256:4f5fbfbb89d4a319d4336aaf8ac6c3686b2879c44a50af5e5121497f0f3e305a",
    "rollback": "5cad23907f92c1321b2aedb5781a5c4fb79f830f",
    "rollback_image": "sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16",
    "services": ["app", "watchdog", "live-worker", "analysis-worker"],
    "public_origin": "https://midas.purama.dev",
    "migrations": [
        "20261020170000_stripe_webhook_ledger.sql",
        "20261020190000_live_execution_identity_guards.sql",
        "20261025093000_client_legal_write_boundary.sql",
        "20261025120000_live_execution_state_machine.sql",
    ],
    "migration_hashes": [
        "a069c872885098168f24ea78fd6e582819062393126451eee41f78e2b602d09f",
        "539361fb69bd22ac81a8d91a59c3fe61661fda5beaf5ccd014c85e17277fadf1",
        "050bc6438640ab9fb97e203b1fc468802f1bb2b01613516b54354639bcde1829",
        "287f804a5f9b05cabafa0f6f9005fa276aca234f14a00aebda288c018d892789",
    ],
    "backup": args[0],
}
source = (base / "deploy-resume-v4.py").read_text(encoding="utf-8")
ast.parse(source)
payload = "ACK=" + repr(ack) + "\n" + source
command = ["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
           "-o", "ConnectTimeout=10", "purama-ovh", "python3 -B -"]
if check_only:
    command[-1] += " --check-only"
result = subprocess.run(command, input=payload, text=True, capture_output=True, timeout=600)
try:
    rows = [json.loads(line) for line in result.stdout.splitlines() if line.strip()]
except Exception:
    raise SystemExit("INVALID_REDACTED_RECEIPT") from None
stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
name = ("check-only-v4-" if check_only else "deployment-resume-v4-") + stamp + ".jsonl"
with (base / name).open("x", encoding="utf-8") as stream:
    for row in rows:
        line = json.dumps(row, sort_keys=True)
        stream.write(line + "\n")
        print(line, flush=True)
if result.returncode and not rows:
    print(json.dumps({"status": "FAIL", "reason": "NO_REMOTE_RECEIPT", "stderr_withheld": True}))
raise SystemExit(result.returncode)
