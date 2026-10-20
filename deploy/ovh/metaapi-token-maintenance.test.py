"""Fictitious tokens only. No SSH, Docker, database or provider connection."""
import base64
import datetime as dt
import importlib.util
import json
import os
from pathlib import Path
import stat
import tempfile
import time
import unittest
from unittest.mock import patch
import urllib.error

spec = importlib.util.spec_from_file_location("rotation", Path(__file__).with_name("metaapi-token-maintenance.py"))
rotation = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rotation)


def fixture_token(account="fixture-account", roles=None, expires=None):
    header = {"alg": "RS512"}
    claims = {"exp": expires if expires is not None else time.time() + 3600,
              "accessRules": [{"id": "metaapi-rest-api", "roles": roles or ["reader", "writer"],
                               "methods": sorted(rotation.METHODS), "resources": [f"account:*:{account}"]}]}
    encoded = [base64.urlsafe_b64encode(json.dumps(v).encode()).decode().rstrip("=") for v in (header, claims)]
    return ".".join([*encoded, "fictitious-signature"])


class RotationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="midas-rotation-fixtures-")
        self.runtime = Path(self.temp.name)
        self.old = fixture_token(expires=time.time() + 2000)
        self.new = fixture_token(expires=time.time() + 4000)
        self.raw = (f"# keep exactly\r\nLIVE_TRADING_ENABLED=false\r\nMETAAPI_TOKEN={self.old}\r\n"
                    "METAAPI_ACCOUNT_ID=fixture-account\r\nMETAAPI_REGION=london\r\n"
                    "MIDAS_IMAGE_TAG=fixture-image\r\nMIDAS_VANTAGE_RISK_MAX_ORDER_NOTIONAL=100\r\n"
                    "MIDAS_VANTAGE_RISK_MAX_DATA_AGE_MS=5000\r\nMIDAS_VANTAGE_RISK_MAX_SPREAD_BPS=25\r\n"
                    "MIDAS_VANTAGE_RISK_MAX_SLIPPAGE_BPS=20\r\nUNCHANGED=fixture").encode()
        for path, value in ((self.runtime / ".env", self.raw), (self.runtime / "metaapi-token.secret", self.new.encode())):
            path.write_bytes(value)
            path.chmod(0o600)

    def tearDown(self):
        self.temp.cleanup()

    def test_account_scope_and_permissions(self):
        self.assertTrue(rotation.token_claims(self.new, "fixture-account", time.time())["account_scope_exact"])
        for token in (fixture_token(account="foreign-account"), fixture_token(account="*"),
                      fixture_token(roles=["reader"]), fixture_token(expires=1)):
            with self.subTest(kind=token != self.new):
                with self.assertRaises(ValueError):
                    rotation.token_claims(token, "fixture-account", time.time())

    def test_format_and_none_algorithm_refused(self):
        for token in ("not-a-token", self.new + "\n", self.new.replace(self.new.split(".")[0], "eyJhbGciOiJub25lIn0")):
            with self.assertRaises(ValueError):
                rotation.token_claims(token, "fixture-account", time.time())

    def test_private_read_rejects_symlink_hardlink_and_loose_mode(self):
        file = self.runtime / "metaapi-token.secret"
        link = self.runtime / "link"
        link.symlink_to(file)
        with self.assertRaises(OSError):
            rotation.private_read(link)
        file.chmod(0o644)
        with self.assertRaisesRegex(ValueError, "UNSAFE_PERMISSIONS"):
            rotation.private_read(file)
        file.chmod(0o600)
        hard = self.runtime / "hard"
        os.link(file, hard)
        with self.assertRaisesRegex(ValueError, "UNSAFE_FILE"):
            rotation.private_read(file)

    def test_bounded_read(self):
        with self.assertRaisesRegex(ValueError, "FILE_TOO_LARGE"):
            rotation.private_read(self.runtime / ".env", 20)

    def test_duplicate_key_and_live_guard_refused(self):
        for raw in (self.raw + b"\nMETAAPI_TOKEN=x", self.raw.replace(b"ENABLED=false", b"ENABLED=true")):
            with self.assertRaises(ValueError):
                rotation.parse_vault(raw)

    def test_rotation_preserves_old_token_and_every_other_byte(self):
        backup = rotation.install_candidate(self.runtime, self.raw, self.new.encode())
        self.assertEqual((backup / "previous-token.secret").read_text(), self.old)
        changed = (self.runtime / ".env").read_bytes()
        self.assertEqual(changed, self.raw.replace(self.old.encode(), self.new.encode()))
        for file in (backup / "previous-token.secret", backup / "receipt.json", self.runtime / ".env"):
            self.assertEqual(stat.S_IMODE(file.stat().st_mode), 0o600)
        self.assertEqual(stat.S_IMODE(backup.stat().st_mode), 0o700)
        self.assertNotIn(self.old, str(backup))
        self.assertNotIn(self.new, (backup / "receipt.json").read_text())

    def test_concurrent_vault_change_is_not_overwritten(self):
        altered = self.raw + b"\nCONCURRENT=fixture"
        (self.runtime / ".env").write_bytes(altered)
        with self.assertRaisesRegex(ValueError, "VAULT_CHANGED_CONCURRENTLY"):
            rotation.install_candidate(self.runtime, self.raw, self.new.encode())
        self.assertEqual((self.runtime / ".env").read_bytes(), altered)

    def test_changed_candidate_and_repeated_install_are_refused(self):
        with self.assertRaisesRegex(ValueError, "CANDIDATE_CHANGED"):
            rotation.install_candidate(self.runtime, self.raw, self.old.encode())
        rotation.install_candidate(self.runtime, self.raw, self.new.encode())
        with self.assertRaisesRegex(ValueError, "CANDIDATE_ALREADY_ACTIVE"):
            rotation.install_candidate(self.runtime, (self.runtime / ".env").read_bytes(), self.new.encode())

    def test_rollback_restores_only_the_token(self):
        backup = rotation.install_candidate(self.runtime, self.raw, self.new.encode())
        current = (self.runtime / ".env").read_bytes() + b"\nOTHER_CONFIG=keep"
        (self.runtime / ".env").write_bytes(current)
        rotation.rollback_token(self.runtime, backup)
        self.assertEqual((self.runtime / ".env").read_bytes(), self.raw + b"\nOTHER_CONFIG=keep")

    def test_rollback_rejects_another_active_token_or_foreign_path(self):
        backup = rotation.install_candidate(self.runtime, self.raw, self.new.encode())
        third = fixture_token(expires=time.time() + 8000)
        (self.runtime / ".env").write_bytes(rotation.replace_token(self.raw, third))
        with self.assertRaisesRegex(ValueError, "ROLLBACK_ACTIVE_TOKEN_CHANGED"):
            rotation.rollback_token(self.runtime, backup)
        with self.assertRaisesRegex(ValueError, "BACKUP_PATH"):
            rotation.rollback_token(self.runtime, self.runtime.parent)

    def test_atomic_failure_keeps_active_vault_and_private_backup(self):
        replace = os.replace
        def interrupted(source, target):
            if target == self.runtime / ".env":
                raise OSError("fictitious rename failure")
            return replace(source, target)
        with patch.object(rotation.os, "replace", interrupted):
            with self.assertRaises(OSError):
                rotation.install_candidate(self.runtime, self.raw, self.new.encode())
        self.assertEqual((self.runtime / ".env").read_bytes(), self.raw)
        backups = list(self.runtime.glob("metaapi-rotation-*/previous-token.secret"))
        self.assertEqual(len(backups), 1)
        self.assertEqual(backups[0].read_text(), self.old)

    def test_rollback_refuses_a_changed_broker_account(self):
        backup = rotation.install_candidate(self.runtime, self.raw, self.new.encode())
        current = (self.runtime / ".env").read_bytes().replace(
            b"METAAPI_ACCOUNT_ID=fixture-account", b"METAAPI_ACCOUNT_ID=foreign-account")
        (self.runtime / ".env").write_bytes(current)
        with self.assertRaisesRegex(ValueError, "ROLLBACK_ACCOUNT_CHANGED"):
            rotation.rollback_token(self.runtime, backup)
        self.assertEqual((self.runtime / ".env").read_bytes(), current)

    def test_failure_after_rename_restores_previous_vault(self):
        atomic = rotation.atomic_private
        failures = []
        def fail_after_rename(path, data):
            atomic(path, data)
            if path == self.runtime / ".env" and self.new.encode() in data and not failures:
                failures.append(True)
                raise OSError("fictitious directory fsync failure")
        with patch.object(rotation, "atomic_private", fail_after_rename):
            with self.assertRaises(OSError):
                rotation.install_candidate(self.runtime, self.raw, self.new.encode())
        self.assertEqual((self.runtime / ".env").read_bytes(), self.raw)

    def test_quote_arithmetic_overflow_fails_before_install(self):
        spec = {"symbol": "LTCUSD", "contractSize": 1e308, "minVolume": 1e308,
                "maxVolume": 1e308, "volumeStep": 1, "profitCurrency": "USD"}
        quote = {"symbol": "LTCUSD", "ask": 5, "bid": 4.99, "time": dt.datetime.now(dt.timezone.utc).isoformat()}
        risk = {"max_order_notional": 10, "max_data_age_ms": 5000, "max_spread_bps": 25, "max_slippage_bps": 20}
        with self.assertRaisesRegex(ValueError, "QUOTE_ARITHMETIC"):
            rotation.quote_review("LTCUSD", spec, quote, rotation.parse_vault(self.raw), risk, dt.datetime.now(dt.timezone.utc))

    def test_stopped_services_allow_guarded_vault_rollback_only(self):
        containers = [{"Config": {"Env": [f"{k}={v}" for k, v in rotation.GUARDS.items()]},
                       "State": {"Status": "exited"}} for _ in rotation.CONTAINERS]
        database = {"halt": True, "risk": {"emergency_stop": True}}
        env = {**rotation.parse_vault(self.raw), "MIDAS_PERSONAL_OWNER_ID": rotation.OWNER}
        with patch.object(rotation.subprocess, "check_output", side_effect=[json.dumps(containers), json.dumps(database)]):
            self.assertEqual(rotation.protected_runtime(env, require_running=False), database["risk"])
        with patch.object(rotation.subprocess, "check_output", return_value=json.dumps(containers)):
            with self.assertRaisesRegex(ValueError, "RUNTIME_UNAVAILABLE"):
                rotation.protected_runtime(env)

    def test_trade_and_mismatched_http_verbs_are_impossible(self):
        env = rotation.parse_vault(self.raw)
        for path, body in (("/trade", {}), ("/positions", {}), ("/calculate-margin", None)):
            with self.assertRaisesRegex(ValueError, "ENDPOINT_FORBIDDEN"):
                rotation.provider_call(env, self.new, path, body)

    def test_redirect_is_not_followed(self):
        self.assertIsNone(rotation.NoRedirect().redirect_request(None, None, 302, "", {}, "https://other.invalid"))

    def test_http_error_never_contains_provider_body_or_token(self):
        class FailingOpener:
            def open(self, *_args, **_kwargs):
                raise urllib.error.HTTPError("https://fixture.invalid", 403, "private data", {}, None)
        with patch.object(rotation.urllib.request, "build_opener", return_value=FailingOpener()):
            with self.assertRaisesRegex(ValueError, "^METAAPI_HTTP_403$"):
                rotation.provider_call(rotation.parse_vault(self.raw), self.new, "/account-information")

    def test_qualify_calls_margin_once_and_never_trade_or_updates_flags(self):
        calls = []
        def fake(env, token, path, body=None):
            calls.append((path, body))
            if path == "/account-information":
                return {"platform": "mt4", "server": "VantageMarkets-Live 6", "type": "ACCOUNT_TRADE_MODE_REAL",
                        "currency": "USD", "tradeAllowed": True, "investorMode": False, "login": "fixture-login", "freeMargin": 20}
            if path in ("/positions", "/orders"):
                return []
            if path == "/calculate-margin":
                return {"margin": 1}
            symbol = path.split("/")[2]
            if path.endswith("/specification"):
                return {"symbol": symbol, "contractSize": 1, "minVolume": 1, "maxVolume": 100, "volumeStep": 1,
                        "profitCurrency": "USD", "point": 0.001, "stopsLevel": 2,
                        "allowedOrderTypes": ["SYMBOL_ORDER_SL", "SYMBOL_ORDER_TP"]}
            return {"symbol": symbol, "bid": 5, "ask": 5.001, "time": dt.datetime.now(dt.timezone.utc).isoformat()}
        risk = {"max_order_notional": 10, "max_data_age_ms": 5000, "max_spread_bps": 25, "max_slippage_bps": 20}
        env = rotation.parse_vault(self.raw)
        report = rotation.qualify(env, self.new, risk, fake)
        self.assertEqual(sum(path == "/calculate-margin" for path, _ in calls), 1)
        self.assertFalse(any(path == "/trade" for path, _ in calls))
        self.assertEqual(report["trade_endpoint_calls"], 0)
        self.assertFalse(report["trading_permission_flag_changed"])
        self.assertNotIn(self.new, json.dumps(report))
        self.assertNotIn("fixture-login", json.dumps(report))
        self.assertTrue(all(row["limits"]["max_order_notional"] == 10 for row in report["symbols"]))


if __name__ == "__main__":
    unittest.main(verbosity=2)
