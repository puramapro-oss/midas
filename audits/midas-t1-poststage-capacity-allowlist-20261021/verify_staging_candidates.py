"""Read-only proof that exact old MIDAS staging snapshots are unreferenced and reproducible."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import socket


CANDIDATES = [
    "e558d628b25bfeec209055dfaea36fde04378439",
    "a7af88bd5f4256566151707cfb9f293d9ce5a568",
    "65038e283d9c29f4255b8c9775a857f7a5f67375",
    "4979d36c507f5c4e774b92b1c50eb2a699023e77",
    "e8b3eff60d3c78a35d69f9e3367cc83039a68d23",
    "b6b63229c5fbad0bff1224dc5200f80c03494e52",
    "a393aac0d7a75e2aa1efcae750b3704bf2da46b3",
]
ROOT = Path("/opt/purama/apps/midas")
FALLBACK = ROOT / "releases" / "5cad23907f92c1321b2aedb5781a5c4fb79f830f"


class Docker(http.client.HTTPConnection):
    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(90)
        self.sock.connect("/var/run/docker.sock")


def api(path):
    connection = Docker("localhost", timeout=90)
    connection.request("GET", path)
    response = connection.getresponse()
    assert response.status == 200
    value = json.loads(response.read())
    connection.close()
    return value


def aggregate(directory):
    digest = hashlib.sha256()
    count = 0
    total = 0
    for path in sorted(directory.rglob("*")):
        relative = str(path.relative_to(directory))
        if path.is_symlink():
            target = os.readlink(path)
            digest.update(relative.encode() + b"\0L\0" + target.encode() + b"\n")
            count += 1
            continue
        if not path.is_file():
            continue
        with path.open("rb") as source:
            file_digest = hashlib.file_digest(source, "sha256").hexdigest()
        size = path.stat().st_size
        digest.update(relative.encode() + b"\0F\0" + str(size).encode() + b"\0" + file_digest.encode() + b"\n")
        count += 1
        total += size
    return {"files": count, "logical_bytes": total, "aggregate_sha256": digest.hexdigest()}


containers = api("/containers/json?all=1")
container_details = [api("/containers/" + item["Id"] + "/json") for item in containers]
images = [api("/images/" + item["Id"] + "/json") for item in api("/images/json?all=1")]
image_revisions = {}
for image in images:
    revision = (image.get("Config", {}).get("Labels") or {}).get("org.opencontainers.image.revision")
    if revision:
        image_revisions.setdefault(revision, []).append(image["Id"])

symlinks = []
for path in ROOT.rglob("*"):
    if path.is_symlink():
        try:
            target = str(path.resolve(strict=False))
        except OSError:
            target = "UNRESOLVED"
        symlinks.append({"path_sha256": hashlib.sha256(str(path).encode()).hexdigest(), "target": target})

process_refs = {sha: [] for sha in CANDIDATES}
for entry in Path("/proc").iterdir():
    if not entry.name.isdigit():
        continue
    try:
        cwd = str((entry / "cwd").resolve())
        cmdline = (entry / "cmdline").read_bytes().replace(b"\0", b" ").decode(errors="replace")
    except OSError:
        continue
    for sha in CANDIDATES:
        if sha in cwd or sha in cmdline:
            process_refs[sha].append(int(entry.name))

fallback_packages = aggregate(FALLBACK / "packages")
results = []
for sha in CANDIDATES:
    path = ROOT / "staging" / "releases" / sha
    stat = path.stat()
    mounts = []
    container_image_refs = []
    for container in container_details:
        for mount in container.get("Mounts", []):
            source = mount.get("Source", "")
            if source == str(path) or source.startswith(str(path) + "/"):
                mounts.append(container["Id"])
        configured_image = container.get("Config", {}).get("Image", "")
        if sha in configured_image:
            container_image_refs.append(container["Id"])
    image_tag_refs = []
    for image in images:
        tags = image.get("RepoTags") or []
        if any(sha in tag or sha[:12] in tag for tag in tags):
            image_tag_refs.append({"id": image["Id"], "tags": tags})
    link_refs = [item for item in symlinks if item["target"] == str(path) or item["target"].startswith(str(path) + "/")]
    package_proof = aggregate(path / "packages")
    results.append(
        {
            "id": sha,
            "path": str(path),
            "device": stat.st_dev,
            "source": aggregate(path / "source"),
            "packages": package_proof,
            "packages_equal_fallback": package_proof == fallback_packages,
            "container_mount_refs": mounts,
            "container_image_refs": container_image_refs,
            "symlink_refs": link_refs,
            "process_refs": process_refs[sha],
            "image_revision_refs": image_revisions.get(sha, []),
            "image_tag_refs": image_tag_refs,
        }
    )

print(
    json.dumps(
        {
            "root_device": ROOT.stat().st_dev,
            "fallback_packages": fallback_packages,
            "candidates": results,
            "container_count": len(containers),
            "image_count": len(images),
            "writes": 0,
            "deletions": 0,
        },
        indent=2,
    )
)
