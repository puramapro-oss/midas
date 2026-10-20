"""Copy ciphertext only, decrypt into a hash in memory, and leave the key on the Mac."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess

base = Path(__file__).resolve().parent
try:
    os.umask(0o077)
    backup = Path(json.loads((base / "backup.json").read_text())["path"])
    assert backup.parent == Path("/opt/purama/apps/midas/backups")
    assert re.fullmatch(r"\d{8}T\d{6}Z", backup.name)
    recovery = Path.home() / ".local/share/midas/recovery"
    key = recovery / "ovh-backup-private.pem"
    certificate = recovery / "ovh-backup-recipient.pem"
    assert key.is_file() and certificate.is_file() and not key.is_symlink()
    assert key.stat().st_mode & 0o777 == 0o600
    destination = recovery / backup.name
    destination.mkdir(mode=0o700, exist_ok=True)
    assert destination.stat().st_mode & 0o777 == 0o700 and not destination.is_symlink()
    remote = """
import hashlib,json
from pathlib import Path
p=Path(BACKUP)
items=[]
for name in ('postgres.dump','valkey.rdb','roles.sql','graphql-bootstrap.sql','configuration.tar'):
 plain=p/name;cipher=p/(name+'.cms')
 assert plain.is_file() and cipher.is_file() and not plain.is_symlink() and not cipher.is_symlink()
 with plain.open('rb') as f:plain_hash=hashlib.file_digest(f,'sha256').hexdigest()
 with cipher.open('rb') as f:cipher_hash=hashlib.file_digest(f,'sha256').hexdigest()
 items.append({'file':cipher.name,'plain':plain_hash,'cipher':cipher_hash})
print(json.dumps(items))
"""
    options = ["-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10"]
    result = subprocess.run(["ssh", *options, "purama-ovh", "python3 -B -"],
                            input="BACKUP=" + repr(str(backup)) + "\n" + remote,
                            text=True, capture_output=True, timeout=30)
    assert result.returncode == 0, "REMOTE_CHECKSUM_READ_FAILED"
    items = json.loads(result.stdout)
    assert {item["file"] for item in items} == {
        name + ".cms" for name in ("postgres.dump", "valkey.rdb", "roles.sql", "graphql-bootstrap.sql", "configuration.tar")
    }
    for item in items:
        file = destination / item["file"]
        assert not file.is_symlink()
        if not file.exists():
            transfer = subprocess.run(["scp", "-q", *options, "purama-ovh:" + str(backup / item["file"]), str(file)],
                                      capture_output=True, timeout=60)
            assert transfer.returncode == 0, "CIPHERTEXT_COPY_FAILED"
        assert file.stat().st_mode & 0o777 == 0o600
        with file.open("rb") as stream:
            assert hashlib.file_digest(stream, "sha256").hexdigest() == item["cipher"], "CIPHERTEXT_MISMATCH"
        process = subprocess.Popen(
            ["/opt/homebrew/opt/openssl@3/bin/openssl", "cms", "-decrypt", "-binary", "-inform", "DER",
             "-in", str(file), "-recip", str(certificate), "-inkey", str(key)],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        digest = hashlib.sha256()
        while chunk := process.stdout.read(1048576):
            digest.update(chunk)
        assert process.wait(timeout=30) == 0 and digest.hexdigest() == item["plain"], "DECRYPTION_MISMATCH"
    print(json.dumps({
        "status": "PASS", "backup": str(backup), "local_encrypted_copy": str(destination),
        "artifacts": len(items), "ciphertext_verified": True, "decryption_verified": True,
        "plaintext_written_on_mac": False, "private_key_transferred": False,
    }, indent=2))
except Exception as error:
    reason = str(error) if isinstance(error, (AssertionError, RuntimeError)) else None
    if reason and not re.fullmatch("[A-Z_]{1,100}", reason):
        reason = None
    print(json.dumps({"status": "BLOCKED", "error_class": type(error).__name__,
                      "reason": reason, "private_details_withheld": True}))
    raise SystemExit(1) from None
