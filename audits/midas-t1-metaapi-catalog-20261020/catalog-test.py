import datetime as dt
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

audit = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("rotation", audit.parents[1] / "deploy/ovh/metaapi-token-maintenance.py")
rotation = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rotation)
spec = importlib.util.spec_from_file_location("catalog", audit / "catalog-probe.py")
catalog = importlib.util.module_from_spec(spec)
catalog.rotation = rotation
spec.loader.exec_module(catalog)


class CatalogTests(unittest.TestCase):
    def setUp(self):
        self.spec = {"symbol": "TESTUSD", "contractSize": 1, "minVolume": 1, "maxVolume": 10,
            "volumeStep": 1, "profitCurrency": "USD", "tickSize": .01, "freezeLevel": 0, "stopsLevel": 0,
            "point": .01, "tradeMode": "SYMBOL_TRADE_MODE_FULL",
            "allowedOrderTypes": ["SYMBOL_ORDER_MARKET", "SYMBOL_ORDER_SL", "SYMBOL_ORDER_TP"]}
        self.quote = {"symbol": "TESTUSD", "bid": 49.99, "ask": 50,
                      "time": dt.datetime.now(dt.timezone.utc).isoformat()}
        self.risk = {"max_order_notional": 100, "max_data_age_ms": 5000,
                     "max_spread_bps": 25, "max_slippage_bps": 20}
        self.env = {"MIDAS_VANTAGE_RISK_" + k.upper(): str(v) for k, v in self.risk.items()}

    def review(self):
        return catalog.market_review(self.spec, self.quote, self.env, self.risk)

    def test_compatible_snapshot_is_not_execution_proof(self):
        row = self.review()
        self.assertTrue(row["market_sample_pass"])
        self.assertFalse(row["demo_execution_tested"])
        self.assertFalse(row["broker_execution_verified"])

    def test_notional_is_not_margin(self):
        self.spec["contractSize"] = 100
        self.assertIn("notional_within_limit", self.review()["market_blockers"])

    def test_spread_cannot_bypass_limit(self):
        self.quote["bid"] = 40
        self.assertIn("spread_within_limit", self.review()["market_blockers"])

    def test_old_quote_blocked(self):
        self.quote["time"] = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(seconds=6)).isoformat()
        self.assertIn("fresh", self.review()["market_blockers"])

    def test_future_quote_blocked(self):
        self.quote["time"] = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(seconds=5)).isoformat()
        self.assertIn("fresh", self.review()["market_blockers"])

    def test_currency_boundary(self):
        self.spec["profitCurrency"] = "EUR"
        self.assertFalse(self.review()["market_sample_pass"])

    def test_missing_stops_blocked(self):
        self.spec["allowedOrderTypes"].remove("SYMBOL_ORDER_SL")
        self.assertIn("sl_tp_declared_supported", self.review()["market_blockers"])

    def test_min_volume_must_be_on_grid(self):
        self.spec["minVolume"] = .15
        self.spec["volumeStep"] = .1
        self.assertIn("volume_grid_valid", self.review()["market_blockers"])

    def test_public_projection_removes_arbitrary_data(self):
        self.spec.update({"token": "FAKE-SECRET", "description": "malicious text"})
        self.assertNotIn("FAKE-SECRET", str(catalog.safe_spec(self.spec, "TESTUSD")))
        self.assertNotIn("description", catalog.safe_spec(self.spec, "TESTUSD"))

    def test_transport_cannot_trade_or_select_unknown_symbol(self):
        client = catalog.CatalogReadOnly({"METAAPI_ACCOUNT_ID": "fake-account", "METAAPI_REGION": "new-york"}, "fake")
        with patch("urllib.request.build_opener") as network:
            for operation, symbol, body in [("trade", None, {}), ("specification", "NOT-CATALOG", None),
                                            ("account", None, {"actionType": "ORDER_TYPE_BUY"})]:
                with self.assertRaises(ValueError):
                    client.read(operation, symbol, body)
            network.assert_not_called()

    def test_quota_budget_fail_closed(self):
        client = catalog.CatalogReadOnly({"METAAPI_ACCOUNT_ID": "fake-account", "METAAPI_REGION": "new-york"}, "fake")
        client.credits = 17000
        with patch("urllib.request.build_opener") as network:
            with self.assertRaisesRegex(ValueError, "CATALOG_CREDIT_BUDGET"):
                client.read("account")
            network.assert_not_called()

    def test_catalog_retains_broker_punctuation_without_authorizing_trading(self):
        import io
        from contextlib import redirect_stdout
        from unittest.mock import MagicMock
        import json
        client = catalog.CatalogReadOnly({"METAAPI_ACCOUNT_ID": "fake-account", "METAAPI_REGION": "new-york"}, "fake")
        response = MagicMock()
        response.status = 200
        response.read.return_value = json.dumps(["FRA40+", "S&P500", "EURUSD"]).encode()
        with patch("urllib.request.build_opener") as network, redirect_stdout(io.StringIO()):
            network.return_value.open.return_value.__enter__.return_value = response
            self.assertEqual(client.read("catalog"), ["FRA40+", "S&P500", "EURUSD"])
        self.spec["symbol"] = self.quote["symbol"] = "FRA40+"
        self.assertIn("midas_symbol_compatible", self.review()["market_blockers"])


if __name__ == "__main__":
    unittest.main()
