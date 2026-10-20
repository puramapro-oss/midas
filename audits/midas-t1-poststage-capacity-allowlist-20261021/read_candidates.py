"""Read-only, secret-redacted BuildKit candidate inventory for the MIDAS owner audit."""
import hashlib
import http.client
import json
import shutil
import socket
import subprocess


PROTECTED = {
    "slvnm7zj8gapet5t7l5khf43j",
    "gi4cif7gztsjbs6oleskpk6ym",
    "zl44g2y2eeg5a54s77e2o0mfu",
    "kjzw2k7ubk9p47whai06xzllh",
    "vrzwo4ye782hngy4gy58y8de4",
    "o3wzxa0g7jki38ernqafwypct",
    "1snir942k7acg5b9dc4m16dtk",
    "mwuexwmbs1tozayp9eu64qja1",
}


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


disk = api("/system/df")
run = subprocess.run(
    ["docker", "buildx", "du", "--format", "{{json .}}"],
    check=True,
    text=True,
    capture_output=True,
    timeout=90,
)
du = {}
for line in run.stdout.splitlines():
    item = json.loads(line)
    description = item.pop("Description", "")
    item["description_sha256"] = hashlib.sha256(description.encode()).hexdigest()
    item["midas_secret_marker"] = "/run/secrets/midas_env" in description
    item["source_copy_marker"] = "[builder 5/6] COPY source/" in description
    du[item["ID"]] = item

raw = {}
for item in disk.get("BuildCache", []):
    description = item.pop("Description", "")
    item["description_sha256"] = hashlib.sha256(description.encode()).hexdigest()
    raw[item["ID"]] = item

children = {cache_id: [] for cache_id in raw}
for item in raw.values():
    for parent in item.get("Parents", item.get(" Parents", [])) or []:
        children.setdefault(parent, []).append(item["ID"])

candidates = []
for cache_id, item in du.items():
    exact = raw[cache_id]
    parents = exact.get("Parents", exact.get(" Parents", [])) or []
    if not item["midas_secret_marker"] or cache_id in PROTECTED:
        continue
    candidates.append(
        {
            "id": cache_id,
            "size_bytes": exact["Size"],
            "created_at": exact.get("CreatedAt"),
            "last_used_at": exact.get("LastUsedAt"),
            "parents": parents,
            "children": sorted(children.get(cache_id, [])),
            "shared": exact.get("Shared"),
            "in_use": exact.get("InUse"),
            "reclaimable": item.get("Reclaimable"),
            "usage_count": exact.get("UsageCount"),
            "mutable": item.get("Mutable"),
            "description_sha256": exact["description_sha256"],
            "parent_records": [
                {
                    "id": parent,
                    "size_bytes": raw[parent]["Size"],
                    "created_at": raw[parent].get("CreatedAt"),
                    "last_used_at": raw[parent].get("LastUsedAt"),
                    "children": sorted(children.get(parent, [])),
                    "shared": raw[parent].get("Shared"),
                    "in_use": raw[parent].get("InUse"),
                    "description_sha256": raw[parent]["description_sha256"],
                    "source_copy_marker": du.get(parent, {}).get("source_copy_marker", False),
                }
                for parent in parents
                if parent in raw
            ],
        }
    )

print(
    json.dumps(
        {
            "free_bytes": shutil.disk_usage("/opt/purama/apps/midas").free,
            "record_count": len(raw),
            "protected_present": sorted(PROTECTED.intersection(raw)),
            "midas_leaf_candidates": sorted(
                candidates, key=lambda item: (-item["size_bytes"], item["id"])
            ),
            "writes": 0,
            "deletions": 0,
        },
        indent=2,
    )
)
