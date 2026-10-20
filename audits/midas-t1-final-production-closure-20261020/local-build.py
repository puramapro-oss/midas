"""Build this T1 candidate under the shared heavy gate without provider credentials."""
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
task = "MIDAS-T1-FINAL-PRODUCTION-CLOSURE-20261020:LOCAL-BUILD"
holder = {
    "owner": "MIDAS T1",
    "task": task,
    "pid": os.getpid(),
    "started_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "command": "next build --webpack",
    "worktree": str(worktree),
}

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

result = None
try:
    sandbox_home = Path("/private/tmp/midas-t1-final-build-home")
    sandbox_home.mkdir(parents=True, exist_ok=True)
    env = {
        name: os.environ[name]
        for name in ("HOME", "PATH", "TMPDIR", "LANG", "SHELL")
        if name in os.environ
    }
    env.update({
        "HOME": str(sandbox_home),
        "PURAMA_HEAVY_SLOTS": "1",
        "NEXT_TELEMETRY_DISABLED": "1",
        "NODE_ENV": "production",
        "LIVE_TRADING_ENABLED": "false",
        "MIDAS_D2_DECISION": "A",
        "NIYAMA_LIVE_EXECUTION": "DENIED",
        "NEXT_PUBLIC_SUPABASE_URL": "https://midas-build.invalid",
        "NEXT_PUBLIC_SUPABASE_ANON_KEY": "synthetic-build-only",
    })
    command = [
        str(Path.home() / ".purama-perf/bin/purama-heavy"),
        node,
        "node_modules/next/dist/bin/next",
        "build",
        "--webpack",
    ]
    with (base / "build-node24.log").open("w") as output:
        result = subprocess.run(
            command,
            cwd=worktree,
            env=env,
            stdout=output,
            stderr=subprocess.STDOUT,
            check=False,
        )
    receipt = {
        "status": "PASS_LOCAL_BUILD" if result.returncode == 0 else "FAIL_LOCAL_BUILD",
        "exit_code": result.returncode,
        "node": subprocess.check_output([node, "--version"], text=True).strip(),
        "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "semaphore_used": True,
        "performance_wrapper_home": str(sandbox_home),
        "provider_credentials_loaded": False,
        "deployed": False,
        "public_configuration": "synthetic .invalid hostname; artifact not deployable",
        "orders_sent": 0,
    }
    (base / "build-result.json").write_text(json.dumps(receipt, indent=2) + "\n")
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

sys.exit(result.returncode if result is not None else 1)
