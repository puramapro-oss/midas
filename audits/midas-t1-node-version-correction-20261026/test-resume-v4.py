"""Deterministic refusal tests for the V4 post-migration resume harness."""
import datetime as dt
import importlib.util
from pathlib import Path
import unittest

path = Path(__file__).with_name("deploy-resume-v4.py")
spec = importlib.util.spec_from_file_location("deploy_resume_v4", path)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def valid_ack():
    return {
        "status": "AUTHORIZED_COORDINATED_WINDOW",
        "proposal_sha256": module.PROPOSAL_SHA256,
        "window_start_utc": "2026-10-26T15:00:00+00:00",
        "window_end_utc": "2026-10-26T16:00:00+00:00",
        "candidate": module.CANDIDATE,
        "candidate_image": module.CANDIDATE_IMAGE,
        "rollback": module.ROLLBACK,
        "rollback_image": module.CURRENT_IMAGE,
        "services": module.TARGETS,
        "public_origin": module.PUBLIC_ORIGIN,
        "migrations": list(module.MIGRATIONS),
        "migration_hashes": list(module.MIGRATIONS.values()),
    }


class ResumeRefusals(unittest.TestCase):
    now = dt.datetime(2026, 10, 26, 15, 20, tzinfo=dt.timezone.utc)

    def rejects(self, reason, mutate):
        ack = valid_ack()
        mutate(ack)
        with self.assertRaisesRegex(RuntimeError, f"^{reason}$"):
            module.validate_ack(ack, self.now)

    def test_ack_refusals(self):
        cases = [
            ("ACK_PROPOSAL_MISMATCH", lambda a: a.update(proposal_sha256="0" * 64)),
            ("ACK_CANDIDATE_MISMATCH", lambda a: a.update(candidate_image="sha256:" + "0" * 64)),
            ("ACK_ROLLBACK_MISMATCH", lambda a: a.update(rollback="wrong")),
            ("ACK_SCOPE_MISMATCH", lambda a: a.update(services=["app"])),
            ("ACK_PUBLIC_ORIGIN_MISMATCH", lambda a: a.update(public_origin="https://midas.purama.ai")),
            ("ACK_MIGRATION_MISMATCH", lambda a: a["migration_hashes"].__setitem__(0, "0" * 64)),
        ]
        for reason, mutate in cases:
            with self.subTest(reason=reason):
                self.rejects(reason, mutate)

    def test_expired_window_refused(self):
        with self.assertRaisesRegex(RuntimeError, "^WINDOW_INVALID$"):
            module.validate_ack(valid_ack(), dt.datetime(2026, 10, 26, 15, 46, tzinfo=dt.timezone.utc))

    def test_stale_backup_refused(self):
        with self.assertRaisesRegex(RuntimeError, "^BACKUP_TOO_OLD$"):
            module.validate_backup_age("20261026T140009Z", dt.datetime(2026, 10, 26, 16, 1, tzinfo=dt.timezone.utc))

    def test_duplicate_migration_refused(self):
        name, checksum = next(iter(module.MIGRATIONS.items()))
        with self.assertRaisesRegex(RuntimeError, "^MIGRATION_DUPLICATE$"):
            module.validate_registry_rows(f"{name}|{checksum}|2")

    def test_runtime_refusals(self):
        env = ["NODE_VERSION=24.22.0", "LIVE_TRADING_ENABLED=false", "MIDAS_D2_DECISION=A",
               "NIYAMA_LIVE_EXECUTION=DENIED", "MIDAS_IMAGE_TAG=" + module.CURRENT,
               "MIDAS_DEPLOY_ROOT=/opt/purama/apps/midas/releases/" + module.CURRENT]
        states = [{"Name": "/" + name, "Image": module.CURRENT_IMAGE, "RestartCount": 0,
                   "State": {"Health": {"Status": "healthy"}},
                   "Config": {"Image": "purama-midas:" + module.CURRENT, "Env": list(env)}}
                  for name in module.NAMES]
        expected = {name: dict(item.split("=", 1) for item in env) for name in module.NAMES}
        module.validate_runtime_rows(states, module.CURRENT, expected)
        cases = [
            ("HEALTH_TIMEOUT", lambda rows: rows[0]["State"]["Health"].update(Status="unhealthy")),
            ("RUNTIME_IMAGE_ID_MISMATCH", lambda rows: rows[0].update(Image="sha256:" + "0" * 64)),
            ("RUNTIME_GUARD_CHANGED", lambda rows: rows[0]["Config"]["Env"].append("LIVE_TRADING_ENABLED=true")),
            ("NODE_VERSION_DRIFT", lambda rows: rows[0]["Config"]["Env"].append("NODE_VERSION=24.22.1")),
        ]
        import copy
        for reason, mutate in cases:
            rows = copy.deepcopy(states)
            mutate(rows)
            with self.subTest(reason=reason), self.assertRaisesRegex(RuntimeError, f"^{reason}$"):
                module.validate_runtime_rows(rows, module.CURRENT, expected)

    def test_maintenance_conflict(self):
        self.assertTrue(module.maintenance_conflict("docker", "docker compose up -d"))
        self.assertFalse(module.maintenance_conflict("docker", "docker ps"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
