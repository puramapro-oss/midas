"""Synthetic tokens only: prove wildcard rejection and ambiguous diagnostics."""
import ast
import base64
import copy
import importlib.util
import json
import subprocess
import types
from pathlib import Path
import time

ROOT = Path(__file__).resolve().parents[2]
rotation = types.ModuleType("original_rotation")
exec(subprocess.check_output(["git", "show", "38690b2ac54a4fcd2c10544d42e349951683680c:deploy/ovh/metaapi-token-maintenance.py"], cwd=ROOT, text=True), rotation.__dict__)
script = Path(__file__).with_name("previous-stage-validator.py")
source = script.read_text()
tree = ast.parse(source)
tree.body = [node for node in tree.body if isinstance(node, (ast.Import, ast.ImportFrom, ast.FunctionDef))]
stage = {}
exec(compile(tree, str(script), "exec"), stage)
rule = {"id": "metaapi-rest-api", "roles": ["reader", "writer"],
        "resources": ["account:*:fixture-account"], "methods": sorted(rotation.METHODS)}


def token(rule):
    parts = [{"alg": "RS512"}, {"exp": time.time() + 600, "accessRules": [rule]}]
    return ".".join([*(base64.urlsafe_b64encode(json.dumps(p).encode()).decode().rstrip("=") for p in parts),
                     "fictitious-signature"])


cases = []
for name in ("valid", "wildcard_trade", "wildcard_groups", "missing_writer", "missing_margin", "wrong_account"):
    candidate = copy.deepcopy(rule)
    if name == "wildcard_trade":
        candidate["methods"] = ["metaapi-api:rest:public:trade:*"]
    elif name == "wildcard_groups":
        candidate["methods"] = ["metaapi-api:rest:public:*:*"]
    elif name == "missing_writer":
        candidate["roles"] = ["reader"]
    elif name == "missing_margin":
        candidate["methods"] = ["metaapi-api:rest:public:trade:trade"]
    elif name == "wrong_account":
        candidate["resources"] = ["account:*:another-account"]
    result = {"fixture": name}
    for label, validate in (
        ("stage", lambda value: stage["validate_candidate"](value, "fixture-account")),
        ("rotation", lambda value: rotation.token_claims(value, "fixture-account", time.time())),
    ):
        try:
            validate(token(candidate))
            result[label] = "PASS"
        except ValueError as error:
            result[label] = str(error)
    cases.append(result)
print(json.dumps({"synthetic_only": True, "provider_calls": 0, "cases": cases}, indent=2))
