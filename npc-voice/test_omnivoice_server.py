import http.client
import base64
import io
import json
import runpy
from pathlib import Path
import tempfile
import threading
import types
import unittest
from unittest.mock import patch
import wave

import omnivoice_server as voice


class Engine:
    def __init__(self):
        self.started = threading.Event()
        self.release = threading.Event()
        self.block = False
        self.calls = []

    def synthesize(self, code, text, speed, voice_design=None, voice_reference=None):
        if voice_reference is not None:
            self.calls.append((code, text, speed, voice_reference))
            return voice.wav_bytes([0], 24000)
        self.calls.append((code, text, speed) if voice_design is None else (code, text, speed, voice_design))
        self.started.set()
        if self.block:
            self.release.wait(3)
        return voice.wav_bytes([0, 0.5, -1], 24000)


class HttpTests(unittest.TestCase):
    def setUp(self):
        self.engine = Engine()
        self.service = voice.Service(self.engine)
        self.marker = patch.object(voice, "gpu_busy", return_value=False)
        self.marker.start()
        self.server = voice.ThreadingHTTPServer(("127.0.0.1", 0), voice.handler_for(self.service))
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.engine.release.set()
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.marker.stop()

    def request(self, method, path, payload=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=3)
        conn.request(method, path, body=payload, headers=headers or {})
        res = conn.getresponse()
        data = res.read()
        self.response_headers = dict(res.getheaders())
        conn.close()
        return res.status, data

    def post(self, data):
        return self.request("POST", "/tts", json.dumps(data).encode())

    def test_ready_and_wav(self):
        status, body = self.request("GET", "/health")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), {"tts": True, "backend": "omnivoice", "ttsState": "ready", "gpu": True})
        status, body = self.post({"npcCode": "seohyun", "text": "안녕", "speed": 1.2, "pitch": 1.3})
        self.assertEqual(status, 200)
        with wave.open(io.BytesIO(body)) as audio:
            self.assertEqual((audio.getnchannels(), audio.getsampwidth(), audio.getframerate(), audio.getnframes()), (1, 2, 24000, 3))
        self.assertEqual(self.engine.calls, [("seohyun", "안녕", 1.2)])

    def test_voice_design_validation_and_ack(self):
        design = {"gender": "female", "age": "middle_aged", "tone": "very_low", "style": "whisper", "speed": 0.5, "seed": 2147483647}
        body = {"npcCode": "seohyun", "text": "hello", "voiceDesign": design}
        self.assertEqual(self.post(body)[0], 200)
        self.assertEqual(self.response_headers.get("X-NPC-Voice-Design-Applied"), "true")
        self.assertEqual(self.engine.calls[-1][3], design)
        self.assertEqual(self.post({"npcCode": "seohyun", "text": "hello"})[0], 200)
        self.assertNotIn("X-NPC-Voice-Design-Applied", self.response_headers)
        for key, value in [("gender", "other"), ("age", "adult"), ("tone", "medium"), ("style", "normal, whisper"), ("speed", True), ("speed", float("nan")), ("speed", 2.01), ("speed", 0.49), ("seed", True), ("seed", -1), ("seed", 2147483648), ("seed", 1.0), ("instruct", "male"), ("path", "x")]:
            with self.subTest(key=key, value=value):
                self.assertEqual(self.post({**body, "voiceDesign": {**design, key: value}})[0], 400)
        for invalid in (None, {}, {key: value for key, value in design.items() if key != "seed"}):
            self.assertEqual(self.post({**body, "voiceDesign": invalid})[0], 400)

    def test_all_sixteen_ai_npcs_and_rangi_are_supported(self):
        expected = {"seohyun", "yujin", "dohyun", "woojoo", "seoa", "jinuk", "actor", "catchball", "chicken", "claw", "fish", "fruit", "garden", "gunner", "locks", "parade", "rangi"}
        self.assertEqual(set(voice.PROFILES), expected)
        for code in expected:
            with self.subTest(code=code):
                self.assertEqual(self.post({"npcCode": code, "text": "안녕"})[0], 200)

    def test_invalid_requests(self):
        for body in ({"npcCode": "unknown", "text": "x"}, {"npcCode": "seohyun", "text": "x", "path": "a"}, {"npcCode": "seohyun", "text": ""}, {"npcCode": "seohyun", "text": "x" * 161}, {"npcCode": "seohyun", "text": "x", "speed": True}, {"npcCode": "seohyun", "text": "x", "pitch": 1.5}):
            with self.subTest(body=body):
                self.assertEqual(self.post(body)[0], 400)
        self.assertEqual(self.request("POST", "/tts", b"x", {"Content-Length": str(voice.MAX_BODY + 1)})[0], 400)
        self.assertEqual(self.request("POST", "/tts", b"{")[0], 400)
        self.assertFalse(self.engine.calls)

    def test_reference_validation_and_ack(self):
        raw = voice.wav_bytes([0, 0.5], 24000)
        reference = {"audio": base64.b64encode(raw).decode(), "text": "정확한 대사"}
        body = {"npcCode": "seohyun", "text": "안녕", "speed": 1.4, "voiceReference": reference}
        self.assertEqual(self.post(body)[0], 200)
        self.assertEqual(self.response_headers.get("X-NPC-Voice-Reference-Applied"), "true")
        self.assertEqual(self.engine.calls[-1], ("seohyun", "안녕", 1.4, (raw, "정확한 대사")))
        self.assertEqual(self.post({"npcCode": "seohyun", "text": "안녕"})[0], 200)
        self.assertNotIn("X-NPC-Voice-Reference-Applied", self.response_headers)
        invalid = [None, {}, {**reference, "text": " "}, {**reference, "text": "가" * 81},
                   {**reference, "audio": "!!!"}, {**reference, "audio": base64.b64encode(raw[:-1]).decode()},
                   {**reference, "audio": base64.b64encode(voice.wav_bytes([0], 16000)).decode()},
                   {**reference, "extra": 1}]
        for value in invalid:
            with self.subTest(value=str(value)[:100]):
                self.assertEqual(self.post({**body, "voiceReference": value})[0], 400)
        self.assertEqual(self.post({**body, "voiceDesign": {}})[0], 400)

    def test_reference_duration_and_size_boundaries(self):
        def request_for(frames):
            raw = voice.wav_bytes([0] * frames, 24000)
            return {"npcCode": "seohyun", "text": "안녕", "voiceReference": {
                "audio": base64.b64encode(raw).decode(), "text": "가" * 80}}
        self.assertEqual(self.post(request_for(240000))[0], 200)
        self.assertEqual(self.post(request_for(240001))[0], 400)

    def test_busy_health_and_unavailable(self):
        self.engine.block = True
        result = []
        thread = threading.Thread(target=lambda: result.append(self.post({"npcCode": "seohyun", "text": "hello"})))
        thread.start()
        self.assertTrue(self.engine.started.wait(2))
        self.assertEqual(self.post({"npcCode": "seohyun", "text": "again"})[0], 503)
        status, health = self.request("GET", "/health")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(health)["ttsState"], "busy")
        self.assertFalse(json.loads(health)["tts"])
        self.engine.release.set()
        thread.join(3)
        self.assertEqual(result[0][0], 200)
        self.service.state = "failed"
        self.assertEqual(self.post({"npcCode": "seohyun", "text": "x"})[0], 503)
        self.assertFalse(json.loads(self.request("GET", "/health")[1])["tts"])
        with patch.object(voice, "gpu_busy", return_value=True):
            self.service.state = "ready"
            self.assertEqual(self.post({"npcCode": "seohyun", "text": "x"})[0], 503)
            self.assertEqual(json.loads(self.request("GET", "/health")[1])["ttsState"], "busy")


class StartupTests(unittest.TestCase):
    def test_reference_prompt_cache_is_bounded_and_keyed_by_audio_and_text(self):
        class Context:
            def __enter__(self): return self
            def __exit__(self, *args): pass
        class Tensor:
            def unsqueeze(self, axis): return self
        class Audio:
            def reshape(self, size): return [0]
        class Model:
            sampling_rate = 24000
            def __init__(self): self.prompts = []
            def create_voice_clone_prompt(self, **kwargs):
                self.prompts.append(kwargs)
                return len(self.prompts)
            def generate(self, **kwargs): return [Audio()]
        engine = voice.OmniEngine.__new__(voice.OmniEngine)
        engine.torch = types.SimpleNamespace(inference_mode=Context, manual_seed=lambda seed: None,
                                             tensor=lambda values, dtype: Tensor(), float32="float32")
        engine.model = Model()
        engine.prompts = {}
        engine.reference_prompts = voice.OrderedDict()
        raw = voice.wav_bytes([0, 0.5], 24000)
        for transcript in ["가", "가", *[str(i) for i in range(12)]]:
            engine.synthesize("seohyun", "안녕", 1.0, voice_reference=(raw, transcript))
        self.assertEqual(len(engine.model.prompts), 13)
        self.assertEqual(len(engine.reference_prompts), 12)
        self.assertEqual(engine.model.prompts[0]["ref_text"], "가")
        self.assertEqual(engine.model.prompts[0]["ref_audio"][1], 24000)
        engine.synthesize("seohyun", "안녕", 1.0, voice_reference=(raw, "가"))
        self.assertEqual(len(engine.model.prompts), 14)

    def test_service_and_relay_default_listeners_can_coexist(self):
        relay = runpy.run_path(str(Path(__file__).resolve().parents[1] / "npc-relay" / "relay.py"))
        self.assertNotEqual(voice.PORT, relay["LOCK_PORT"])
        lock = relay["single_instance"](relay["LOCK_PORT"])
        self.assertIsNotNone(lock, "default relay lock must be available for startup verification")
        try:
            server = voice.ThreadingHTTPServer(("127.0.0.1", voice.PORT), voice.handler_for(voice.Service()))
            server.server_close()
        finally:
            lock.close()

    def test_model_adapter(self):
        class Audio:
            def reshape(self, size):
                self.size = size
                return [0.0, 0.5]

        class Model:
            sampling_rate = 24000

            def __init__(self):
                self.calls = []
                self.clone_calls = []

            def create_voice_clone_prompt(self, **kwargs):
                self.clone_calls.append(kwargs)
                return "cached-prompt"

            def generate(self, **kwargs):
                self.calls.append(kwargs)
                return [Audio()]

        class Context:
            def __enter__(self):
                return self
            def __exit__(self, *args):
                pass

        model = Model()
        loaded = []
        seeds = []
        fake_torch = types.SimpleNamespace(cuda=types.SimpleNamespace(is_available=lambda: True), float16="float16", inference_mode=Context, manual_seed=seeds.append)
        fake_omni = types.SimpleNamespace(OmniVoice=types.SimpleNamespace(from_pretrained=lambda *args, **kwargs: loaded.append((args, kwargs)) or model))
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "voice.wav").write_bytes(b"wave")
            registry = root / "refs.json"
            registry.write_text(json.dumps({"rangi": {"audio": "voice.wav", "ref_text": "hello"}}), encoding="utf-8")
            env = {"NPC_OMNI_EXCLUSIVE_GPU": "1", "NPC_OMNI_MODEL": tmp, "NPC_OMNI_REFERENCES": str(registry)}
            with patch.dict(voice.os.environ, env), patch.dict("sys.modules", {"torch": fake_torch, "omnivoice": fake_omni}), patch.object(voice, "gpu_busy", return_value=False):
                engine = voice.OmniEngine()
                wav = engine.synthesize("rangi", "hello", 1.5)
                engine.synthesize("rangi", "again", 0.8)
                design = {"gender": "male", "age": "middle_aged", "tone": "very_high", "style": "whisper", "speed": 2.0, "seed": 42}
                engine.synthesize("yujin", "custom", 0.8, design)
        self.assertEqual(loaded[0][1], {"device_map": "cuda", "dtype": "float16", "local_files_only": True})
        self.assertEqual(len(model.clone_calls), 1)
        self.assertEqual(model.calls[0]["instruct"], voice.PROFILES["seohyun"])
        self.assertEqual(model.calls[1], {"text": "hello", "language": "ko", "speed": 1.5, "num_step": 16, "voice_clone_prompt": "cached-prompt"})
        self.assertEqual(model.calls[-1], {"text": "custom", "language": "ko", "speed": 2.0, "num_step": 16, "instruct": voice.voice_instruction("yujin", design)})
        self.assertEqual(model.calls[-1]["instruct"], "male, middle-aged, very high pitch, whisper")
        self.assertEqual(seeds[-1], 42)
        for key, values in voice.DESIGN_TAGS.items():
            self.assertTrue(all(tag in {"", "male", "female", "child", "teenager", "young adult", "middle-aged", "elderly", "very low pitch", "low pitch", "moderate pitch", "high pitch", "very high pitch", "whisper"} for tag in values.values()))
        with wave.open(io.BytesIO(wav)) as result:
            self.assertEqual(result.getframerate(), 24000)

    def test_profiles_have_supported_controls_and_stable_distinct_seeds(self):
        self.assertEqual(list(voice.SEEDS.values()), list(range(101, 118)))
        self.assertEqual(set(voice.PROFILES), set(voice.DEFAULT_DESIGNS))
        supported = {tag for values in voice.DESIGN_TAGS.values() for tag in values.values() if tag}
        for profile in voice.PROFILES.values():
            self.assertTrue(set(profile.split(", ")) <= supported)
        self.assertIn("middle-aged", voice.PROFILES["chicken"])
        self.assertIn("elderly", voice.PROFILES["claw"])
        self.assertIn("very high pitch", voice.PROFILES["parade"])
        self.assertEqual(voice.PROFILES["rangi"], "male, young adult, low pitch")

    def test_load_failure_and_exclusive_gate(self):
        service = voice.Service()
        service.load(lambda: (_ for _ in ()).throw(RuntimeError()))
        self.assertEqual(service.state, "failed")
        with patch.dict(voice.os.environ, {"NPC_OMNI_EXCLUSIVE_GPU": "0"}):
            with self.assertRaises(RuntimeError):
                voice.OmniEngine()

    def test_reference_registry(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "voice.wav").write_bytes(b"wave")
            registry = root / "refs.json"
            registry.write_text(json.dumps({"rangi": {"audio": "voice.wav", "ref_text": "안녕"}}), encoding="utf-8")
            self.assertEqual(voice.references(registry)["rangi"][1], "안녕")
            for data in ({"other": {"audio": "voice.wav", "ref_text": "x"}}, {"seohyun": {"audio": "../escape.wav", "ref_text": "x"}}, {"seohyun": {"audio": "voice.wav", "ref_text": ""}}):
                registry.write_text(json.dumps(data), encoding="utf-8")
                with self.assertRaises((ValueError, OSError)):
                    voice.references(registry)


if __name__ == "__main__":
    unittest.main()
