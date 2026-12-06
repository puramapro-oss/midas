"""Offline negative/compatibility tests. All JWTs, accounts and files are fictitious."""
import base64
import copy
import importlib.util
import json
import os
from pathlib import Path
import stat
import tempfile
import time
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("stage", Path(__file__).with_name("metaapi-stage.py"))
stage = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stage)
rotation = stage.rotation
RULE = {"id": "metaapi-rest-api", "roles": ["reader", "writer"],
        "resources": ["account:*:fixture-account"], "methods": sorted(rotation.METHODS)}


def token(rules=None, header=None, extra=None):
    claims = {"exp": time.time() + 3600, "accessRules": rules if rules is not None else [copy.deepcopy(RULE)]}
    claims.update(extra or {})
    parts = [header or {"alg": "RS512"}, claims]
    return ".".join([*(base64.urlsafe_b64encode(json.dumps(p).encode()).decode().rstrip("=") for p in parts),
                     "fictitious-signature"])


class CandidateTests(unittest.TestCase):
    def setUp(self):
        self.rule = copy.deepcopy(RULE)
        self.temp = tempfile.TemporaryDirectory(prefix="midas-stage-fixture-")
        self.runtime = Path(self.temp.name)
        self.original = b"LIVE_TRADING_ENABLED=false\nMETAAPI_TOKEN=fictitious-old\nMETAAPI_ACCOUNT_ID=fixture-account\n"
        (self.runtime / ".env").write_bytes(self.original)
        (self.runtime / ".env").chmod(0o600)

    def tearDown(self):
        self.assertEqual((self.runtime / ".env").read_bytes(), self.original)
        self.temp.cleanup()

    def diagnostic(self, rules=None, **kwargs):
        return rotation.candidate_diagnostic(token(rules=rules or [self.rule], **kwargs), "fixture-account", time.time())

    def test_exact_permissions_pass_both_validators(self):
        result = self.diagnostic()
        self.assertEqual(result["status"], "PASS_CLAIMS")
        self.assertFalse(result["signature_verified_locally"])
        self.assertEqual(result["provider_authentication"], "NOT_TESTED")
        self.assertTrue(rotation.token_claims(token(), "fixture-account", time.time())["reader_writer_claims"])

    def test_documented_whole_method_wildcards_pass(self):
        for method in ("metaapi-api:rest:public:trade:*", "metaapi-api:rest:public:*:*",
                       "metaapi-api:rest:*:*:*"):
            with self.subTest(method=method):
                self.rule["methods"] = [method]
                self.assertEqual(self.diagnostic()["status"], "PASS_CLAIMS")
                self.assertTrue(rotation.token_claims(token([self.rule]), "fixture-account", time.time())["method_wildcard_used"])

    def test_wildcard_account_still_refused(self):
        self.rule["resources"] = ["account:*:*"]
        self.rule["methods"] = ["metaapi-api:rest:public:*:*"]
        self.assertIn("ACCOUNT_SCOPE_WILDCARD_FORBIDDEN", self.diagnostic()["blockers"])

    def test_wrong_account_has_distinct_reason(self):
        self.rule["resources"] = ["account:*:fixture-foreign-account"]
        result = self.diagnostic()
        self.assertEqual(result["blockers"], ["ACCOUNT_SCOPE_MISMATCH"])
        self.assertTrue(result["checks"]["calculate_margin"])

    def test_extra_foreign_or_global_rule_refused(self):
        for resource in ("account:*:other", "*:*:*", "account:*:*"):
            other = {**copy.deepcopy(RULE), "resources": [resource]}
            self.assertEqual(self.diagnostic([self.rule, other])["status"], "BLOCKED_CLAIMS")

    def test_writer_role_absent_not_confused_with_method_absent(self):
        self.rule["roles"] = ["reader"]
        report = self.diagnostic()
        self.assertIn("REST_WRITER_ROLE_MISSING", report["blockers"])
        self.assertTrue(report["checks"]["calculate_margin_method"])
        self.assertFalse(report["checks"]["calculate_margin"])

    def test_reader_absent_is_precise(self):
        self.rule["roles"] = ["writer"]
        self.assertEqual(self.diagnostic()["blockers"], ["REST_READER_ROLE_MISSING"])

    def test_missing_margin_is_precise(self):
        self.rule["methods"] = ["metaapi-api:rest:public:trade:trade"]
        self.assertEqual(self.diagnostic()["blockers"], ["CALCULATE_MARGIN_WRITER_GRANT_MISSING"])

    def test_missing_trade_is_precise(self):
        self.rule["methods"] = ["metaapi-api:rest:public:trade:calculateMargin"]
        self.assertEqual(self.diagnostic()["blockers"], ["TRADE_WRITER_GRANT_MISSING"])

    def test_wrong_rest_identity_refused(self):
        self.rule["application"] = "another-application"
        self.rule["service"] = "rest"
        self.assertEqual(self.diagnostic()["blockers"], ["REST_RULE_IDENTITY_CONFLICT"])

    def test_websocket_is_not_rest(self):
        self.rule.update(id="metaapi-websocket-api", application="metaapi-api", service="ws")
        self.assertIn("REST_RULE_MISSING", self.diagnostic()["blockers"])

    def test_partial_globs_and_ambiguous_methods_are_not_permissions(self):
        for method in ("metaapi-api:rest:public:trade:trad*", "*:rest:public:trade:*",
                       "metaapi-api:*:public:trade:*", "metaapi-api:rest:public:trade",
                       "metaapi-api:rest:private:trade:*", "metaapi-api:rest:public:trade:Trade"):
            self.rule["methods"] = [method]
            self.assertIn("TRADE_WRITER_GRANT_MISSING", self.diagnostic()["blockers"])

    def test_writer_from_another_rule_cannot_promote_reader_methods(self):
        self.rule["roles"] = ["reader"]
        writer = {**copy.deepcopy(RULE), "roles": ["writer"], "methods": []}
        report = self.diagnostic([self.rule, writer])
        self.assertTrue(report["checks"]["writer_role"])
        self.assertFalse(report["checks"]["calculate_margin"])
        self.assertFalse(report["checks"]["trade"])

    def test_detailed_issuance_objects_not_mistaken_for_signed_claims(self):
        self.rule["resources"] = [{"entity": "account", "id": "fixture-account"}]
        self.assertIn("ACCOUNT_RESOURCE_SCHEMA_INVALID", self.diagnostic()["blockers"])

    def test_role_method_schema_rejected_without_exception_content(self):
        for key, value, expected in (("roles", "reader,writer", "REST_ROLES_SCHEMA_INVALID"),
                                      ("methods", [{"private": "do-not-return"}], "REST_METHODS_SCHEMA_INVALID")):
            self.rule = {**copy.deepcopy(RULE), key: value}
            report = self.diagnostic()
            self.assertIn(expected, report["blockers"])
            self.assertNotIn("do-not-return", json.dumps(report))

    def test_format_algorithm_time_controls(self):
        self.assertEqual(rotation.candidate_diagnostic("opaque-token", "fixture-account", time.time())["blockers"], ["TOKEN_FORMAT"])
        for kwargs, expected in (({"header": {"alg": "none"}}, "TOKEN_ALGORITHM"),
                                  ({"extra": {"exp": 1}}, "TOKEN_TIME_INVALID"),
                                  ({"extra": {"nbf": time.time() + 3600}}, "TOKEN_TIME_INVALID"),
                                  ({"extra": {"exp": True}}, "TOKEN_TIME_INVALID")):
            self.assertEqual(self.diagnostic(**kwargs)["blockers"], [expected])

    def test_duplicate_json_field_refused(self):
        data = token().split(".")
        data[1] = base64.urlsafe_b64encode(b'{"accessRules":[],"accessRules":[]}').decode().rstrip("=")
        report = rotation.candidate_diagnostic(".".join(data), "fixture-account", time.time())
        self.assertEqual(report["blockers"], ["TOKEN_JSON_INVALID"])

    def test_report_has_no_token_account_or_arbitrary_claim(self):
        candidate = token(extra={"secret": "FICTITIOUS-DO-NOT-RETURN", "sub": "fixture-private-user"})
        report = rotation.candidate_diagnostic(candidate, "fixture-account", time.time())
        serialized = json.dumps(report)
        for private in (candidate, "fixture-account", "fixture-private-user", "FICTITIOUS-DO-NOT-RETURN"):
            self.assertNotIn(private, serialized)

    def test_rejected_token_is_not_written_but_safe_report_is(self):
        self.rule["roles"] = ["reader"]
        candidate = token([self.rule])
        with patch.object(rotation, "provider_call", side_effect=AssertionError("Network forbidden")):
            report = stage.stage_input(self.runtime, candidate.encode())
        self.assertFalse((self.runtime / "metaapi-token.secret").exists())
        file = self.runtime / "metaapi-token.validation.json"
        self.assertEqual(json.loads(file.read_text()), report)
        self.assertEqual(stat.S_IMODE(file.stat().st_mode), 0o600)
        self.assertNotIn(candidate, file.read_text())

    def test_candidate_staged_privately_with_no_network_or_vault_change(self):
        candidate = token()
        with patch.object(rotation, "provider_call", side_effect=AssertionError("Network forbidden")):
            report = stage.stage_input(self.runtime, candidate.encode())
        file = self.runtime / "metaapi-token.secret"
        self.assertTrue(report["candidate_written"])
        self.assertEqual(file.read_text(), candidate)
        self.assertEqual(stat.S_IMODE(file.stat().st_mode), 0o600)

    def test_idempotence_and_no_different_candidate_overwrite(self):
        candidate = token()
        stage.stage_input(self.runtime, candidate.encode())
        stage.stage_input(self.runtime, candidate.encode())
        with self.assertRaisesRegex(ValueError, "DIFFERENT_CANDIDATE_ALREADY_STAGED_NO_OVERWRITE"):
            stage.stage_input(self.runtime, token(extra={"sub": "different-fixture"}).encode())
        self.assertEqual((self.runtime / "metaapi-token.secret").read_text(), candidate)

    def test_symlink_and_hardlink_and_loose_mode_refused(self):
        file = self.runtime / "metaapi-token.secret"
        file.symlink_to(self.runtime / ".env")
        with self.assertRaises(OSError):
            stage.stage_input(self.runtime, token().encode())
        file.unlink()
        os.link(self.runtime / ".env", file)
        with self.assertRaises(ValueError):
            stage.stage_input(self.runtime, token().encode())
        file.unlink()
        file.write_text(token())
        file.chmod(0o644)
        with self.assertRaisesRegex(ValueError, "UNSAFE_PERMISSIONS"):
            stage.stage_input(self.runtime, token().encode())

    def test_input_size_and_encoding_refused(self):
        for raw in (b"x" * 4097, b"\xff\xfe"):
            with self.assertRaises(ValueError):
                stage.stage_input(self.runtime, raw)
        self.assertFalse((self.runtime / "metaapi-token.secret").exists())

    def test_stage_serialized_with_rotation(self):
        with stage.private_stage_lock(self.runtime):
            with self.assertRaises(BlockingIOError):
                with stage.private_stage_lock(self.runtime):
                    self.fail("Concurrent lock accepted")

    def test_same_policy_in_masked_shell_and_rotation(self):
        shell = Path(__file__).with_name("metaapi-stage-macos.sh").read_text()
        self.assertIn('metaapi-token-maintenance.py', shell)
        self.assertIn('hiddenAnswer: true', shell)
        self.assertIn('StrictHostKeyChecking=yes', shell)
        self.assertIn('set +x', shell)
        self.assertNotIn('auth-token', shell)


if __name__ == "__main__":
    unittest.main(verbosity=2)
