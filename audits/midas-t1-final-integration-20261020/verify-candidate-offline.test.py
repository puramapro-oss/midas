"""Fixture-only verifier tests. No Docker, provider, SSH or database calls."""
import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import patch

path = Path(__file__).with_name('verify-candidate-offline.py')
spec = importlib.util.spec_from_file_location('offline_verifier', path)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
A, B = 'a' * 40, 'b' * 40  # Fictitious identities used only inside these tests.
DIGEST = 'sha256:' + 'c' * 64


class OfflineVerifierTests(unittest.TestCase):
    def setUp(self):
        self.no_subprocess = patch.object(module.subprocess, 'run', side_effect=AssertionError('EXTERNAL_COMMAND_FORBIDDEN_IN_UNIT_TEST'))
        self.no_subprocess.start()
        self.addCleanup(self.no_subprocess.stop)

    def test_valid_preamble_has_no_implicit_candidate(self):
        candidate, baseline, receipt = module.preamble_values({'CANDIDATE': A, 'BASELINE': B})
        self.assertEqual((candidate, baseline), (A, B))
        self.assertEqual(receipt, module.ROOT / 'runtime/build-protection-aaaaaaa.json')

    def test_missing_invalid_or_equal_pins_rejected(self):
        for values in ({}, {'CANDIDATE': A}, {'CANDIDATE': A, 'BASELINE': A},
                       {'CANDIDATE': 'latest', 'BASELINE': B}, {'CANDIDATE': '../' + A, 'BASELINE': B}):
            with self.assertRaises(module.GateError):
                module.preamble_values(values)

    def test_receipt_path_must_remain_inside_midas_runtime(self):
        for value in ('relative.json', '/tmp/receipt.json', '/opt/purama/apps/midas/runtime/../other.json'):
            with self.assertRaises(module.GateError):
                module.preamble_values({'CANDIDATE': A, 'BASELINE': B, 'BUILD_RECEIPT_PATH': value})
        value = str(module.ROOT / 'runtime/build-final-proof.json')
        self.assertEqual(module.preamble_values({'CANDIDATE': A, 'BASELINE': B, 'BUILD_RECEIPT_PATH': value})[2], Path(value))

    def test_receipt_requires_exact_build_pins_and_digests(self):
        receipt = {'status': 'PASS_BUILD_ONLY', 'candidate': A, 'baseline': B, 'image': DIGEST, 'rollback_image': DIGEST}
        module.verify_receipt(receipt, A, B)
        for delta in ({'status': 'PASS'}, {'candidate': B}, {'baseline': A}, {'image': 'purama-midas:latest'}, {'rollback_image': None}):
            with self.assertRaises(module.GateError):
                module.verify_receipt(receipt | delta, A, B)

    def test_image_is_digest_pinned_and_nonroot_with_live_disabled(self):
        image = {'Id': DIGEST, 'Config': {'User': 'nextjs', 'Env': ['LIVE_TRADING_ENABLED=false'], 'Volumes': None}}
        self.assertTrue(module.verify_image(image, DIGEST)['live_false'])
        for config in ({'User': 'root'}, {'User': '0'}, {'Env': ['LIVE_TRADING_ENABLED=true']}, {'Env': []}, {'Volumes': {'/data': {}}}):
            with self.assertRaises(module.GateError):
                module.verify_image(image | {'Config': image['Config'] | config}, DIGEST)
        with self.assertRaises(module.GateError):
            module.verify_image(image, 'sha256:' + 'd' * 64)

    def test_smoke_starts_no_worker_and_keeps_missing_evidence_unknown(self):
        smoke = module.smoke_program({'/app/supervision-evaluators.mjs': 'e' * 64})
        self.assertIn("['--check', file]", smoke)
        self.assertNotIn("await import('/app/watchdog.mjs')", smoke)
        self.assertIn("incomplete.orders.status, 'unknown'", smoke)
        self.assertIn("incomplete.reconciliation.status, 'unknown'", smoke)
        self.assertIn('summary.fullQualification, false', smoke)
        self.assertIn("globalThis.fetch = () =>", smoke)
        self.assertIn('workersStarted: 0', smoke)

    def test_source_preserves_required_container_sandbox_and_no_deployment(self):
        text = path.read_text()
        for expected in ("'--pull', 'never'", "'--network', 'none'", "'--read-only'", "'--user', '1001:1001'", "'--cap-drop', 'ALL'", "'--no-healthcheck'", "'--security-opt', 'no-new-privileges'"):
            self.assertIn(expected, text)
        self.assertNotIn('urllib', text)
        self.assertNotIn("['up'", text)
        self.assertNotIn("['down'", text)
        self.assertIn("'deployment_ready': False", text)
        self.assertIn('LEDGER_AWARE_FALLBACK_NOT_QUALIFIED', text)

    def test_cleanup_targets_only_label_and_image_verified_smoke(self):
        text = path.read_text()
        guard = text.index("own.get('Image') == receipt['image']")
        label = text.index("get('midas.t1.offline-check') == smoke_name")
        remove = text.index("['docker', 'container', 'rm', '-f', own['Id']]")
        self.assertLess(guard, remove)
        self.assertLess(label, remove)
        self.assertNotIn('docker compose down', text)


if __name__ == '__main__':
    unittest.main(verbosity=2)
