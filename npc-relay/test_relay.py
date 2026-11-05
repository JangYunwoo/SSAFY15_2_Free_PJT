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


class ReconnectTest(unittest.TestCase):
    def test_proxy_html_response_retries_then_processes_next_job(self):
        import json
        from unittest.mock import patch

        r = make()
        r.kinds = lambda lane: ["chat"]
        responses = [
            json.JSONDecodeError("Not JSON", "<html>502 Bad Gateway</html>", 0),
            (200, {"jobId": "reconnected", "kind": "chat"}),
            (200, {}),
            KeyboardInterrupt(),
        ]
        with patch.object(relay, "post", side_effect=responses) as post, \
                patch.object(relay.time, "sleep") as sleep, \
                patch.object(r, "chat", return_value={"content": "hello"}):
            with self.assertRaises(KeyboardInterrupt):
                r.loop("chat", 0)
        sleep.assert_called_once_with(relay.RETRY_SECONDS)
        self.assertTrue(post.call_args_list[2].args[0].endswith("/reconnected/complete"))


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


class VoiceRoutingTest(unittest.TestCase):
    def test_default_and_split_health(self):
        from unittest.mock import patch
        r = make()
        self.assertEqual(r.tts_url, r.voice)
        with patch.object(relay, "get_json", return_value={"stt": True, "tts": False}) as get:
            self.assertEqual(r.kinds("voice"), ["stt"])
            self.assertEqual(get.call_count, 1)
        r = make(NPC_RELAY_TTS="http://gpu:8792/")
        with patch.object(relay, "get_json", side_effect=[{"stt": True, "tts": False}, {"tts": True}]):
            self.assertEqual(r.kinds("voice"), ["stt", "tts"])
        r.ready.clear()
        with patch.object(relay, "get_json", side_effect=[None, {"tts": True}]):
            self.assertEqual(r.kinds("voice"), ["tts"])

    def test_tts_payload_and_wav_validation(self):
        from unittest.mock import patch
        import json
        r = make(NPC_RELAY_TTS="http://gpu:8792")
        wav = b"RIFF" + bytes(4) + b"WAVE" + bytes(8)
        with patch.object(relay, "request", return_value=(200, wav)) as request:
            self.assertEqual(r.tts({"npcCode": "rangi", "text": "hello"})["audio"], relay.base64.b64encode(wav).decode())
            self.assertEqual(request.call_args.args[0], "http://gpu:8792/tts")
            self.assertEqual(json.loads(request.call_args.args[1])["npcCode"], "rangi")
        with patch.object(relay, "request", return_value=(503, b"")):
            self.assertEqual(r.tts({"text": "hello"}), {"unavailable": True})
        with patch.object(relay, "request", return_value=(200, b"{}")):
            with self.assertRaises(RuntimeError):
                r.tts({"text": "hello"})

    def test_custom_design_requires_ack(self):
        from unittest.mock import patch
        import json
        r = make()
        wav = b"RIFF" + bytes(4) + b"WAVE" + bytes(8)
        design = {"gender": "male", "age": "child", "tone": "high", "style": "normal", "speed": 1, "seed": 0}
        with patch.object(relay, "request", return_value=(200, wav)) as request:
            self.assertEqual(r.tts({"text": "hello", "voiceDesign": design}), {"audio": relay.base64.b64encode(wav).decode(), "voiceDesignApplied": True})
            self.assertEqual(json.loads(request.call_args.args[1])["voiceDesign"], design)
            self.assertEqual(request.call_args.kwargs["expected_header"], ("X-NPC-Voice-Design-Applied", "true"))
        with patch.object(relay, "request", return_value=(503, b"")):
            self.assertEqual(r.tts({"text": "hello", "voiceDesign": design}), {"unavailable": True})
        with patch("urllib.request.urlopen") as open_url:
            response = open_url.return_value.__enter__.return_value
            response.status = 200
            response.read.return_value = wav
            for header in ({}, {"X-NPC-Voice-Design-Applied": "false"}):
                response.headers = header
                self.assertEqual(r.tts({"text": "hello", "voiceDesign": design}), {"unavailable": True})
            response.headers = {"X-NPC-Voice-Design-Applied": "true"}
            self.assertTrue(r.tts({"text": "hello", "voiceDesign": design})["voiceDesignApplied"])
            response.headers = {}
            self.assertNotIn("voiceDesignApplied", r.tts({"text": "hello"}))

    def test_reference_requires_ack_and_falls_back_for_old_worker(self):
        from unittest.mock import patch
        import json
        r = make()
        wav = b"RIFF" + bytes(4) + b"WAVE" + bytes(8)
        reference = {"audio": "encoded", "text": "안녕"}
        with patch("urllib.request.urlopen") as open_url:
            response = open_url.return_value.__enter__.return_value
            response.status = 200
            response.read.return_value = wav
            response.headers = {}
            self.assertEqual(r.tts({"text": "hello", "voiceReference": reference}), {"unavailable": True})
            response.headers = {"X-NPC-Voice-Reference-Applied": "true"}
            self.assertTrue(r.tts({"text": "hello", "speed": 1.4, "voiceReference": reference})["voiceReferenceApplied"])
            body = json.loads(open_url.call_args.args[0].data)
            self.assertEqual((body["voiceReference"], body["speed"]), (reference, 1.4))
        with patch.object(relay, "request", return_value=(400, b"")):
            self.assertEqual(r.tts({"text": "hello", "voiceReference": reference}), {"unavailable": True})
        with patch.object(relay, "request") as request:
            self.assertEqual(r.tts({"text": "hello", "voiceReference": reference, "voiceDesign": {}}), {"unavailable": True})
            request.assert_not_called()

    def test_prebake_forwards_the_selected_npc_code(self):
        import json
        import runpy
        from unittest.mock import patch
        prebake = runpy.run_path(str(pathlib.Path(__file__).resolve().parents[1] / "tools" / "npc-voice-prebake.py"))
        with patch("urllib.request.urlopen") as open_url:
            open_url.return_value.__enter__.return_value.read.return_value = b"wav"
            self.assertEqual(prebake["tts"]("seohyun", "hello", 1.05, 1.1), b"wav")
        payload = json.loads(open_url.call_args.args[0].data)
        self.assertEqual(payload, {"npcCode": "seohyun", "text": "hello", "speed": 1.05, "pitch": 1.1})

    def test_busy_filters_tts_and_rechecks_after_claim(self):
        from unittest.mock import patch
        r = make(NPC_RELAY_TTS="http://gpu:8792")
        r.kinds = lambda lane: ["stt", "tts"]
        calls = []
        def post(url, body, headers, timeout):
            calls.append((url, body))
            if len(calls) == 1:
                return 200, {"jobId": "one", "kind": "tts"}
            if len(calls) == 2:
                return 200, {}
            raise KeyboardInterrupt()
        with patch.object(relay, "gpu_busy", return_value=True), patch.object(relay, "post", side_effect=post):
            with self.assertRaises(KeyboardInterrupt):
                r.loop("voice", 0)
        self.assertEqual(calls[0][1]["kinds"], ["stt"])
        self.assertTrue(calls[1][0].endswith("/one/fail"))
        self.assertEqual(calls[1][1], {"error": "GpuBusy"})
    def test_gpu_becomes_busy_after_claim(self):
        from unittest.mock import patch
        r = make(NPC_RELAY_TTS="http://gpu:8792")
        r.kinds = lambda lane: ["stt", "tts"]
        calls = []
        def post(url, body, headers, timeout):
            calls.append((url, body))
            if len(calls) == 1:
                return 200, {"jobId": "one", "kind": "tts"}
            if len(calls) == 2:
                return 200, {}
            raise KeyboardInterrupt()
        with patch.object(relay, "gpu_busy", side_effect=[False, True, False]), patch.object(relay, "post", side_effect=post):
            with self.assertRaises(KeyboardInterrupt):
                r.loop("voice", 0)
        self.assertEqual(calls[0][1]["kinds"], ["stt", "tts"])
        self.assertEqual(calls[1][1], {"error": "GpuBusy"})


class OmnivoiceCapabilityTest(unittest.TestCase):
    def test_health_advertises_only_supported_tts_backend(self):
        from unittest.mock import patch
        for health, expected in [
            ({"tts": True, "backend": "omnivoice"}, ["stt", "tts-omnivoice"]),
            ({"tts": True, "backend": "melotts"}, ["stt", "tts"]),
            ({"tts": True}, ["stt", "tts"]),
            ({"tts": False, "backend": "omnivoice"}, ["stt"]),
            ({}, ["stt"]),
        ]:
            for split in (False, True):
                with self.subTest(health=health, split=split):
                    r = make(**({"NPC_RELAY_TTS": "http://gpu:8792"} if split else {}))
                    responses = [{"stt": True}, health] if split else [{"stt": True, **health}]
                    with patch.object(relay, "get_json", side_effect=responses):
                        self.assertEqual(r.kinds("voice"), expected)

    def test_omni_loop_completes_design_only_with_service_ack_and_records_latency(self):
        from unittest.mock import patch
        wav = b"RIFF" + bytes(4) + b"WAVE" + bytes(8)
        design = {"gender": "female", "age": "young_adult", "tone": "high", "style": "normal", "speed": 1, "seed": 101}
        for acknowledged in (False, True):
            with self.subTest(acknowledged=acknowledged):
                r = make()
                r.kinds = lambda lane: ["tts-omnivoice"]
                calls = []
                def post(url, body, headers, timeout):
                    calls.append((url, body))
                    if len(calls) == 1:
                        return 200, {"jobId": "one", "kind": "tts-omnivoice", "npcCode": "seohyun", "text": "hello", "voiceDesign": design}
                    if len(calls) == 2:
                        return 200, {}
                    raise KeyboardInterrupt()
                with patch.object(relay, "gpu_busy", return_value=False), patch.object(relay, "post", side_effect=post), patch("urllib.request.urlopen") as open_url:
                    response = open_url.return_value.__enter__.return_value
                    response.status = 200
                    response.read.return_value = wav
                    response.headers = {"X-NPC-Voice-Design-Applied": "true"} if acknowledged else {}
                    with self.assertRaises(KeyboardInterrupt):
                        r.loop("voice", 0)
                self.assertTrue(calls[1][0].endswith("/one/complete"))
                self.assertEqual(calls[1][1], {"audio": relay.base64.b64encode(wav).decode(), "voiceDesignApplied": True} if acknowledged else {"unavailable": True})
                self.assertIn("voiceMs", r.status())
                self.assertEqual(calls[2][1]["status"]["voiceMs"], r.status()["voiceMs"])

    def test_omni_is_suspended_when_busy_on_shared_or_split_endpoint(self):
        from unittest.mock import patch
        for split in (False, True):
            for busy in ([True, True, False], [False, True, False]):
                with self.subTest(split=split, busy=busy):
                    r = make(**({"NPC_RELAY_TTS": "http://gpu:8792"} if split else {}))
                    r.kinds = lambda lane: ["stt", "tts-omnivoice"]
                    calls = []
                    def post(url, body, headers, timeout):
                        calls.append((url, body))
                        if len(calls) == 1:
                            return 200, {"jobId": "one", "kind": "tts-omnivoice"}
                        if len(calls) == 2:
                            return 200, {}
                        raise KeyboardInterrupt()
                    with patch.object(relay, "gpu_busy", side_effect=busy), patch.object(relay, "post", side_effect=post):
                        with self.assertRaises(KeyboardInterrupt):
                            r.loop("voice", 0)
                    self.assertEqual(calls[0][1]["kinds"], ["stt"] if busy[0] else ["stt", "tts-omnivoice"])
                    self.assertTrue(calls[1][0].endswith("/one/fail"))
                    self.assertEqual(calls[1][1], {"error": "GpuBusy"})

    def test_legacy_cpu_tts_continues_when_gpu_is_busy(self):
        from unittest.mock import patch
        r = make()
        r.kinds = lambda lane: ["stt", "tts"]
        calls = []
        def post(url, body, headers, timeout):
            calls.append((url, body))
            if len(calls) == 1:
                return 200, {"jobId": "one", "kind": "tts", "text": "hello"}
            if len(calls) == 2:
                return 200, {}
            raise KeyboardInterrupt()
        with patch.object(relay, "gpu_busy", return_value=True), patch.object(relay, "post", side_effect=post), patch.object(r, "tts", return_value={"audio": "wav"}):
            with self.assertRaises(KeyboardInterrupt):
                r.loop("voice", 0)
        self.assertEqual(calls[0][1]["kinds"], ["stt", "tts"])
        self.assertTrue(calls[1][0].endswith("/one/complete"))
