#!/usr/bin/env python3
import importlib.util
import math
from pathlib import Path
import unittest

path = Path(__file__).with_name("demo-cycle.py")
spec = importlib.util.spec_from_file_location("demo_cycle", path)
cycle = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cycle)


class DemoCycleTests(unittest.TestCase):
    def setUp(self):
        self.spec = {"tickSize": 0.01, "point": 0.01, "contractSize": 1,
                     "stopsLevel": 2, "freezeLevel": 1}
        self.quote = {"bid": 100.00, "ask": 100.02}

    def test_levels_are_on_grid_and_bounded(self):
        stop, take, loss = cycle.build_levels(self.spec, self.quote, 0.01, 25, "open")
        self.assertTrue(math.isclose(stop / 0.01, round(stop / 0.01)))
        self.assertTrue(math.isclose(take / 0.01, round(take / 0.01)))
        self.assertLessEqual(loss, 25)
        self.assertLess(stop, self.quote["bid"])
        self.assertGreater(take, self.quote["ask"])

    def test_stop_risk_is_fail_closed(self):
        with self.assertRaisesRegex(ValueError, "STOP_RISK_LIMIT"):
            cycle.build_levels({**self.spec, "contractSize": 100000}, self.quote, 1, 1, "open")

    def test_non_finite_data_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "NUMERIC_CONTRACT"):
            cycle.build_levels(self.spec, {**self.quote, "ask": float("nan")}, 0.01, 25)

    def test_only_exact_done_response_passes(self):
        cycle.assert_trade_success({"numericCode": 10009, "stringCode": "TRADE_RETCODE_DONE"})
        for payload in ({"numericCode": 10008, "stringCode": "TRADE_RETCODE_PLACED"},
                        {"numericCode": 10009, "stringCode": "TRADE_RETCODE_REJECT"}, {}):
            with self.assertRaisesRegex(ValueError, "TRADE_NOT_DONE"):
                cycle.assert_trade_success(payload)

    def test_position_identity_is_exact(self):
        with self.assertRaisesRegex(ValueError, "TRADE_POSITION_MISMATCH"):
            cycle.assert_trade_success({"numericCode": 10009, "stringCode": "TRADE_RETCODE_DONE",
                                        "positionId": "other"}, "expected")

    def test_safe_reason_never_leaks_arbitrary_text(self):
        self.assertEqual(cycle.safe_reason(RuntimeError("token=secret")), "DEMO_CYCLE_FAILED")
        self.assertEqual(cycle.safe_reason(ValueError("QUOTE_STALE")), "QUOTE_STALE")

    def test_demo_config_is_exact_and_mt5_only(self):
        raw = (b"METAAPI_DEMO_ACCOUNT_ID=demo-account\nMETAAPI_DEMO_REGION=new-york\n"
               b"METAAPI_DEMO_TOKEN=a.b.c\nMETAAPI_DEMO_LOGIN=1234\n"
               b"METAAPI_DEMO_SERVER=Vantage-Demo\nMETAAPI_DEMO_PLATFORM=mt5\n")
        self.assertEqual(cycle.parse_demo(raw)["METAAPI_DEMO_PLATFORM"], "mt5")
        with self.assertRaisesRegex(ValueError, "DEMO_CONFIG_INVALID"):
            cycle.parse_demo(raw.replace(b"mt5", b"mt4"))

    def test_price_comparison_is_tick_bounded(self):
        self.assertTrue(cycle.same_price(1.01, 1.014, 0.01))
        self.assertFalse(cycle.same_price(1.01, 1.02, 0.01))

    def test_emergency_stop_cannot_be_bypassed(self):
        cycle.assert_execution_switch(False)
        with self.assertRaisesRegex(ValueError, "USER_EMERGENCY_STOP_ACTIVE"):
            cycle.assert_execution_switch(True)

    def test_known_admissible_catalog_candidate_is_in_scope(self):
        self.assertIn("ETHUSD", cycle.SYMBOLS)

    def test_old_mutation_path_cannot_bypass_global_halt(self):
        client = object.__new__(cycle.DemoQualificationClient)
        with self.assertRaisesRegex(ValueError, "ACCOUNT_SCOPED_RUNTIME_REQUIRED"):
            client.trade({"actionType": "POSITION_CLOSE_ID", "positionId": "demo-only", "clientId": "test-only"})
        with self.assertRaisesRegex(ValueError, "ACCOUNT_SCOPED_RUNTIME_REQUIRED"):
            client.request("/trade", {}, mutation=True, gate=False)


if __name__ == "__main__":
    unittest.main()
