"""Build only this T09 worktree, with no provider credentials and the shared heavy gate."""
import datetime
import fcntl
import json
import os
from pathlib import Path
import subprocess
import sys

base = Path(__file__).resolve().parent
worktree = base.parents[1]
node = "/private/tmp/midas-t1-node24-20261012.NRxe8k/node-v24.21.0-darwin-arm64/bin/node"
gate = Path("/Users/matissdornier/purama/.coord/handoffs/FINAL16-20261012/SEMAPHORE_HEAVY.json")
task = "MIDAS-T09-CLIENTS-SECURITY-20261025:LOCAL-E2E"
holder = {"owner": "MIDAS T09", "task": task, "pid": os.getpid(),
          "started_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
          "command": "isolated local HTTP/Chromium", "worktree": str(worktree)}
with gate.open("r+") as stream:
    fcntl.flock(stream, fcntl.LOCK_EX)
    state = json.load(stream)
    if state["holders"]:
        print(json.dumps({"status": "BLOCKED_HEAVY_GATE_OCCUPIED", "build_started": False}))
        sys.exit(2)
    state["holders"].append(holder)
    stream.seek(0)
    json.dump(state, stream, indent=2)
    stream.write("\n")
    stream.truncate()
    stream.flush()
    os.fsync(stream.fileno())

try:
    # Preserve only process necessities. No master/prod vault is loaded.
    env = {name: os.environ[name] for name in ("HOME", "PATH", "TMPDIR", "LANG", "SHELL") if name in os.environ}
    env.update({"PURAMA_HEAVY_SLOTS": "1", "NEXT_TELEMETRY_DISABLED": "1", "NODE_ENV": "production",
                "LIVE_TRADING_ENABLED": "false", "MIDAS_D2_DECISION": "A", "NIYAMA_LIVE_EXECUTION": "DENIED",
                "NEXT_PUBLIC_SUPABASE_URL": "https://midas-build.invalid",
                "NEXT_PUBLIC_SUPABASE_ANON_KEY": "synthetic-build-only"})
    command = [str(Path.home() / ".purama-perf/bin/purama-heavy"), node,
               "audits/midas-t09-clients-security-20261025/local-browser.mjs"]
    with (base / "local-browser.log").open("w") as out:
        result = subprocess.run(command, cwd=worktree, env=env, stdout=out, stderr=subprocess.STDOUT)
    receipt = {"status": "PASS_LOCAL_E2E" if result.returncode == 0 else "FAIL_LOCAL_E2E",
               "exit_code": result.returncode, "node": subprocess.check_output([node, "--version"], text=True).strip(),
               "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
               "semaphore_used": True, "scope": "T09 isolated local build; no deployment", "provider_credentials_loaded": False, "deployed": False,
               "public_configuration": "synthetic .invalid hostname; artifact not deployable",
               "orders_sent": 0}
    (base / "local-browser-run.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(json.dumps(receipt))
finally:
    with gate.open("r+") as stream:
        fcntl.flock(stream, fcntl.LOCK_EX)
        state = json.load(stream)
        state["holders"] = [row for row in state["holders"] if row != holder]
        stream.seek(0)
        json.dump(state, stream, indent=2)
        stream.write("\n")
        stream.truncate()
        stream.flush()
        os.fsync(stream.fileno())
sys.exit(result.returncode)
