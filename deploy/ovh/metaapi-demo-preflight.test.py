"""Synthetic tokens only; every provider request is replaced by a fixture."""
import base64
import importlib.util
import json
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location(
    "demo_preflight", Path(__file__).with_name("metaapi-demo-preflight.py"))
demo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(demo)


def synthetic_token(account="demo-fixture", roles=None):
    claims = {"accessRules": [{"id": "metaapi-rest-api", "resources": [f"account:fixture:{account}"],
                              "roles": roles or ["reader", "writer"],
                              "methods": sorted(demo.maintenance.METHODS)}]}
    parts = [base64.urlsafe_b64encode(json.dumps(v).encode()).decode().rstrip("=")
             for v in [{"alg": "RS512"}, claims]]
    return ".".join([*parts, "synthetic-signature"])


class DemoIsolationTests(unittest.TestCase):
    def setUp(self):
        self.production = {**demo.maintenance.GUARDS,
                           "METAAPI_ACCOUNT_ID": "real-fixture", "METAAPI_TOKEN": "production-fixture"}
        self.config = {"METAAPI_DEMO_ACCOUNT_ID": "demo-fixture", "METAAPI_DEMO_TOKEN": synthetic_token(),
                       "METAAPI_DEMO_REGION": "london", "METAAPI_DEMO_LOGIN": "123456",
                       "METAAPI_DEMO_SERVER": "Vantage-Demo-Fixture", "METAAPI_DEMO_PLATFORM": "mt5"}
        self.account = {"type": "ACCOUNT_TRADE_MODE_DEMO", "platform": "mt5", "broker": "Vantage",
                        "login": 123456, "server": "Vantage-Demo-Fixture",
                        "tradeAllowed": True, "investorMode": False}
        self.positions = []
        self.orders = []
        self.calls = []

    def read(self, env, token, path):
        self.assertEqual(env, {"METAAPI_ACCOUNT_ID": "demo-fixture", "METAAPI_REGION": "london"})
        self.assertEqual(token, self.config["METAAPI_DEMO_TOKEN"])
        self.assertIn(path, ("/account-information", "/positions", "/orders"))
        self.calls.append(path)
        return {"/account-information": self.account, "/positions": self.positions, "/orders": self.orders}[path]

    def test_only_distinct_demo_read_and_no_secret_in_report(self):
        result = demo.inspect_demo(self.production, self.config, self.read)
        self.assertEqual(result["status"], "PASS_DEMO_IDENTITY_ONLY")
        self.assertEqual(result["platform"], "mt5")
        self.assertEqual(self.calls, ["/account-information", "/positions", "/orders"])
        for key, value in self.config.items():
            if key != "METAAPI_DEMO_PLATFORM":
                self.assertNotIn(value, json.dumps(result))

    def test_real_account_refused_before_request(self):
        self.config["METAAPI_DEMO_ACCOUNT_ID"] = "real-fixture"
        with self.assertRaisesRegex(ValueError, "DEMO_ACCOUNT_MUST_DIFFER"):
            demo.inspect_demo(self.production, self.config, self.read)
        self.assertEqual(self.calls, [])

    def test_shared_token_refused_before_request(self):
        self.config["METAAPI_DEMO_TOKEN"] = self.production["METAAPI_TOKEN"]
        with self.assertRaisesRegex(ValueError, "DEMO_CREDENTIAL_MUST_DIFFER"):
            demo.inspect_demo(self.production, self.config, self.read)
        self.assertEqual(self.calls, [])

    def test_scope_mismatch_refused_before_request(self):
        self.config["METAAPI_DEMO_TOKEN"] = synthetic_token("real-fixture")
        with self.assertRaisesRegex(ValueError, "ACCOUNT_SCOPE_MISMATCH"):
            demo.inspect_demo(self.production, self.config, self.read)
        self.assertEqual(self.calls, [])

    def test_reader_token_refused_before_request(self):
        self.config["METAAPI_DEMO_TOKEN"] = synthetic_token(roles=["reader"])
        with self.assertRaisesRegex(ValueError, "REST_WRITER_ROLE_MISSING"):
            demo.inspect_demo(self.production, self.config, self.read)
        self.assertEqual(self.calls, [])

    def test_active_production_refused_before_request(self):
        self.production["LIVE_TRADING_ENABLED"] = "true"
        with self.assertRaisesRegex(ValueError, "PRODUCTION_GUARDS_REQUIRED"):
            demo.inspect_demo(self.production, self.config, self.read)
        self.assertEqual(self.calls, [])

    def test_effective_runtime_guards_need_not_be_duplicated_in_vault(self):
        production = {"LIVE_TRADING_ENABLED": "false",
                      "METAAPI_ACCOUNT_ID": "real-fixture",
                      "METAAPI_TOKEN": "production-fixture"}
        result = demo.inspect_demo(production, self.config, self.read)
        self.assertEqual(result["status"], "PASS_DEMO_IDENTITY_ONLY")

    def test_real_contest_or_missing_type_never_reaches_order_reads(self):
        for kind in ["ACCOUNT_TRADE_MODE_REAL", "ACCOUNT_TRADE_MODE_CONTEST", None]:
            with self.subTest(kind=kind):
                self.calls.clear()
                self.account["type"] = kind
                with self.assertRaisesRegex(ValueError, "DEMO_TYPE_REQUIRED"):
                    demo.inspect_demo(self.production, self.config, self.read)
                self.assertEqual(self.calls, ["/account-information"])

    def test_terminal_identity_must_match(self):
        for field, value in [("login", 999), ("server", "unexpected")]:
            with self.subTest(field=field):
                previous = self.account[field]
                self.account[field] = value
                with self.assertRaisesRegex(ValueError, "DEMO_TERMINAL_IDENTITY_MISMATCH"):
                    demo.inspect_demo(self.production, self.config, self.read)
                self.account[field] = previous

    def test_platform_is_explicit_and_must_match(self):
        for configured, observed in [("mt4", "mt5"), ("mt5", "mt4")]:
            with self.subTest(configured=configured, observed=observed):
                self.config["METAAPI_DEMO_PLATFORM"] = configured
                self.account["platform"] = observed
                with self.assertRaisesRegex(ValueError, "DEMO_VANTAGE_PLATFORM_REQUIRED"):
                    demo.inspect_demo(self.production, self.config, self.read)
        self.config["METAAPI_DEMO_PLATFORM"] = "mt5"
        self.account["platform"] = "mt5"

    def test_readonly_or_unknown_investor_access_fails(self):
        for field, value in [("tradeAllowed", False), ("investorMode", True), ("investorMode", None)]:
            with self.subTest(field=field):
                previous = self.account[field]
                self.account[field] = value
                with self.assertRaisesRegex(ValueError, "DEMO_TRADING_ACCESS_UNCONFIRMED"):
                    demo.inspect_demo(self.production, self.config, self.read)
                self.account[field] = previous

    def test_existing_positions_or_orders_are_not_closed_or_deleted(self):
        for attr in ["positions", "orders"]:
            setattr(self, attr, [{"fixture": True}])
            with self.assertRaisesRegex(ValueError, "DEMO_ACCOUNT_NOT_EMPTY"):
                demo.inspect_demo(self.production, self.config, self.read)
            setattr(self, attr, [])

    def test_malformed_state_fails(self):
        self.orders = None
        with self.assertRaisesRegex(ValueError, "DEMO_STATE_RESPONSE_INVALID"):
            demo.inspect_demo(self.production, self.config, self.read)

    def test_strict_config_and_no_production_fallback(self):
        raw = "\n".join(f"{k}={v}" for k, v in self.config.items()).encode()
        self.assertEqual(demo.parse_demo(raw), self.config)
        for bad in [b"", raw + b"\nMETAAPI_TOKEN=wrong", raw + b"\nMETAAPI_DEMO_REGION=london",
                    raw.replace(b"demo-fixture\n", b"../production\n"),
                    raw.replace(b"METAAPI_DEMO_PLATFORM=mt5", b"METAAPI_DEMO_PLATFORM=ctrader")]:
            with self.subTest(length=len(bad)):
                with self.assertRaises(ValueError):
                    demo.parse_demo(bad)


if __name__ == "__main__":
    unittest.main()
