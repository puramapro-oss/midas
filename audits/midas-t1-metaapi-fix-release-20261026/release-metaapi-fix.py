#!/usr/bin/env python3
"""Bounded MIDAS MetaApi deployment; never enables trading or submits orders."""
import datetime as dt
import hashlib
import json
from pathlib import Path
import subprocess
import sys

BASE = Path(__file__).resolve().parent
V4 = BASE.parent / "midas-t1-node-version-correction-20261026/deploy-resume-v4.py"
HOST = "purama-ovh"
SOURCE = "3f228434053521755e6e9ec2cf4d225e4cfe2ae8"
ACTIVE = "6b59ae690b2718cce4149f4b14f93479b0a2b86e"
CANDIDATE_IMAGE = "sha256:ec60eba628d3997838a3811964f4c995a3887c67bde34276b9d544c1298c1fcc"
ACTIVE_IMAGE = "sha256:4f5fbfbb89d4a319d4336aaf8ac6c3686b2879c44a50af5e5121497f0f3e305a"
HISTORICAL_IMAGE = "sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16"
WINDOW_START = "2026-10-26T16:20:00+00:00"
WINDOW_END = "2026-10-26T17:20:00+00:00"
SERVICES = ["app", "watchdog", "live-worker", "analysis-worker"]
MIGRATIONS = {
    "20261020170000_stripe_webhook_ledger.sql": "a069c872885098168f24ea78fd6e582819062393126451eee41f78e2b602d09f",
    "20261020190000_live_execution_identity_guards.sql": "539361fb69bd22ac81a8d91a59c3fe61661fda5beaf5ccd014c85e17277fadf1",
    "20261025093000_client_legal_write_boundary.sql": "050bc6438640ab9fb97e203b1fc468802f1bb2b01613516b54354639bcde1829",
    "20261025120000_live_execution_state_machine.sql": "287f804a5f9b05cabafa0f6f9005fa276aca234f14a00aebda288c018d892789",
}
AUTHORIZATION = {
    "identity": "Matiss Dornier",
    "basis": "direct active-conversation instruction to deploy commit 3f22843",
    "source": SOURCE,
    "candidate_image": CANDIDATE_IMAGE,
    "active_image": ACTIVE_IMAGE,
    "window_start_utc": WINDOW_START,
    "window_end_utc": WINDOW_END,
    "services": SERVICES,
    "live_trading_enabled": False,
    "niyama_live_execution": "DENIED",
    "orders_authorized": False,
}
PROPOSAL_SHA256 = hashlib.sha256(
    json.dumps(AUTHORIZATION, sort_keys=True, separators=(",", ":")).encode()
).hexdigest()
SSH = ["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10", HOST]


def remote_python(source, *args):
    return subprocess.run([*SSH, "python3", "-B", "-", *args], input=source, text=True,
                          capture_output=True, timeout=900)


BACKUP = r'''
import datetime as dt, hashlib, json, os, pathlib, re, shutil, subprocess, sys
root = pathlib.Path("/opt/purama/apps/midas")
ops = root / "ops/releases/2c792e5556b541478ba574d1f37f06661ac899e3"
active = "6b59ae690b2718cce4149f4b14f93479b0a2b86e"
images = {
 active: "sha256:4f5fbfbb89d4a319d4336aaf8ac6c3686b2879c44a50af5e5121497f0f3e305a",
 "3f228434053521755e6e9ec2cf4d225e4cfe2ae8": "sha256:ec60eba628d3997838a3811964f4c995a3887c67bde34276b9d544c1298c1fcc",
 "5cad23907f92c1321b2aedb5781a5c4fb79f830f": "sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16",
}
names = ["purama-midas", "purama-midas-watchdog", "purama-midas-live-worker", "purama-midas-analysis-worker"]
db = ["docker", "exec", "-i", "purama-midas-supabase-db-production", "psql", "-X", "-U", "supabase_admin", "-d", "postgres", "-At", "-v", "ON_ERROR_STOP=1"]
sql = """SELECT jsonb_build_object('halt',(SELECT trading_halted FROM public.system_settings WHERE id=1),'authorizations',(SELECT jsonb_agg(to_jsonb(t) ORDER BY user_id,provider) FROM midas.live_trading_authorizations t),'risks',(SELECT jsonb_agg(to_jsonb(t) ORDER BY user_id,provider) FROM midas.user_risk_settings t),'intents',(SELECT count(*) FROM midas.live_execution_intents),'positions',(SELECT count(*) FROM midas.live_positions));"""
try:
 os.umask(0o077)
 assert shutil.disk_usage(root).free >= 8 * 1024**3, "DISK_PRESSURE"
 expected_scripts = {"backup-production.sh":"72a3aede12ccacbbf2393f0b73f1f85bc474de8c3d80e28a775f4b2255c5a251","encrypt-production-backup.sh":"b5a907c01a13770bb6d66b176b5cdd05a42b1e069db9577dcf2166aba9911289"}
 for name, digest in expected_scripts.items(): assert hashlib.sha256((ops/name).read_bytes()).hexdigest() == digest, "BACKUP_SCRIPT_DRIFT"
 rows = json.loads(subprocess.check_output(["docker","inspect",*names], text=True))
 for row in rows:
  env = dict(x.split("=",1) for x in row["Config"]["Env"] if "=" in x)
  assert row["Image"] == images[active] and row["State"]["Health"]["Status"] == "healthy", "BASELINE_DRIFT"
  assert env.get("LIVE_TRADING_ENABLED") == "false" and env.get("NIYAMA_LIVE_EXECUTION") == "DENIED", "GUARD_DRIFT"
 for tag, digest in images.items():
  assert subprocess.check_output(["docker","image","inspect","purama-midas:"+tag,"--format","{{.Id}}"], text=True).strip() == digest, "IMAGE_DRIFT"
 before_containers = subprocess.check_output(["docker","ps","-a","--no-trunc","--format","{{.ID}} {{.Names}} {{.Image}} {{.State}}"], text=True)
 before_financial = subprocess.check_output(db, input=sql, text=True)
 parsed = json.loads(before_financial)
 assert parsed["halt"] is True and parsed["intents"] == 0 and parsed["positions"] == 0, "FINANCIAL_BASELINE"
 result = subprocess.run(["bash",str(ops/"backup-production.sh")], text=True, capture_output=True)
 assert result.returncode == 0, "BACKUP_FAILED"
 receipts = [x for x in result.stdout.splitlines() if x.startswith("BACKUP_OK ")]
 assert len(receipts) == 1, "BACKUP_RECEIPT_MISSING"
 target = pathlib.Path(receipts[0].split(" ",1)[1])
 assert target.parent == root/"backups" and re.fullmatch(r"\d{8}T\d{6}Z",target.name), "BACKUP_PATH"
 assert target.stat().st_mode & 0o777 == 0o700, "BACKUP_MODE"
 for manifest in ("SHA256SUMS","ENCRYPTED_SHA256SUMS"):
  assert subprocess.run(["sha256sum","-c",str(target/manifest)],capture_output=True).returncode == 0, "BACKUP_INTEGRITY"
 assert len(list(target.glob("*.cms"))) == 5, "BACKUP_ENCRYPTED_COUNT"
 assert subprocess.check_output(db,input=sql,text=True) == before_financial, "FINANCIAL_DRIFT"
 assert subprocess.check_output(["docker","ps","-a","--no-trunc","--format","{{.ID}} {{.Names}} {{.Image}} {{.State}}"],text=True) == before_containers, "CONTAINER_DRIFT"
 assert shutil.disk_usage(root).free >= 8 * 1024**3, "DISK_PRESSURE"
 print(json.dumps({"status":"PASS_BACKUP","path":str(target),"encrypted_files":5,"checksums":True,"financial_state_unchanged":True,"containers_unchanged":True,"orders_sent":0,"free_bytes":shutil.disk_usage(root).free}))
except Exception as error:
 reason = str(error) if isinstance(error,AssertionError) and re.fullmatch(r"[A-Z_]+",str(error)) else type(error).__name__
 print(json.dumps({"status":"FAIL","reason":reason,"private_details_withheld":True}))
 raise SystemExit(1)
'''


def transformed_launcher(backup):
    source = V4.read_text()
    marker = '\nif __name__ == "__main__":\n    main(ACK)\n'
    if source.count(marker) != 1:
        raise RuntimeError("V4_ENTRYPOINT_DRIFT")
    ack = {
        "status": "AUTHORIZED_COORDINATED_WINDOW",
        "window_start_utc": WINDOW_START,
        "window_end_utc": WINDOW_END,
        "proposal_sha256": PROPOSAL_SHA256,
        "candidate": SOURCE,
        "candidate_image": CANDIDATE_IMAGE,
        "rollback": ACTIVE,
        "rollback_image": ACTIVE_IMAGE,
        "services": SERVICES,
        "public_origin": "https://midas.purama.dev",
        "migrations": list(MIGRATIONS),
        "migration_hashes": list(MIGRATIONS.values()),
        "backup": backup,
    }
    override = f'''\nCURRENT = {ACTIVE!r}\nCANDIDATE = {SOURCE!r}\nROLLBACK = {ACTIVE!r}\nCURRENT_IMAGE = {ACTIVE_IMAGE!r}\nCANDIDATE_IMAGE = {CANDIDATE_IMAGE!r}\nPROPOSAL_SHA256 = {PROPOSAL_SHA256!r}\nACK = {ack!r}\n'''
    source = source.replace("deployment-resume-6b59ae6-20261026.json", "deployment-metaapi-3f22843-20261026.json")
    source = source.replace("PASS_DEPLOYMENT_RESUME_V4", "PASS_DEPLOYMENT_METAAPI_FIX")
    source = source.replace("PASS_CHECK_ONLY_V4", "PASS_CHECK_ONLY_METAAPI_FIX")
    return source.replace(marker, override + marker)


def write_receipt(name, content):
    path = BASE / name
    path.write_text(content)
    return path


def main():
    now = dt.datetime.now(dt.timezone.utc)
    start = dt.datetime.fromisoformat(WINDOW_START)
    end = dt.datetime.fromisoformat(WINDOW_END)
    if not start <= now < end - dt.timedelta(minutes=15):
        raise SystemExit("WINDOW_INVALID")
    backup_result = remote_python(BACKUP)
    write_receipt("backup.jsonl", backup_result.stdout)
    if backup_result.returncode:
        sys.stderr.write(backup_result.stderr)
        raise SystemExit(backup_result.returncode)
    row = json.loads(backup_result.stdout.splitlines()[-1])
    if row.get("status") != "PASS_BACKUP":
        raise SystemExit("BACKUP_NOT_PASS")
    backup = row["path"]
    setup = subprocess.run([*SSH, "bash", "-se"], input=f'''set -eu\nroot=/opt/purama/apps/midas/releases/{SOURCE}\ncontext=/srv/purama-data/midas-candidate-builds/{SOURCE}/context\n[ -d "$context/source" ] && [ -d "$context/packages" ]\n[ ! -e "$root" ] && [ ! -L "$root" ]\nln -s "$context" "$root"\n''', text=True, capture_output=True, timeout=30)
    if setup.returncode:
        sys.stderr.write(setup.stderr)
        raise SystemExit(setup.returncode)
    launcher = transformed_launcher(backup)
    compile(launcher, "<metaapi-release>", "exec")
    check = remote_python(launcher, "--check-only")
    write_receipt("check-only.jsonl", check.stdout)
    if check.returncode:
        sys.stderr.write(check.stderr)
        raise SystemExit(check.returncode)
    deploy = remote_python(launcher)
    write_receipt("deployment.jsonl", deploy.stdout)
    sys.stdout.write(deploy.stdout)
    if deploy.returncode:
        sys.stderr.write(deploy.stderr)
    raise SystemExit(deploy.returncode)


if __name__ == "__main__":
    main()
