#!/usr/bin/env python3
"""Private candidate deposit and fixed-field diagnostic; never calls a provider."""
import contextlib
import datetime as dt
import fcntl
import hmac
import importlib.util
import json
import os
from pathlib import Path
import re
import resource
import stat
import sys
import time

if "rotation" not in globals():
    spec = importlib.util.spec_from_file_location("rotation", Path(__file__).with_name("metaapi-token-maintenance.py"))
    rotation = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(rotation)


def stage_candidate(target, token):
    data = token.encode()
    try:
        fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    except FileExistsError:
        rotation.require(hmac.compare_digest(rotation.private_read(target, 4096), data),
                         "DIFFERENT_CANDIDATE_ALREADY_STAGED_NO_OVERWRITE")
        return "ALREADY_STAGED_IDENTICAL"
    with os.fdopen(fd, "wb") as out:
        out.write(data)
        out.flush()
        os.fsync(out.fileno())
    rotation.require(hmac.compare_digest(rotation.private_read(target, 4096), data), "CANDIDATE_WRITE_VERIFICATION")
    return "STAGED"


def stage_input(runtime, raw):
    original = rotation.private_read(runtime / ".env")
    env = rotation.parse_vault(original)
    rotation.require(isinstance(raw, bytes) and len(raw) <= 4096, "TOKEN_TOO_LONG")
    try:
        token = raw.decode("ascii")
    except UnicodeError:
        raise ValueError("TOKEN_FORMAT") from None
    report = rotation.candidate_diagnostic(token, env["METAAPI_ACCOUNT_ID"], time.time())
    report.update({"checked_at": dt.datetime.now(dt.timezone.utc).isoformat(),
                   "candidate_written": False, "active_vault_unchanged": True, "provider_calls": 0})
    if report["status"] == "PASS_CLAIMS":
        rotation.require(rotation.private_read(runtime / ".env") == original, "VAULT_CHANGED_CONCURRENTLY")
        stage_candidate(runtime / "metaapi-token.secret", token)
        report["candidate_written"] = True
    # Even a rejection leaves a fixed-field diagnostic, never the rejected token.
    rotation.atomic_private(runtime / "metaapi-token.validation.json",
                            (json.dumps(report, allow_nan=False) + "\n").encode())
    return report


@contextlib.contextmanager
def private_stage_lock(runtime):
    fd = os.open(runtime / ".metaapi-rotation.lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        info = os.fstat(fd)
        rotation.require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == os.getuid()
                         and stat.S_IMODE(info.st_mode) == 0o600, "UNSAFE_LOCK")
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    finally:
        os.close(fd)


def main():
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    os.umask(0o077)
    rotation.require(os.getuid() == 0, "ROOT_REQUIRED")
    runtime = rotation.ROOT / "runtime"
    rotation.require(not runtime.is_symlink() and runtime.stat().st_uid == 0
                     and runtime.stat().st_mode & 0o022 == 0, "RUNTIME_DIRECTORY")
    with private_stage_lock(runtime):
        report = stage_input(runtime, sys.stdin.buffer.read(4097))
    print(json.dumps(report, allow_nan=False))
    return 0 if report["status"] == "PASS_CLAIMS" else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        code = str(error) if isinstance(error, ValueError) and re.fullmatch(r"[A-Z0-9_]+", str(error)) else "STAGING_IO_OR_CONFIGURATION_ERROR"
        print(json.dumps({"status": "BLOCKED", "reason": code, "details_withheld": True}), file=sys.stderr)
        sys.exit(1)
