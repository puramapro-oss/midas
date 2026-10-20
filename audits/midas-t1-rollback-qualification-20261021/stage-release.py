"""Stream the pinned Git release; preserve baseline packages without local archive files."""
import hashlib
import json
from pathlib import Path
import shlex
import subprocess
import tarfile

base = Path(__file__).resolve().parent
worktree = base.parent.parent
sha = json.loads((base / "candidate-pin.json").read_text())["candidate"]
baseline = json.loads((base / "candidate-pin.json").read_text())["baseline"]
ssh = ["ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=10", "purama-ovh"]
manifest = {}
archive = subprocess.Popen(["git", "archive", "--format=tar", "--prefix=source/", sha],
                           cwd=worktree, stdout=subprocess.PIPE)
with tarfile.open(fileobj=archive.stdout, mode="r|") as stream:
    for member in stream:
        if member.isdir():
            continue
        path = Path(member.name)
        assert not path.is_absolute() and ".." not in path.parts and path.parts[0] == "source"
        assert not any((part.startswith(".env") and part != ".env.example") or part.endswith(".secret")
                       for part in path.parts), "PRIVATE_FILE_IN_COMMIT"
        assert member.isfile(), "UNSUPPORTED_GIT_ARCHIVE_ENTRY"
        with stream.extractfile(member) as source:
            manifest[member.name] = hashlib.file_digest(source, "sha256").hexdigest()
assert archive.wait() == 0
packages = json.loads((base / "prebuild.json").read_text())["baseline_packages"]
(base / "release-manifest.json").write_text(json.dumps(
    {"candidate": sha, "baseline": baseline, "source": manifest, "packages": packages}, indent=2) + "\n")
prepare = """
import json,shutil,subprocess
from pathlib import Path
r=Path('/opt/purama/apps/midas');target=r/'releases'/SHA;baseline=r/'releases'/BASELINE
assert shutil.disk_usage(r).free >= 10970698665, "DISK_PRESSURE_STAGING"
assert not target.exists(),'CANDIDATE_ALREADY_EXISTS'
subprocess.run(['docker','image','inspect','purama-midas:'+BASELINE],stdout=subprocess.DEVNULL,check=True)
target.mkdir(mode=0o755)
shutil.copytree(baseline/'packages',target/'packages',symlinks=True)
print(json.dumps({'stage':'directory_prepared','candidate':SHA,'services_changed':False}))
"""
constants = "SHA=" + repr(sha) + "\nBASELINE=" + repr(baseline) + "\n"
subprocess.run(ssh + ["python3 -B -"], input=constants + prepare, text=True, check=True)
extract = """
import os,sys,tarfile
from pathlib import Path
target=Path('/opt/purama/apps/midas/releases')/SHA
with tarfile.open(fileobj=sys.stdin.buffer,mode='r|') as stream:
 for member in stream:
  relative=Path(member.name)
  assert not relative.is_absolute() and '..' not in relative.parts and relative.parts[0]=='source'
  assert not any((p.startswith('.env') and p!='.env.example') or p.endswith('.secret') for p in relative.parts)
  destination=target/relative
  if member.isdir():destination.mkdir(parents=True,exist_ok=True)
  else:
   assert member.isfile() and not destination.exists()
   destination.parent.mkdir(parents=True,exist_ok=True)
   with stream.extractfile(member) as source,destination.open('xb') as output:
    while True:
     data=source.read(1024*1024)
     if not data:break
     output.write(data)
   destination.chmod(member.mode & 0o755)
"""
archive = subprocess.Popen(["git", "archive", "--format=tar", "--prefix=source/", sha],
                           cwd=worktree, stdout=subprocess.PIPE)
remote = subprocess.run(ssh + ["python3 -B -c " + shlex.quote(constants + extract)], stdin=archive.stdout)
archive.stdout.close()
assert remote.returncode == 0 and archive.wait() == 0
verify = """
import hashlib,json
from pathlib import Path
r=Path('/opt/purama/apps/midas/releases')/SHA
for name,expected in FILES.items():
 p=r/name
 assert p.is_file() and not p.is_symlink()
 with p.open('rb') as f:assert hashlib.file_digest(f,'sha256').hexdigest()==expected
assert {str(p.relative_to(r)) for p in (r/'source').rglob('*') if p.is_file()}==set(SOURCES)
print(json.dumps({'status':'PASS_IMMUTABLE_SOURCE','candidate':SHA,'source_files':len(SOURCES),'package_files':len(PACKAGES),'services_changed':False}))
"""
subprocess.run(ssh + ["python3 -B -"], text=True, check=True,
               input=constants + "SOURCES=" + repr(manifest) + "\nPACKAGES=" + repr(packages) +
               "\nFILES=" + repr(manifest | packages) + "\n" + verify)
