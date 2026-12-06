#!/usr/bin/env python3
"""Deploy the bounded MetaApi readiness follow-up without trading or migrations."""
import datetime as dt
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys

BASE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("metaapi_release", BASE / "release-metaapi-fix.py")
if SPEC is None or SPEC.loader is None:
    raise RuntimeError("BASE_LAUNCHER_UNAVAILABLE")
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)

SOURCE = "a0cb6abf18f863d7ef9c72e4649973aebff36099"
ACTIVE = "3f228434053521755e6e9ec2cf4d225e4cfe2ae8"
CANDIDATE_IMAGE = "sha256:c187ea3ddb3cfcbd5ff6393bf9d06b94cf207c339ab0a494d0d6f69049f0407f"
ACTIVE_IMAGE = "sha256:ec60eba628d3997838a3811964f4c995a3887c67bde34276b9d544c1298c1fcc"
BACKUP = "/opt/purama/apps/midas/backups/20261026T162628Z"
WINDOW_START = "2026-10-26T16:20:00+00:00"
WINDOW_END = "2026-10-26T17:20:00+00:00"
AUTHORIZATION = {
    "identity": "Matiss Dornier",
    "basis": "direct active-conversation instruction to fix all technical blockers after 3f22843",
    "source": SOURCE,
    "candidate_image": CANDIDATE_IMAGE,
    "active": ACTIVE,
    "active_image": ACTIVE_IMAGE,
    "window_start_utc": WINDOW_START,
    "window_end_utc": WINDOW_END,
    "services": MODULE.SERVICES,
    "live_trading_enabled": False,
    "niyama_live_execution": "DENIED",
    "orders_authorized": False,
}
PROPOSAL_SHA256 = hashlib.sha256(
    json.dumps(AUTHORIZATION, sort_keys=True, separators=(",", ":")).encode()
).hexdigest()


def write_receipt(name: str, content: str) -> None:
    (BASE / name).write_text(content)


def main() -> None:
    now = dt.datetime.now(dt.timezone.utc)
    start = dt.datetime.fromisoformat(WINDOW_START)
    end = dt.datetime.fromisoformat(WINDOW_END)
    if not start <= now < end - dt.timedelta(minutes=15):
        raise SystemExit("WINDOW_INVALID")

    MODULE.SOURCE = SOURCE
    MODULE.ACTIVE = ACTIVE
    MODULE.CANDIDATE_IMAGE = CANDIDATE_IMAGE
    MODULE.ACTIVE_IMAGE = ACTIVE_IMAGE
    MODULE.WINDOW_START = WINDOW_START
    MODULE.WINDOW_END = WINDOW_END
    MODULE.PROPOSAL_SHA256 = PROPOSAL_SHA256

    setup = subprocess.run(
        [*MODULE.SSH, "bash", "-se"],
        input=(
            "set -eu\n"
            f"root=/opt/purama/apps/midas/releases/{SOURCE}\n"
            f"context=/srv/purama-data/midas-candidate-builds/{SOURCE}/context\n"
            '[ -d "$context/source" ] && [ -d "$context/packages" ]\n'
            '[ ! -e "$root" ] && [ ! -L "$root" ]\n'
            'ln -s "$context" "$root"\n'
        ),
        text=True,
        capture_output=True,
        timeout=30,
    )
    if setup.returncode:
        sys.stderr.write(setup.stderr)
        raise SystemExit(setup.returncode)

    launcher = MODULE.transformed_launcher(BACKUP)
    launcher = launcher.replace(
        "deployment-metaapi-3f22843-20261026.json",
        "deployment-metaapi-readiness-a0cb6ab-20261026.json",
    ).replace("PASS_DEPLOYMENT_METAAPI_FIX", "PASS_DEPLOYMENT_METAAPI_READINESS").replace(
        "PASS_CHECK_ONLY_METAAPI_FIX", "PASS_CHECK_ONLY_METAAPI_READINESS"
    )
    compile(launcher, "<metaapi-readiness-release>", "exec")
    check = MODULE.remote_python(launcher, "--check-only")
    write_receipt("readiness-check-only.jsonl", check.stdout)
    if check.returncode:
        sys.stderr.write(check.stderr)
        raise SystemExit(check.returncode)
    deploy = MODULE.remote_python(launcher)
    write_receipt("readiness-deployment.jsonl", deploy.stdout)
    sys.stdout.write(deploy.stdout)
    if deploy.returncode:
        sys.stderr.write(deploy.stderr)
    raise SystemExit(deploy.returncode)


if __name__ == "__main__":
    main()
