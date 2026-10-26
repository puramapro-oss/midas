"""Regression checks for the bounded MIDAS backup harness."""
from pathlib import Path
import ast
import unittest


BASE = Path(__file__).resolve().parent
BACKUP = (BASE / "backup.py").read_text()
WRAPPER = (BASE / "run-backup.py").read_text()


class BackupHarnessTests(unittest.TestCase):
    def test_sources_compile(self):
        ast.parse(BACKUP)
        ast.parse(WRAPPER)

    def test_exact_current_images_are_pinned(self):
        expected = {
            "f630067fcbf7a4e51aa8a111da992094e26216e5":
                "sha256:a348a758059fd5825c6bc58ca87981372a515cd29b74afb04ceb710f0c1ca91f",
            "9ed34672d001ad424bf6f2f8dc76597b778902b2":
                "sha256:8001ce748b9cd99aaffb1c111402db086168ca788f587bba30d5073a759a6f96",
            "5cad23907f92c1321b2aedb5781a5c4fb79f830f":
                "sha256:3226cbfff30847c18d5fff3305ea0e1f537bfe333c1e4b5c8ffd832875b06e16",
        }
        for tag, digest in expected.items():
            self.assertIn(tag, BACKUP)
            self.assertIn(digest, BACKUP)
        self.assertNotIn("813580358398ad2aea348d655d3ad9e9401e8010", BACKUP)
        self.assertNotIn("sha256:e1a3692d273bf3c9e71f6c27ed872e37ac217c612453d62f3eb39b8d2fa0f5c2", BACKUP)

    def test_preflight_is_explicit_and_backup_free(self):
        tree = ast.parse(BACKUP)
        modes = [node for node in ast.walk(tree) if isinstance(node, ast.Compare)
                 and ast.unparse(node.left) == "mode"]
        self.assertTrue(modes)
        self.assertIn('parser.add_argument("--preflight"', WRAPPER)
        self.assertIn('mode = "preflight" if args.preflight else "backup"', WRAPPER)
        self.assertIn('"backup_created": False', BACKUP)
        preflight = BACKUP.split('if mode == "preflight":', 1)[1].split(
            'subprocess.run(["bash", str(ops / "backup-production.sh")]', 1)[0]
        self.assertIn("financial_before == financial_after", preflight)
        self.assertIn("containers_before == subprocess.check_output", preflight)

    def test_vault_and_financial_guards_fail_closed(self):
        self.assertNotIn("runtime/.env", BACKUP)
        self.assertNotIn("vault.read", BACKUP)
        for guard in ("LIVE_TRADING_ENABLED", "NIYAMA_LIVE_EXECUTION", "MIDAS_D2_DECISION"):
            self.assertIn(guard, BACKUP)
        self.assertIn('json.loads(financial_before)["halt"] is True', BACKUP)
        self.assertIn('ON_ERROR_STOP=1', BACKUP)


if __name__ == "__main__":
    unittest.main()
