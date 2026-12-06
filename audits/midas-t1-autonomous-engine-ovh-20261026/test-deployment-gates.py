"""Deterministic refusal tests for the autonomous-engine deployment ACK."""
import datetime as dt
import importlib.util
from pathlib import Path
import unittest

path = Path(__file__).with_name("deploy-autonomous-engine.py")
spec = importlib.util.spec_from_file_location("deployment", path)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def valid_ack():
    return {"status": "AUTHORIZED_COORDINATED_WINDOW", "identity": "Matiss Dornier",
            "proposal_sha256": module.PROPOSAL_SHA256,
            "window_start_utc": "2026-10-26T18:30:00+00:00",
            "window_end_utc": "2026-10-26T19:15:00+00:00",
            "candidate": module.CANDIDATE, "candidate_image": module.CANDIDATE_IMAGE,
            "rollback": module.ROLLBACK, "rollback_image": module.ROLLBACK_IMAGE,
            "services": module.TARGETS, "migrations": "verify_exact_four_no_replay"}


class DeploymentGateTests(unittest.TestCase):
    now = dt.datetime(2026, 10, 26, 18, 35, tzinfo=dt.timezone.utc)

    def reject(self, reason, **changes):
        ack = valid_ack()
        ack.update(changes)
        with self.assertRaisesRegex(RuntimeError, "^" + reason + "$"):
            module.validate_ack(ack, self.now)

    def test_valid(self):
        module.validate_ack(valid_ack(), self.now)

    def test_refusals(self):
        cases = [("ACK_IDENTITY_MISMATCH", {"identity": "unknown"}),
                 ("ACK_PROPOSAL_MISMATCH", {"proposal_sha256": "0" * 64}),
                 ("ACK_CANDIDATE_MISMATCH", {"candidate_image": "sha256:" + "0" * 64}),
                 ("ACK_ROLLBACK_MISMATCH", {"rollback": "wrong"}),
                 ("ACK_SCOPE_MISMATCH", {"services": ["app"]}),
                 ("ACK_SCOPE_MISMATCH", {"migrations": "apply"})]
        for reason, changes in cases:
            with self.subTest(reason=reason):
                self.reject(reason, **changes)

    def test_before_and_after_window_refused(self):
        for now in (dt.datetime(2026, 10, 26, 18, 29, tzinfo=dt.timezone.utc),
                    dt.datetime(2026, 10, 26, 19, 0, tzinfo=dt.timezone.utc)):
            with self.assertRaisesRegex(RuntimeError, "^WINDOW_INVALID$"):
                module.validate_ack(valid_ack(), now)

    def test_vault_only_requires_persisted_guard(self):
        module.validate_vault_baseline({
            "MIDAS_IMAGE_TAG": module.ROLLBACK,
            "LIVE_TRADING_ENABLED": "false",
        })
        with self.assertRaisesRegex(RuntimeError, "^RUNTIME_GUARD_CHANGED$"):
            module.validate_vault_baseline({
                "MIDAS_IMAGE_TAG": module.ROLLBACK,
                "LIVE_TRADING_ENABLED": "true",
            })

    def test_reconciliation_log_contract(self):
        self.assertTrue(module.reconciliation_ok(
            '{"component":"midas-live-worker","ok":true,"status":200,"liveTradingEnabled":false}\n'))
        self.assertFalse(module.reconciliation_ok(
            '{"component":"midas-live-worker","ok":false,"status":500,"liveTradingEnabled":false}\n'))
        self.assertFalse(module.reconciliation_ok(
            '{"component":"midas-live-worker","ok":true,"status":200,"liveTradingEnabled":true}\n'))
        self.assertFalse(module.reconciliation_ok("not-json\n"))

    def test_fractional_heartbeat_age_is_bounded(self):
        self.assertEqual(module.parse_heartbeat_age("123.75"), 123.75)
        for value in ("nan", "inf", "-1", "60000.01"):
            with self.subTest(value=value), self.assertRaisesRegex(RuntimeError, "^LIVE_HEARTBEAT_STALE$"):
                module.parse_heartbeat_age(value)


if __name__ == "__main__":
    unittest.main(verbosity=2)
