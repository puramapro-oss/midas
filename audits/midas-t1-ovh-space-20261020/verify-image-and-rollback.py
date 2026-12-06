"""Offline image smoke and Compose validation; no service deployment or network in test container."""
import datetime
import json
import os
from pathlib import Path
import shutil
import subprocess
import urllib.parse
import urllib.request

root = Path("/opt/purama/apps/midas")
sha = "f630067fcbf7a4e51aa8a111da992094e26216e5"
baseline = "813580358398ad2aea348d655d3ad9e9401e8010"
try:
    before = subprocess.check_output(
        ["docker", "ps", "-a", "--no-trunc", "--format", "{{.ID}} {{.Names}} {{.Image}} {{.State}}"], text=True)
    receipt = json.loads((root / "runtime" / ("build-protection-" + sha[:7] + ".json")).read_text())
    assert receipt["status"] == "PASS_BUILD_ONLY" and receipt["candidate"] == sha
    images = {}
    compose = []
    for tag in (sha, baseline):
        release = root / "releases" / tag
        image = json.loads(subprocess.check_output(["docker", "image", "inspect", "purama-midas:" + tag], text=True))[0]
        expected = receipt["image"] if tag == sha else receipt["rollback_image"]
        assert image["Id"] == expected
        env = dict(line.split("=", 1) for line in image["Config"]["Env"] if "=" in line)
        assert env["LIVE_TRADING_ENABLED"] == "false" and image["Config"]["User"] == "nextjs"
        images[tag] = {"id": image["Id"], "user": image["Config"]["User"], "live_false": True}
        variables = dict(os.environ, MIDAS_DEPLOY_ROOT=str(release), MIDAS_IMAGE_TAG=tag,
                         LIVE_TRADING_ENABLED="false")
        command = ["docker", "compose", "--project-name", "purama-midas",
                   "--env-file", str(root / "runtime/.env"),
                   "-f", str(release / "source/deploy/ovh/compose.yaml")]
        assert subprocess.run(command + ["config", "--quiet"], env=variables, capture_output=True).returncode == 0
        services = subprocess.check_output(command + ["config", "--services"], env=variables, text=True).split()
        assert all(service in services for service in ("app", "watchdog", "live-worker", "analysis-worker"))
        assert subprocess.run(["bash", "-n", str(release / "source/deploy/ovh/rollback-production.sh")],
                              capture_output=True).returncode == 0
        compose.append({"tag": tag, "config_valid": True, "four_target_services_present": True,
                        "rollback_script_syntax": "PASS"})
    smoke = r"""
const fs=require('fs'),cp=require('child_process'),assert=require('assert');
assert.equal(process.env.LIVE_TRADING_ENABLED,'false');
assert.notEqual(process.getuid(),0);
for(const file of ['/app/source/server.js','/app/watchdog.mjs','/app/watchdog-alerts.mjs',
 '/app/live-worker.mjs','/app/analysis-worker.mjs','/app/analysis-cycle-evidence.mjs']){
 assert(fs.statSync(file).isFile());
 const r=cp.spawnSync(process.execPath,['--check',file],{stdio:'pipe'});
 assert.equal(r.status,0,'IMAGE_SCRIPT_SYNTAX_FAILED');
}
assert(fs.statSync('/app/source/.next/BUILD_ID').isFile());
console.log(JSON.stringify({status:'PASS_IMAGE_OFFLINE',scripts:6,nonRoot:true,live:false,network:'none'}));
"""
    result = subprocess.run(
        ["docker", "run", "--rm", "--name", "midas-t1-protection-image-smoke-f630067",
         "--network", "none", "--read-only", "--cap-drop", "ALL",
         "--security-opt", "no-new-privileges", "--memory", "256m", "--cpus", "0.5",
         "--tmpfs", "/tmp:rw,nosuid,noexec,size=64m", "--entrypoint", "node",
         "purama-midas:" + sha, "-e", smoke], capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, "OFFLINE_IMAGE_SMOKE_FAILED"
    smoke_result = json.loads(result.stdout)
    assert before == subprocess.check_output(
        ["docker", "ps", "-a", "--no-trunc", "--format", "{{.ID}} {{.Names}} {{.Image}} {{.State}}"], text=True)
    with urllib.request.urlopen("https://midas.purama.dev/login", timeout=20) as response:
        https = {"http_status": response.status, "tls_verification_enabled": True,
                 "expected_host": urllib.parse.urlparse(response.url).hostname == "midas.purama.dev"}
    latest = sorted(path for path in (root / "backups").iterdir()
                    if path.is_dir() and len(path.name) == 16 and path.name.endswith("Z"))[-1]
    backup_check = subprocess.run(["sha256sum", "-c", str(latest / "SHA256SUMS")], capture_output=True)
    print(json.dumps({
        "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "images": images, "compose": compose, "offline_image_smoke": smoke_result,
        "existing_containers_unchanged": True, "https": https,
        "latest_backup": {"path": str(latest), "encrypted_files": len(list(latest.glob("*.cms"))),
                          "checksums_valid": backup_check.returncode == 0},
        "demo_config_present": (root / "runtime/metaapi-demo.env").is_file(),
        "df_h": subprocess.check_output(["df", "-h", str(root)], text=True),
        "du_h": subprocess.check_output(["du", "-x", "-h", "--max-depth=1", str(root)], text=True),
        "free_bytes": shutil.disk_usage(root).free, "deployed": False, "rollback_executed": False,
        "financial_requests": 0,
    }, indent=2))
except Exception as error:
    print(json.dumps({"status": "BLOCKED_VERIFICATION", "error_class": type(error).__name__,
                      "details_withheld": True, "deployed": False}))
    raise SystemExit(1) from None
