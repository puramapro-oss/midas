"""Compute reproducibility fingerprints directly from pinned Git archives."""
import hashlib
import io
import json
import subprocess
import tarfile


COMMITS = [
    "a7af88bd5f4256566151707cfb9f293d9ce5a568",
    "65038e283d9c29f4255b8c9775a857f7a5f67375",
    "e8b3eff60d3c78a35d69f9e3367cc83039a68d23",
    "b6b63229c5fbad0bff1224dc5200f80c03494e52",
]


def archive_fingerprint(commit):
    archive = subprocess.run(
        ["git", "archive", "--format=tar", commit],
        check=True,
        stdout=subprocess.PIPE,
    ).stdout
    records = []
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:") as stream:
        for member in stream:
            if member.issym():
                records.append((member.name, "L", member.linkname))
            elif member.isfile():
                with stream.extractfile(member) as source:
                    contents = source.read()
                records.append((member.name, "F", len(contents), hashlib.sha256(contents).hexdigest()))
    digest = hashlib.sha256()
    logical_bytes = 0
    for record in sorted(records):
        if record[1] == "L":
            name, _, target = record
            digest.update(name.encode() + b"\0L\0" + target.encode() + b"\n")
        else:
            name, _, size, file_digest = record
            digest.update(name.encode() + b"\0F\0" + str(size).encode() + b"\0" + file_digest.encode() + b"\n")
            logical_bytes += size
    return {
        "files": len(records),
        "logical_bytes": logical_bytes,
        "aggregate_sha256": digest.hexdigest(),
    }


print(json.dumps({commit: archive_fingerprint(commit) for commit in COMMITS}, indent=2))
