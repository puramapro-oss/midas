#!/usr/bin/env python3
"""Stage one exact Git commit on OVH's additional disk, fail closed."""

from __future__ import annotations

import hashlib
import io
import json
from pathlib import Path
import shlex
import subprocess
import tarfile


SHA = "6356c2b9478bc730523c72c98f6a9f53a164e825"
BASELINE = "a0cb6abf18f863d7ef9c72e4649973aebff36099"
REMOTE_ROOT = Path("/srv/purama-data/midas-candidate-builds")
SSH = [
    "ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
    "-o", "ConnectTimeout=10", "purama-ovh",
]


def source_manifest(worktree: Path) -> dict[str, str]:
    archive = subprocess.Popen(
        ["git", "archive", "--format=tar", "--prefix=source/", SHA],
        cwd=worktree,
        stdout=subprocess.PIPE,
    )
    assert archive.stdout is not None
    result: dict[str, str] = {}
    with tarfile.open(fileobj=archive.stdout, mode="r|") as stream:
        for member in stream:
            if member.isdir():
                continue
            path = Path(member.name)
            assert member.isfile() and not path.is_absolute() and ".." not in path.parts
            assert path.parts[0] == "source"
            assert not any(
                (part.startswith(".env") and part != ".env.example")
                or part.endswith(".secret")
                for part in path.parts
            ), "PRIVATE_FILE_IN_COMMIT"
            extracted = stream.extractfile(member)
            assert extracted is not None
            with extracted:
                result[member.name] = hashlib.file_digest(extracted, "sha256").hexdigest()
    assert archive.wait() == 0
    return result


def main() -> None:
    base = Path(__file__).resolve().parent
    worktree = base.parent.parent
    assert subprocess.check_output(
        ["git", "rev-parse", SHA], cwd=worktree, text=True
    ).strip() == SHA
    sources = source_manifest(worktree)

    prepare = f"""
from pathlib import Path
import shutil
target=Path({str(REMOTE_ROOT / SHA)!r})
baseline=Path({str(REMOTE_ROOT / BASELINE)!r})
assert shutil.disk_usage('/srv/purama-data').free >= 20 * 1024**3, 'DATA_DISK_PRESSURE'
assert not target.exists(), 'CANDIDATE_ALREADY_EXISTS'
assert (baseline/'context/packages').is_dir(), 'BASELINE_PACKAGES_MISSING'
(target/'context').mkdir(parents=True, mode=0o755)
shutil.copytree(baseline/'context/packages', target/'context/packages', symlinks=True)
print('PASS_STAGE_DIRECTORY')
"""
    subprocess.run(SSH + ["python3", "-B", "-"], input=prepare, text=True, check=True)

    extract = f"""
from pathlib import Path
import sys,tarfile
target=Path({str(REMOTE_ROOT / SHA / 'context')!r})
with tarfile.open(fileobj=sys.stdin.buffer, mode='r|') as stream:
    for member in stream:
        path=Path(member.name)
        assert not path.is_absolute() and '..' not in path.parts and path.parts[0]=='source'
        assert not any((part.startswith('.env') and part!='.env.example') or part.endswith('.secret') for part in path.parts)
        destination=target/path
        if member.isdir():
            destination.mkdir(parents=True, exist_ok=True)
            continue
        assert member.isfile() and not destination.exists()
        destination.parent.mkdir(parents=True, exist_ok=True)
        source=stream.extractfile(member)
        assert source is not None
        with source, destination.open('xb') as output:
            while chunk := source.read(1024*1024):
                output.write(chunk)
        destination.chmod(member.mode & 0o755)
"""
    archive = subprocess.Popen(
        ["git", "archive", "--format=tar", "--prefix=source/", SHA],
        cwd=worktree,
        stdout=subprocess.PIPE,
    )
    assert archive.stdout is not None
    remote = subprocess.run(SSH + ["python3 -B -c " + shlex.quote(extract)], stdin=archive.stdout)
    archive.stdout.close()
    assert archive.wait() == 0 and remote.returncode == 0

    verify = f"""
from pathlib import Path
import hashlib,json
target=Path({str(REMOTE_ROOT / SHA / 'context')!r})
expected={sources!r}
actual={{}}
for path in (target/'source').rglob('*'):
    if path.is_file():
        assert not path.is_symlink()
        with path.open('rb') as stream:
            actual[str(path.relative_to(target))]=hashlib.file_digest(stream,'sha256').hexdigest()
assert actual == expected, 'SOURCE_MANIFEST_MISMATCH'
packages={{}}
for path in (target/'packages').rglob('*'):
    if path.is_file():
        assert not path.is_symlink()
        with path.open('rb') as stream:
            packages[str(path.relative_to(target))]=hashlib.file_digest(stream,'sha256').hexdigest()
receipt={{'status':'PASS_IMMUTABLE_STAGE','candidate':{SHA!r},'source_files':len(actual),
         'package_files':len(packages),'source_manifest_sha256':hashlib.sha256(
             json.dumps(actual,sort_keys=True,separators=(',',':')).encode()).hexdigest(),
         'packages_manifest_sha256':hashlib.sha256(
             json.dumps(packages,sort_keys=True,separators=(',',':')).encode()).hexdigest()}}
(target/'stage-receipt.json').write_text(json.dumps(receipt,sort_keys=True)+'\\n')
(target/'source-manifest.json').write_text(json.dumps(actual,sort_keys=True)+'\\n')
(target/'packages-manifest.json').write_text(json.dumps(packages,sort_keys=True)+'\\n')
print(json.dumps(receipt,sort_keys=True))
"""
    completed = subprocess.run(
        SSH + ["python3", "-B", "-"], input=verify, text=True, check=True,
        capture_output=True,
    )
    receipt = json.loads(completed.stdout)
    (base / "stage-receipt.json").write_text(json.dumps(receipt, indent=2, sort_keys=True) + "\n")
    print(json.dumps(receipt, sort_keys=True))


if __name__ == "__main__":
    main()
