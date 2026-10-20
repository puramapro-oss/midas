"""Verify proof files and candidate source bytes without loading any credential."""
import hashlib
import json
from pathlib import Path
import subprocess

base = Path(__file__).resolve().parent
worktree = base.parents[1]
manifest = json.loads((base / "SHA256SUMS.json").read_text())
sources = json.loads((base / "SOURCE_SHA256SUMS.json").read_text())
for name, expected in manifest["files"].items():
    path = base / name
    assert path.is_file() and not path.is_symlink(), name
    assert hashlib.sha256(path.read_bytes()).hexdigest() == expected, name
for name, expected in sources["files"].items():
    path = worktree / name
    assert path.is_file() and not path.is_symlink(), name
    assert hashlib.sha256(path.read_bytes()).hexdigest() == expected, name
    committed = subprocess.check_output(
        ["git", "show", sources["candidate"] + ":" + name], cwd=worktree)
    assert hashlib.sha256(committed).hexdigest() == expected, name
qualification = json.loads((base / "qualification.json").read_text())
assert qualification["t1_tests_pass"] == 362
assert qualification["t06_proposal_pass"] == 2
assert qualification["financial_orders_sent"] == 0
assert qualification["guards"]["LIVE_TRADING_ENABLED"] is False
print(json.dumps({
    "status": "PASS",
    "proof_files_verified": len(manifest["files"]),
    "candidate_source_files_verified": len(sources["files"]),
    "candidate_git_blobs_match": True,
    "candidate": sources["candidate"],
    "orders_sent_by_verifier": 0,
}))
