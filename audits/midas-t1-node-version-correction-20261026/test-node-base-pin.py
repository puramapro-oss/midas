#!/usr/bin/env python3
"""Bounded regression check for the qualified MIDAS Node base image."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[2]
DOCKERFILE = ROOT / "Dockerfile"
EXPECTED = (
    "node:24.22.0-bookworm-slim@"
    "sha256:91acba91b842bec0bf7ea6f5e09c644c7ccad72c4996ed9616d861d1c7cd60d4"
)

source = DOCKERFILE.read_text(encoding="utf-8")
images = re.findall(r"^FROM\s+(\S+)\s+AS\s+(dependencies|builder|runtime)$", source, re.MULTILINE)
assert [stage for _, stage in images] == ["dependencies", "builder", "runtime"]
assert all(image == EXPECTED for image, _ in images)
assert "FROM node:24-bookworm-slim" not in source
print("PASS_NODE_BASE_PIN stages=3 version=24.22.0 digest=sha256:91acba91b842bec0bf7ea6f5e09c644c7ccad72c4996ed9616d861d1c7cd60d4")
