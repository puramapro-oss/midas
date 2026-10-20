"""Pure synthetic checks: deployment metadata cannot alter secret/guard lines."""
import ast
from pathlib import Path
import unittest

tree = ast.parse(Path(__file__).with_name("deploy.py").read_text())
keep = []
for node in tree.body:
    if isinstance(node, (ast.Import, ast.ImportFrom)):
        keep.append(node)
    elif isinstance(node, ast.Assign) and any(
            isinstance(t, ast.Name) and t.id in {"ROOT", "BASE", "CANDIDATE"} for t in node.targets):
        keep.append(node)
    elif isinstance(node, ast.FunctionDef) and node.name in {"require", "metadata_bytes"}:
        keep.append(node)
ns = {}
exec(compile(ast.Module(body=keep, type_ignores=[]), "metadata-only", "exec"), ns)
baseline = ns["BASE"]
candidate = ns["CANDIDATE"]
fixture = (
    "# private fixture\nMETAAPI_TOKEN=synthetic-only\nKRAKEN_API_SECRET=synthetic-only\n"
    "LIVE_TRADING_ENABLED=false\nMIDAS_D2_DECISION=A\nNIYAMA_LIVE_EXECUTION=DENIED\n"
    "MIDAS_DEPLOY_ROOT=/opt/purama/apps/midas/releases/" + baseline +
    "\nMIDAS_IMAGE_TAG=" + baseline + "\n"
).encode()


class MetadataTests(unittest.TestCase):
    def test_only_two_lines_change_and_rollback_is_exact(self):
        changed = ns["metadata_bytes"](fixture, candidate)
        differences = [(a, b) for a, b in zip(fixture.splitlines(), changed.splitlines()) if a != b]
        self.assertEqual(len(differences), 2)
        self.assertEqual(ns["metadata_bytes"](changed, baseline), fixture)

    def test_secrets_and_guards_preserved(self):
        changed = ns["metadata_bytes"](fixture, candidate)
        self.assertEqual(fixture.splitlines()[:6], changed.splitlines()[:6])

    def test_unknown_tag_rejected(self):
        with self.assertRaisesRegex(RuntimeError, "INVALID_DEPLOYMENT_TAG"):
            ns["metadata_bytes"](fixture, "unapproved")

    def test_duplicate_metadata_rejected(self):
        with self.assertRaisesRegex(RuntimeError, "DEPLOYMENT_METADATA_NOT_UNIQUE"):
            ns["metadata_bytes"](fixture + b"MIDAS_IMAGE_TAG=duplicate\n", candidate)

    def test_missing_metadata_rejected(self):
        with self.assertRaisesRegex(RuntimeError, "DEPLOYMENT_METADATA_NOT_UNIQUE"):
            ns["metadata_bytes"](b"LIVE_TRADING_ENABLED=false\n", candidate)


unittest.main()
