"""Read-only deployment/rollback configuration checks; no compose up or migration."""
import datetime
import json
import os
from pathlib import Path
import shutil
import subprocess
import urllib.request

root = Path("/opt/purama/apps/midas")
baseline = "813580358398ad2aea348d655d3ad9e9401e8010"
candidate = "f630067fcbf7a4e51aa8a111da992094e26216e5"
targets = ["app", "watchdog", "live-worker", "analysis-worker"]
try:
    configs = []
    for sha in (baseline, candidate):
        release = root / "releases" / sha
        variables = dict(os.environ, MIDAS_DEPLOY_ROOT=str(release), MIDAS_IMAGE_TAG=sha,
                         LIVE_TRADING_ENABLED="false")
        compose = ["docker", "compose", "--project-name", "purama-midas",
                   "--env-file", str(root / "runtime/.env"),
                   "-f", str(release / "source/deploy/ovh/compose.yaml")]
        result = subprocess.run(compose + ["config", "--format", "json"], env=variables,
                                text=True, capture_output=True)
        assert result.returncode == 0, "COMPOSE_CONFIGURATION_INVALID"
        config = json.loads(result.stdout)
        assert config["name"] == "purama-midas"
        for name in targets:
            service = config["services"][name]
            assert service["image"] == "purama-midas:" + sha
            values = service["environment"]
            assert values["LIVE_TRADING_ENABLED"] == "false"
            assert values["MIDAS_D2_DECISION"] == "A"
            assert values["NIYAMA_LIVE_EXECUTION"] == "DENIED"
        assert subprocess.run(["bash", "-n", str(release / "source/deploy/ovh/rollback-production.sh")],
                              capture_output=True).returncode == 0
        image = subprocess.check_output(["docker", "image", "inspect", "purama-midas:" + sha,
                                         "--format", "{{.Id}}"], text=True).strip()
        configs.append({"sha": sha, "image": image, "four_target_services": targets,
                        "compose": "PASS", "effective_guards": "PASS", "rollback_shell_syntax": "PASS"})
    names = ["purama-midas", "purama-midas-watchdog", "purama-midas-live-worker", "purama-midas-analysis-worker"]
    containers = json.loads(subprocess.check_output(["docker", "inspect", *names], text=True))
    services = []
    for row in containers:
        assert row["Config"]["Image"] == "purama-midas:" + baseline
        assert row["State"].get("Health", {}).get("Status") == "healthy"
        services.append({"name": row["Name"], "healthy": True, "restart_count": row["RestartCount"],
                         "started_at": row["State"]["StartedAt"], "image": row["Config"]["Image"]})
    public = []
    for path in ("/login", "/api/status"):
        with urllib.request.urlopen("https://midas.purama.dev" + path, timeout=20) as response:
            assert response.status == 200
            public.append({"path": path, "http_status": response.status, "tls_verified": True})
    print(json.dumps({
        "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "status": "PASS_PREPARATION_ONLY", "configurations": configs,
        "services": services, "public": public, "free_bytes": shutil.disk_usage(root).free,
        "rollback_executed": False, "services_recreated": 0, "migrations_applied": 0,
        "orders_sent": 0, "writes": 0,
    }, indent=2))
except Exception as error:
    print(json.dumps({"status": "BLOCKED", "error_class": type(error).__name__,
                      "private_details_withheld": True, "services_recreated": 0}))
    raise SystemExit(1) from None
