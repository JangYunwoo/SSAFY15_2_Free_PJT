"""릴레이 단위 테스트 (표준 라이브러리만): python -m unittest discover -s npc-relay

네트워크 · GPU 없이 모델 고르기(NPC_RELAY_MODEL)와 서버에 알리는 상태만 본다 (설계 server-scale-and-admin C-4).
"""
from __future__ import annotations

import logging
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import relay  # noqa: E402

logging.disable(logging.CRITICAL)

Q4 = "hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q4_K_M"
Q3 = "hf.co/DevQuasar/kakaocorp.kanana-1.5-8b-instruct-2505-GGUF:Q3_K_M"
BASE = {"NPC_RELAY_SERVER": "http://127.0.0.1:1", "WORKER_CREDENTIALS": "w:s"}


def make(**env: str) -> relay.Relay:
    r = relay.Relay({**BASE, **env})
    r.gpu = (float("inf"), {})  # nvidia-smi 안 부름
    return r


class PickModelTest(unittest.TestCase):
    def test_server_name_without_override(self):
        r = make()
        self.assertEqual(r.pick_model({"model": Q4, "modelFamily": "kanana-1.5-8b"}), Q4)
        self.assertEqual(r.status()["model"], Q4)

    def test_override_same_family(self):
        r = make(NPC_RELAY_MODEL=Q3)
        self.assertEqual(r.status()["model"], Q3, "대답 전에도 쓸 판을 알린다")
        self.assertEqual(r.pick_model({"model": Q4, "modelFamily": "kanana-1.5-8b"}), Q3)
        self.assertEqual(r.status()["model"], Q3)

    def test_override_ignored_for_other_family(self):
        r = make(NPC_RELAY_MODEL=Q3)
        self.assertEqual(r.pick_model({"model": "qwen3:8b", "modelFamily": "qwen3"}), "qwen3:8b")
        self.assertEqual(r.status()["model"], "qwen3:8b")

    def test_override_used_with_old_server(self):
        r = make(NPC_RELAY_MODEL=Q3)
        self.assertEqual(r.pick_model({"model": Q4}), Q3)  # modelFamily 를 안 보내는 예전 서버

    def test_no_model_before_first_job(self):
        self.assertNotIn("model", make().status())

    def test_env_key_read(self):
        self.assertIn("NPC_RELAY_MODEL", relay.KEYS)


if __name__ == "__main__":
    unittest.main()


class ResilienceTest(unittest.TestCase):
    """5단계: 서버가 꺼지면 점점 길게 기다리고 복구되면 처음으로 · 한 PC 에 릴레이 하나만"""

    def test_backoff_doubles_up_to_cap_and_resets(self):
        b = relay.Backoff(5, 60)
        self.assertEqual([b.next() for _ in range(6)], [5, 10, 20, 40, 60, 60])
        b.reset()
        self.assertEqual(b.next(), 5)

    def test_single_instance_port(self):
        first = relay.single_instance(0)  # 0: 아무 빈 포트 (테스트끼리 겹치지 않게)
        self.assertIsNotNone(first)
        port = first.getsockname()[1]
        try:
            self.assertIsNone(relay.single_instance(port), "같은 포트로 두 번째 릴레이는 못 뜬다")
        finally:
            first.close()
        again = relay.single_instance(port)
        self.assertIsNotNone(again, "앞 릴레이가 꺼지면 다시 뜬다")
        again.close()

