"""relay_launch.py · provision_secret.py 단위 시험 (python -m unittest)."""
from __future__ import annotations

import importlib.util
import os
import stat
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEPLOY = HERE.parent
SECRET = "A" * 24 + "b" * 24 + "_-9"


def load(name: str):
    spec = importlib.util.spec_from_file_location(name, DEPLOY / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


launch = load("relay_launch")
provision = load("provision_secret")


class RelayEnvTest(unittest.TestCase):
    def test_backend_url_drops_api_suffix(self):
        self.assertEqual(launch.server_from_backend_url("https://k15b206.p.ssafy.io/api"), "https://k15b206.p.ssafy.io")
        self.assertEqual(launch.server_from_backend_url("https://host/api/"), "https://host")
        self.assertEqual(launch.server_from_backend_url("http://127.0.0.1:8080"), "http://127.0.0.1:8080")

    def test_backend_url_must_be_http(self):
        with self.assertRaises(ValueError):
            launch.server_from_backend_url("ftp://host/api")
        with self.assertRaises(ValueError):
            launch.server_from_backend_url("")

    def test_relay_env_uses_worker_credential_and_seat_only(self):
        env = launch.relay_env({"WORKER_ID": "runpod-car-20261113", "BACKEND_URL": "https://h/api"},
                               {"WORKER_SECRET": SECRET}, {})
        self.assertEqual(env["WORKER_CREDENTIALS"], f"runpod-car-20261113:{SECRET}")
        self.assertEqual(env["NPC_RELAY_SEAT_ONLY"], "true")
        self.assertEqual(env["NPC_RELAY_SERVER"], "https://h")
        self.assertEqual(env["NPC_RELAY_NAME"], "runpod-car")

    def test_relay_env_requires_id_and_secret(self):
        with self.assertRaises(ValueError):
            launch.relay_env({"BACKEND_URL": "https://h/api"}, {"WORKER_SECRET": SECRET}, {})
        with self.assertRaises(ValueError):
            launch.relay_env({"WORKER_ID": "x", "BACKEND_URL": "https://h/api"}, {}, {})

    def test_read_env_file_strips_quotes_and_comments(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "a.env"
            path.write_text('# c\nWORKER_ID="abc"\nEMPTY=\nX=1=2\n', encoding="utf-8")
            self.assertEqual(launch.read_env_file(path), {"WORKER_ID": "abc", "EMPTY": "", "X": "1=2"})
            self.assertEqual(launch.read_env_file(Path(d) / "missing"), {})

    def test_readiness_state_only_true_when_server_accepted(self):
        calls = []

        class FakeRelay:
            def seat_readiness(self, ready):
                calls.append(ready)
                return self.accept

        with tempfile.TemporaryDirectory() as d:
            state = Path(d) / "seat-ready"
            launch.record_readiness(FakeRelay, state)
            relay = FakeRelay()
            relay.accept = True
            self.assertTrue(relay.seat_readiness(True))
            self.assertTrue(state.read_text().split()[1] == "true")
            relay.accept = False  # 서버가 거절 (401 · 네트워크)
            self.assertFalse(relay.seat_readiness(True))
            self.assertEqual(state.read_text().split()[1], "false")
            relay.accept = True
            relay.seat_readiness(False)  # 준비 철회는 성공해도 false
            self.assertEqual(state.read_text().split()[1], "false")
            self.assertEqual(calls, [True, True, False])


class ProvisionSecretTest(unittest.TestCase):
    def test_env_secret_wins(self):
        self.assertEqual(provision.choose_secret({"WORKER_SECRET": SECRET}, []), SECRET)

    def test_exported_secret_used_when_env_missing(self):
        self.assertEqual(provision.choose_secret({}, [f'export WORKER_SECRET="{SECRET}"\n']), SECRET)

    def test_missing_or_malformed_secret_rejected(self):
        for env, lines in [({}, []), ({"WORKER_SECRET": "short"}, []), ({}, ['export WORKER_SECRET="bad value"\n']),
                           ({}, [f'export WORKER_SECRET="{SECRET}"\n'] * 2)]:
            with self.assertRaises(ValueError):
                provision.choose_secret(env, lines)

    @unittest.skipIf(sys.platform == "win32", "POSIX 권한")
    def test_write_secret_mode_600_and_main_hides_value(self):
        with tempfile.TemporaryDirectory() as d:
            target = provision.write_secret(Path(d) / "cfg", SECRET)
            self.assertEqual(stat.S_IMODE(target.stat().st_mode), 0o600)
            self.assertEqual(stat.S_IMODE(target.parent.stat().st_mode), 0o700)
            self.assertEqual(target.read_text(), f"WORKER_SECRET={SECRET}\n")

    def test_main_fails_without_secret(self):
        with tempfile.TemporaryDirectory() as d:
            saved = dict(os.environ)
            try:
                os.environ.pop("WORKER_SECRET", None)
                os.environ["SEOULISLAND_SECRET_DIR"] = str(Path(d) / "cfg")
                os.environ["SEOULISLAND_RP_ENVIRONMENT"] = str(Path(d) / "none")
                self.assertEqual(provision.main(), 2)
                self.assertFalse((Path(d) / "cfg" / "worker.env").exists())
            finally:
                os.environ.clear()
                os.environ.update(saved)


if __name__ == "__main__":
    unittest.main()
