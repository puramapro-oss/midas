"""Fixtures only: no provider, SSH or secret-store access."""
import base64
import importlib.util
import json
import os
from pathlib import Path
import stat
import tempfile
import unittest

spec = importlib.util.spec_from_file_location(
    "demo_stage", Path(__file__).with_name("metaapi-demo-stage.py"))
stage_module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stage_module)


def token(account="demo-fixture", resources=None, roles=None):
    claims = {"accessRules": [{"id": "metaapi-rest-api",
                               "resources": resources or [f"account:fixture:{account}"],
                               "roles": roles or ["reader", "writer"],
                               "methods": sorted(stage_module.maintenance.METHODS)}]}
    parts = [base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip("=")
             for value in ({"alg": "RS512"}, claims)]
    return ".".join([*parts, "synthetic-signature"])


class DemoStageTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.runtime = Path(self.temp.name)
        self.production_token = "production-fixture"
        self.production = ("LIVE_TRADING_ENABLED=false\nMIDAS_D2_DECISION=A\n"
                           "NIYAMA_LIVE_EXECUTION=DENIED\nMETAAPI_ACCOUNT_ID=real-fixture\n"
                           f"METAAPI_TOKEN={self.production_token}\n").encode()
        (self.runtime / ".env").write_bytes(self.production)
        os.chmod(self.runtime / ".env", 0o600)
        self.calls = []
        self.runtime_checks = []

    def tearDown(self):
        self.temp.cleanup()

    def accounts(self, _token):
        self.calls.append("provisioning")
        return [{"_id": "demo-fixture", "region": "london", "broker": "Vantage"}]

    def provider(self, env, provided_token, path):
        self.assertEqual(env, {"METAAPI_ACCOUNT_ID": "demo-fixture", "METAAPI_REGION": "london"})
        self.assertEqual(provided_token, token())
        self.calls.append(path)
        return {"/account-information": {"type": "ACCOUNT_TRADE_MODE_DEMO", "platform": "mt5",
                                         "broker": "Vantage", "login": 123456,
                                         "server": "VantageInternational-Demo",
                                         "tradeAllowed": True, "investorMode": False},
                "/positions": [], "/orders": []}[path]

    def runtime_check(self, production):
        self.runtime_checks.append(production["LIVE_TRADING_ENABLED"])
        return {"fixture": True}

    def test_separate_mt5_demo_is_deposited_once_without_production_change(self):
        report = stage_module.stage(self.runtime, token().encode(), self.accounts, self.provider,
                                    self.runtime_check)
        self.assertEqual(report["status"], "PASS_DEMO_CONFIG_STAGED")
        self.assertEqual(report["trade_endpoint_calls"], 0)
        self.assertEqual((self.runtime / ".env").read_bytes(), self.production)
        demo_path = self.runtime / stage_module.DEMO_FILE
        self.assertEqual(stat.S_IMODE(demo_path.stat().st_mode), 0o600)
        parsed = dict(line.split("=", 1) for line in demo_path.read_text().splitlines())
        self.assertEqual(parsed["METAAPI_DEMO_PLATFORM"], "mt5")
        self.assertEqual(parsed["METAAPI_DEMO_ACCOUNT_ID"], "demo-fixture")
        self.assertNotEqual(parsed["METAAPI_DEMO_TOKEN"], self.production_token)
        self.assertEqual(self.calls, ["provisioning", "/account-information", "/positions", "/orders"])
        self.assertEqual(self.runtime_checks, ["false"])
        self.assertNotIn(token(), json.dumps(report))

    def test_compose_only_guards_do_not_have_to_be_duplicated_in_vault(self):
        self.production = ("LIVE_TRADING_ENABLED=false\nMETAAPI_ACCOUNT_ID=real-fixture\n"
                           f"METAAPI_TOKEN={self.production_token}\n").encode()
        (self.runtime / ".env").write_bytes(self.production)
        report = stage_module.stage(self.runtime, token().encode(), self.accounts, self.provider,
                                    self.runtime_check)
        self.assertEqual(report["status"], "PASS_DEMO_CONFIG_STAGED")
        self.assertEqual(self.runtime_checks, ["false"])

    def test_runtime_guard_failure_precedes_token_and_provider_checks(self):
        def blocked(_production):
            raise ValueError("RUNTIME_GUARD")
        with self.assertRaisesRegex(ValueError, "RUNTIME_GUARD"):
            stage_module.stage(self.runtime, b"not-a-token", self.accounts, self.provider, blocked)
        self.assertEqual(self.calls, [])

    def test_identical_replay_is_idempotent_but_different_file_is_not_overwritten(self):
        first = stage_module.stage(self.runtime, token().encode(), self.accounts, self.provider,
                                   self.runtime_check)
        second = stage_module.stage(self.runtime, token().encode(), self.accounts, self.provider,
                                    self.runtime_check)
        self.assertEqual(first["deposit"], "STAGED")
        self.assertEqual(second["deposit"], "ALREADY_STAGED_IDENTICAL")
        (self.runtime / stage_module.DEMO_FILE).write_bytes(b"protected-existing\n")
        with self.assertRaisesRegex(ValueError, "DEMO_CONFIG_EXISTS_NO_OVERWRITE"):
            stage_module.stage(self.runtime, token().encode(), self.accounts, self.provider,
                               self.runtime_check)
        self.assertEqual((self.runtime / stage_module.DEMO_FILE).read_bytes(), b"protected-existing\n")

    def test_real_account_scope_fails_before_provider(self):
        with self.assertRaisesRegex(ValueError, "DEMO_ACCOUNT_MUST_DIFFER"):
            stage_module.stage(self.runtime, token("real-fixture").encode(), self.accounts,
                               self.provider, self.runtime_check)
        self.assertEqual(self.calls, [])

    def test_multi_account_wildcard_non_account_and_reader_only_scopes_fail(self):
        bad = [token(resources=["account:x:demo-fixture", "account:x:other-demo"]),
               token(resources=["account:x:*"]), token(resources=["user:x:user-fixture"]),
               token(roles=["reader"])]
        expected = ["EXACTLY_ONE_DEMO_ACCOUNT_REQUIRED", "ACCOUNT_SCOPE_NOT_EXCLUSIVE",
                    "ACCOUNT_SCOPE_NOT_EXCLUSIVE", "REST_WRITER_ROLE_MISSING"]
        for candidate, reason in zip(bad, expected):
            with self.subTest(reason=reason):
                with self.assertRaisesRegex(ValueError, reason):
                    stage_module.stage(self.runtime, candidate.encode(), self.accounts, self.provider,
                                       self.runtime_check)

    def test_non_demo_mt4_readonly_investor_open_state_and_hidden_account_fail(self):
        base = {"type": "ACCOUNT_TRADE_MODE_DEMO", "platform": "mt5", "broker": "Vantage",
                "login": 123456, "server": "VantageInternational-Demo",
                "tradeAllowed": True, "investorMode": False}
        cases = [("type", "ACCOUNT_TRADE_MODE_REAL", "DEMO_TYPE_REQUIRED"),
                 ("platform", "mt4", "DEMO_VANTAGE_MT5_REQUIRED"),
                 ("tradeAllowed", False, "DEMO_TRADING_ACCESS_UNCONFIRMED"),
                 ("investorMode", True, "DEMO_TRADING_ACCESS_UNCONFIRMED")]
        for field, value, reason in cases:
            def provider(_env, _token, path, field=field, value=value):
                return ({**base, field: value} if path == "/account-information" else [])
            with self.subTest(field=field):
                with self.assertRaisesRegex(ValueError, reason):
                    stage_module.stage(self.runtime, token().encode(), self.accounts, provider,
                                       self.runtime_check)
        with self.assertRaisesRegex(ValueError, "DEMO_NOT_VISIBLE_TO_TOKEN"):
            stage_module.stage(self.runtime, token().encode(), lambda _token: [], self.provider,
                               self.runtime_check)
        def open_state(_env, _token, path):
            return base if path == "/account-information" else ([{"fixture": True}] if path == "/positions" else [])
        with self.assertRaisesRegex(ValueError, "DEMO_ACCOUNT_NOT_EMPTY"):
            stage_module.stage(self.runtime, token().encode(), self.accounts, open_state,
                               self.runtime_check)


if __name__ == "__main__":
    unittest.main()
