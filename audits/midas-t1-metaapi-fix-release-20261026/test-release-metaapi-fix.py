import importlib.util
from pathlib import Path
import unittest

PATH = Path(__file__).with_name("release-metaapi-fix.py")
SPEC = importlib.util.spec_from_file_location("release_metaapi_fix", PATH)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class ReleaseHarnessTests(unittest.TestCase):
    def test_exact_candidate_and_guards(self):
        self.assertEqual(MODULE.SOURCE, "3f228434053521755e6e9ec2cf4d225e4cfe2ae8")
        self.assertFalse(MODULE.AUTHORIZATION["live_trading_enabled"])
        self.assertEqual(MODULE.AUTHORIZATION["niyama_live_execution"], "DENIED")
        self.assertFalse(MODULE.AUTHORIZATION["orders_authorized"])

    def test_launcher_is_exact_and_compiles(self):
        source = MODULE.transformed_launcher("/opt/purama/apps/midas/backups/20261026T162500Z")
        compile(source, "<test-launcher>", "exec")
        self.assertIn(MODULE.CANDIDATE_IMAGE, source)
        self.assertIn(MODULE.ACTIVE_IMAGE, source)
        self.assertIn("PASS_DEPLOYMENT_METAAPI_FIX", source)
        self.assertIn("LIVE_TRADING_ENABLED", source)
        self.assertIn("NIYAMA_LIVE_EXECUTION", source)

    def test_four_migrations_are_verify_only(self):
        source = MODULE.transformed_launcher("/opt/purama/apps/midas/backups/20261026T162500Z")
        self.assertEqual(len(MODULE.MIGRATIONS), 4)
        self.assertNotIn("supabase migration up", source)
        self.assertIn('"migrations_replayed": 0', source)


if __name__ == "__main__":
    unittest.main(verbosity=2)
