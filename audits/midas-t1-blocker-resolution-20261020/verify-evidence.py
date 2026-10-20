"""Verify this evidence bundle and committed source bytes, without credentials."""
import hashlib
import json
from pathlib import Path
import subprocess

base = Path(__file__).resolve().parent
worktree = base.parents[1]
manifest = json.loads((base / "SHA256SUMS.json").read_text())
sources = json.loads((base / "PRODUCT_SHA256SUMS.json").read_text())
qualification = json.loads((base / "qualification.json").read_text())
for name, expected in manifest["files"].items():
    path = base / name
    assert path.is_file() and not path.is_symlink(), name
    assert path.resolve().is_relative_to(base), name
    assert hashlib.sha256(path.read_bytes()).hexdigest() == expected, name
for name, expected in sources["files"].items():
    path = worktree / name
    assert path.is_file() and not path.is_symlink(), name
    assert path.resolve().is_relative_to(worktree), name
    assert hashlib.sha256(path.read_bytes()).hexdigest() == expected, name
    blob = subprocess.check_output(
        ["git", "show", sources["candidate"] + ":" + name], cwd=worktree
    )
    assert hashlib.sha256(blob).hexdigest() == expected, name
assert qualification["product_candidate"] == sources["candidate"]
assert qualification["financial_orders_sent"] == 0
assert qualification["demo_orders_sent"] == 0
assert qualification["guards"]["LIVE_TRADING_ENABLED"] is False
assert qualification["guards"]["global_halt"] is True
assert qualification["deployed_new_candidate"] is False
assert qualification["overall"] == "BLOCKED"
assert sum(item["pass"] for item in qualification["candidate_test_suites"]) == qualification["candidate_tests_pass"]
print(json.dumps({
    "status": "PASS",
    "candidate": sources["candidate"],
    "proof_files_verified": len(manifest["files"]),
    "candidate_source_files_verified": len(sources["files"]),
    "candidate_git_blobs_match": True,
    "financial_orders_sent_by_verifier": 0,
}))
