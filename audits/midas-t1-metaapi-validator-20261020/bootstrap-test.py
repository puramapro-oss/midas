"""Exercise the exact encoded SSH payload with fixtures, no SSH or real secret."""
import base64
import json
from pathlib import Path
import subprocess
import tempfile
import time

root = Path(__file__).resolve().parents[2]
shell = (root / "deploy/ovh/metaapi-stage-macos.sh").read_text()
builder = shell.split("<<'PY_CODE'\n", 1)[1].split("\nPY_CODE", 1)[0]
encoded = subprocess.check_output(
    ["python3", "-", str(root / "deploy/ovh")], input=builder, text=True
).strip()
namespace = {"__name__": "fixture_transport"}
exec(base64.b64decode(encoded), namespace)
with tempfile.TemporaryDirectory(prefix="midas-bootstrap-fixture-") as directory:
    runtime = Path(directory)
    raw = b"LIVE_TRADING_ENABLED=false\nMETAAPI_TOKEN=old-fixture\nMETAAPI_ACCOUNT_ID=fixture-account\n"
    (runtime / ".env").write_bytes(raw)
    (runtime / ".env").chmod(0o600)
    parts = [{"alg": "RS512"}, {
        "exp": time.time() + 3600,
        "accessRules": [{"id": "metaapi-rest-api", "roles": ["reader", "writer"],
                         "resources": ["account:*:fixture-account"],
                         "methods": ["metaapi-api:rest:public:trade:*"]}],
    }]
    token = ".".join([*(base64.urlsafe_b64encode(json.dumps(p).encode()).decode().rstrip("=") for p in parts),
                      "fictitious-signature"])
    report = namespace["stage_input"](runtime, token.encode())
    assert report["status"] == "PASS_CLAIMS"
    assert report["checks"]["method_wildcard_used"] is True
    assert (runtime / ".env").read_bytes() == raw
    assert token not in json.dumps(report)
    assert "fixture-account" not in json.dumps(report)
    assert report["provider_calls"] == 0
print("PASS encoded SSH payload fixture, shared validator, wildcard, private deposit, no provider, no vault mutation")
