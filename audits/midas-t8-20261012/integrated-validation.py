"""T8: sequential, explicit validation of the delivered immutable T1 checkout.

No install, inherited credentials, environment-file access or remote DB setup.
The product and Playwright configuration remain owned by T1.
"""
import datetime
import hashlib
import json
import os
import resource
from pathlib import Path
import signal
import subprocess
import sys
import time

SUBJECT = "27b9e5aeaebc501324dcebbbda0fe57ac3f3a6de"
ROOT = Path("/Users/matissdornier/purama/midas/.worktrees/midas-t1-integration-20261012")
QA = Path(__file__).resolve().parent
OUT = QA / "integrated-27b9e5a"
NODE = "/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node"
ENV = {"PATH": str(Path(NODE).parent) + ":/usr/bin:/bin", "NEXT_TELEMETRY_DISABLED": "1"}
OUT.mkdir(exist_ok=True)


def git(*args):
    return subprocess.check_output(["/usr/bin/git", *args], cwd=ROOT, env=ENV, stderr=subprocess.PIPE)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def snapshot():
    assert git("rev-parse", "HEAD").decode().strip() == SUBJECT, "Delivered HEAD changed"
    assert not git("status", "--porcelain"), "T1 worktree is no longer clean"
    base = ROOT / "audits/midas-t1-20261012"
    manifest = json.loads((base / "integrated-gates/2026-10-12T14-52-41-280Z-typecheck.json").read_text())
    niyama = json.loads((base / "closure/niyama-all-inputs.json").read_text())
    inputs = {**manifest["inputs"], **niyama["inputs"]}
    blobs = subprocess.check_output(["/usr/bin/git", "cat-file", "--batch"], cwd=ROOT, env=ENV,
        input="".join(SUBJECT + ":" + name + "\n" for name in inputs).encode(), stderr=subprocess.PIPE)
    cursor = 0
    for name, expected in inputs.items():
        assert not any(part.startswith(".env") for part in Path(name).parts)
        assert digest((ROOT / name).read_bytes()) == expected, name + " worktree drift"
        end = blobs.index(b"\n", cursor)
        size = int(blobs[cursor:end].split()[2])
        content = blobs[end + 1:end + 1 + size]
        cursor = end + size + 2
        assert digest(content) == expected, name + " commit drift"
    for dep in manifest["dependencies"].values():
        for name, expected in dep["files"]:
            assert digest((Path(dep["directory"]) / name).read_bytes()) == expected, name + " dependency drift"
    installed = digest((ROOT / "node_modules/.package-lock.json").read_bytes())
    assert installed == manifest["installedLockSha256"], "Installed lock changed"
    return {"sha": SUBJECT, "worktree": str(ROOT), "clean": True,
            "sourceDigest": manifest["sourceDigest"], "verifiedInputs": len(inputs),
            "dependencies": {k: v["sha256"] for k, v in manifest["dependencies"].items()},
            "installedLockSha256": installed, "freeBytes": os.statvfs(ROOT).f_bavail * os.statvfs(ROOT).f_frsize}


label = sys.argv[1]
commands = {
    "regressions": [NODE, "--test", "--test-concurrency=1", str(QA / "runtime-isolation.test.mjs"), str(QA / "reconciliation-regressions.test.mjs")],
    "build": [NODE, "tests/midasquota/local-runtime.mjs", "build"],
    "typecheck": [NODE, "node_modules/typescript/bin/tsc", "--project", "tsconfig.json", "--noEmit", "--incremental", "false"],
    "lint": [NODE, "node_modules/eslint/bin/eslint.js"],
    "niyama": [NODE, "scripts/check-niyama-decisions.mjs"],
    "e2e": [NODE, "node_modules/@playwright/test/cli.js", "test", "--reporter=list,json", "--output=" + str(OUT / "playwright-artifacts")],
    "paper-postgres": [NODE, str(Path(NODE).parent.parent / "lib/node_modules/npm/bin/npm-cli.js"), "run", "test:postgres", "--prefix", "tests/paper"],
    "quota-postgres": [NODE, "--experimental-test-module-mocks", "--test", "tests/midasquota/atomic-quota.test.mjs"],
    "daily-postgres": [NODE, "--experimental-test-module-mocks", "--import", "./test/register-test-loader.mjs", "--test", "src/app/api/cron/daily-report/route.schema.test.ts"],
    "network-recovery": [NODE, "--test", "--test-concurrency=1", str(QA / "network-recovery.mjs")],
    "browser-followup": [NODE, "--test", "--test-concurrency=1", str(QA / "browser-followup.mjs")],
    "browser-acceptance": [NODE, "--test", "--test-concurrency=1", str(QA / "browser-acceptance.mjs")],
}
commands["build-authorized"] = commands["build"]
before = snapshot()
env = dict(ENV)
if label == "regressions":
    env["MIDAS_QA_SOURCE_SHA"] = SUBJECT
if label in ["e2e", "browser-acceptance", "browser-followup", "network-recovery"]:
    env.update(PLAYWRIGHT_BROWSERS_PATH="/private/tmp/midas-t1-node24-20261012.NRxe8k/playwright-browsers",
               PLAYWRIGHT_JSON_OUTPUT_FILE=str(OUT / "e2e-results.json"))
if label == "paper-postgres":
    env.update(TEST_DATABASE_URL="postgresql://matissdornier@127.0.0.1:5643/midas_ci", MIDAS_TEST_DATABASE_IS_DISPOSABLE="true")
if label == "quota-postgres":
    socket = sys.argv[2]
    assert socket.startswith("/private/tmp/midasquota-t8-")
    env.update(MIDAS_TEST_PG_SOCKET=socket, PGUSER="matissdornier")
if label == "daily-postgres":
    env["PG_TEST_DSN"] = "postgresql://matissdornier@127.0.0.1:55439/midas_daily_t8"
started = datetime.datetime.now(datetime.timezone.utc).isoformat()
clock = time.monotonic()
command = commands[label]
with (OUT / (label + ".log")).open("x") as log:
    usage_before = resource.getrusage(resource.RUSAGE_CHILDREN)
    child = subprocess.Popen(command, cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
    timed_out = False
    try:
        code = child.wait(timeout=600)
    except subprocess.TimeoutExpired:
        timed_out = True
        os.killpg(child.pid, signal.SIGTERM)
        code = child.wait(timeout=30)
duration = time.monotonic() - clock
usage_after = resource.getrusage(resource.RUSAGE_CHILDREN)
record = {"label": label, "before": before, "startedAt": started,
          "finishedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
          "command": command, "environment": env, "exitCode": code, "timeout": timed_out,
          "elapsedSeconds": duration,
          "resources": {"userSeconds": usage_after.ru_utime - usage_before.ru_utime,
                        "systemSeconds": usage_after.ru_stime - usage_before.ru_stime,
                        "maxRssBytesDarwin": usage_after.ru_maxrss,
                        "scope": "getrusage waited children; not a simultaneous process-tree RSS sum"},
          "logSha256": digest((OUT / (label + ".log")).read_bytes()),
          "after": snapshot()}
(OUT / (label + ".json")).write_text(json.dumps(record, indent=2) + "\n")
print(json.dumps({k: record[k] for k in ["label", "exitCode", "timeout", "elapsedSeconds"]}), flush=True)
sys.exit(code)
