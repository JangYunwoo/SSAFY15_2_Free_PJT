"""Loopback OmniVoice TTS. Set NPC_OMNI_EXCLUSIVE_GPU=1 and NPC_OMNI_MODEL.

Optional NPC_OMNI_REFERENCES names a JSON registry keyed by NPC code. Each value
contains relative "audio" and "ref_text" fields. Paths resolve within the registry
folder. The GPU must be reserved exclusively; the worker marker is not a lock.
"""
from __future__ import annotations

import io
import base64
import binascii
from collections import OrderedDict
import json
import math
import os
from pathlib import Path
import struct
import tempfile
import threading
import time
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DESIGN_TAGS = {
    "gender": {"male": "male", "female": "female"},
    "age": {"child": "child", "teenager": "teenager", "young_adult": "young adult", "middle_aged": "middle-aged", "elderly": "elderly"},
    "tone": {"very_low": "very low pitch", "low": "low pitch", "moderate": "moderate pitch", "high": "high pitch", "very_high": "very high pitch"},
    "style": {"normal": "", "whisper": "whisper"},
}
DEFAULT_DESIGNS = {
    "seohyun": {"gender": "female", "age": "young_adult", "tone": "high", "style": "normal"},
    "yujin": {"gender": "female", "age": "young_adult", "tone": "moderate", "style": "normal"},
    "dohyun": {"gender": "male", "age": "young_adult", "tone": "low", "style": "normal"},
    "woojoo": {"gender": "male", "age": "young_adult", "tone": "very_low", "style": "normal"},
    "seoa": {"gender": "female", "age": "young_adult", "tone": "moderate", "style": "normal"},
    "jinuk": {"gender": "male", "age": "young_adult", "tone": "low", "style": "normal"},
    "actor": {"gender": "female", "age": "young_adult", "tone": "high", "style": "normal"},
    "catchball": {"gender": "male", "age": "young_adult", "tone": "low", "style": "normal"},
    "chicken": {"gender": "male", "age": "middle_aged", "tone": "low", "style": "normal"},
    "claw": {"gender": "male", "age": "elderly", "tone": "low", "style": "normal"},
    "fish": {"gender": "male", "age": "young_adult", "tone": "low", "style": "normal"},
    "fruit": {"gender": "female", "age": "middle_aged", "tone": "moderate", "style": "normal"},
    "garden": {"gender": "female", "age": "young_adult", "tone": "moderate", "style": "normal"},
    "gunner": {"gender": "male", "age": "young_adult", "tone": "low", "style": "normal"},
    "locks": {"gender": "female", "age": "young_adult", "tone": "high", "style": "normal"},
    "parade": {"gender": "female", "age": "young_adult", "tone": "very_high", "style": "normal"},
    "rangi": {"gender": "male", "age": "young_adult", "tone": "low", "style": "normal"},
}
SEEDS = {code: 101 + index for index, code in enumerate(DEFAULT_DESIGNS)}


def voice_instruction(code, design=None):
    values = design or DEFAULT_DESIGNS[code]
    return ", ".join(tag for key, tags in DESIGN_TAGS.items() if (tag := tags[values[key]]))


PROFILES = {code: voice_instruction(code) for code in DEFAULT_DESIGNS}
MAX_REFERENCE_BYTES = 480044
MAX_BODY = 4 * ((MAX_REFERENCE_BYTES + 2) // 3) + 4096
PORT = 8794
MARKER = Path(tempfile.gettempdir()) / "seoulisland-gpu-busy"


def gpu_busy():
    try:
        return time.time() - MARKER.stat().st_mtime < 60
    except FileNotFoundError:
        return False
    except OSError:
        return True


def references(path):
    if not path:
        return {}
    registry = Path(path).resolve(strict=True)
    data = json.loads(registry.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not data or not set(data).issubset(PROFILES):
        raise ValueError("invalid reference registry")
    result = {}
    for code, entry in data.items():
        if not isinstance(entry, dict) or set(entry) != {"audio", "ref_text"}:
            raise ValueError("invalid reference entry")
        name, transcript = entry["audio"], entry["ref_text"]
        if not isinstance(name, str) or not name or Path(name).is_absolute() or not isinstance(transcript, str) or not transcript.strip():
            raise ValueError("invalid reference entry")
        audio = (registry.parent / name).resolve(strict=True)
        if not audio.is_relative_to(registry.parent) or not audio.is_file():
            raise ValueError("invalid reference path")
        result[code] = (str(audio), transcript)
    return result


def wav_bytes(samples, sample_rate):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as output:
        output.setnchannels(1)
        output.setsampwidth(2)
        output.setframerate(sample_rate)
        output.writeframes(b"".join(struct.pack("<h", max(-32768, min(32767, round(float(x) * 32767)))) for x in samples))
    return buf.getvalue()


class OmniEngine:
    def __init__(self):
        if os.environ.get("NPC_OMNI_EXCLUSIVE_GPU") != "1":
            raise RuntimeError("exclusive GPU acknowledgement required")
        if gpu_busy():
            raise RuntimeError("GPU worker busy")
        model_path = Path(os.environ.get("NPC_OMNI_MODEL", "")).resolve()
        if not os.environ.get("NPC_OMNI_MODEL") or not model_path.is_dir():
            raise RuntimeError("local model directory required")
        refs = references(os.environ.get("NPC_OMNI_REFERENCES"))
        os.environ["HF_HUB_OFFLINE"] = "1"
        os.environ["TRANSFORMERS_OFFLINE"] = "1"
        import torch
        from omnivoice import OmniVoice
        if not torch.cuda.is_available():
            raise RuntimeError("CUDA unavailable")
        self.torch = torch
        self.model = OmniVoice.from_pretrained(str(model_path), device_map="cuda", dtype=torch.float16, local_files_only=True)
        self.prompts = {}
        self.reference_prompts = OrderedDict()
        with torch.inference_mode():
            for code, (audio, transcript) in refs.items():
                self.prompts[code] = self.model.create_voice_clone_prompt(ref_audio=audio, ref_text=transcript)
            self.synthesize("seohyun", "준비됐어.", 1.0)

    def synthesize(self, code, text, speed, voice_design=None, voice_reference=None):
        with self.torch.inference_mode():
            self.torch.manual_seed(voice_design["seed"] if voice_design is not None else SEEDS[code])
            args = {"text": text, "language": "ko", "speed": voice_design["speed"] if voice_design is not None else speed, "num_step": 16}
            if voice_reference is not None:
                audio_bytes, transcript = voice_reference
                key = (audio_bytes, transcript)
                if key not in self.reference_prompts:
                    with wave.open(io.BytesIO(audio_bytes), "rb") as source:
                        pcm = source.readframes(source.getnframes())
                    samples = struct.unpack(f"<{len(pcm) // 2}h", pcm)
                    waveform = self.torch.tensor([sample / 32768.0 for sample in samples], dtype=self.torch.float32).unsqueeze(0)
                    self.reference_prompts[key] = self.model.create_voice_clone_prompt(ref_audio=(waveform, 24000), ref_text=transcript)
                    if len(self.reference_prompts) > 12:
                        self.reference_prompts.popitem(last=False)
                self.reference_prompts.move_to_end(key)
                args["voice_clone_prompt"] = self.reference_prompts[key]
            elif voice_design is not None:
                args["instruct"] = voice_instruction(code, voice_design)
            elif code in self.prompts:
                args["voice_clone_prompt"] = self.prompts[code]
            else:
                args["instruct"] = PROFILES[code]
            audio = self.model.generate(**args)[0]
            if hasattr(audio, "detach"):
                audio = audio.detach().cpu().numpy()
            return wav_bytes(audio.reshape(-1), int(self.model.sampling_rate))


class Service:
    def __init__(self, engine=None):
        self.engine = engine
        self.state = "ready" if engine else "loading"
        self.lock = threading.Lock()

    def load(self, factory=OmniEngine):
        try:
            self.engine = factory()
            self.state = "ready"
        except Exception as exc:
            self.state = "failed"
            print("OmniVoice startup failed:", type(exc).__name__, flush=True)

    def health(self):
        busy = gpu_busy() or self.lock.locked()
        return {"tts": self.state == "ready" and not busy, "backend": "omnivoice", "ttsState": "busy" if busy else self.state, "gpu": True}


def validate(data):
    if not isinstance(data, dict) or set(data) - {"npcCode", "text", "speed", "pitch", "voiceDesign", "voiceReference"}:
        raise ValueError()
    code, text = data.get("npcCode"), data.get("text")
    if not isinstance(code, str) or code not in PROFILES or not isinstance(text, str) or not text.strip() or len(text) > 160:
        raise ValueError()
    speed, pitch = data.get("speed", 1.0), data.get("pitch", 1.0)
    for value, lower, upper in ((speed, 0.5, 2.0), (pitch, 0.7, 1.4)):
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not lower <= value <= upper or not math.isfinite(value):
            raise ValueError()
    design = data.get("voiceDesign")
    if "voiceDesign" in data:
        if not isinstance(design, dict) or set(design) != set(DESIGN_TAGS) | {"speed", "seed"}:
            raise ValueError()
        for key, values in DESIGN_TAGS.items():
            if not isinstance(design[key], str) or design[key] not in values:
                raise ValueError()
        value = design["speed"]
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0.5 <= value <= 2.0 or not math.isfinite(value):
            raise ValueError()
        seed = design["seed"]
        if isinstance(seed, bool) or not isinstance(seed, int) or not 0 <= seed <= 2147483647:
            raise ValueError()
    reference = None
    if "voiceReference" in data:
        if "voiceDesign" in data:
            raise ValueError()
        entry = data["voiceReference"]
        if not isinstance(entry, dict) or set(entry) != {"audio", "text"}:
            raise ValueError()
        encoded, transcript = entry["audio"], entry["text"]
        if not isinstance(encoded, str) or len(encoded) > 4 * ((MAX_REFERENCE_BYTES + 2) // 3) or not isinstance(transcript, str) or not transcript.strip() or len(transcript) > 80:
            raise ValueError()
        try:
            audio = base64.b64decode(encoded, validate=True)
            if len(audio) > MAX_REFERENCE_BYTES or len(audio) < 46 or audio[:4] != b"RIFF" or audio[8:12] != b"WAVE" or struct.unpack_from("<I", audio, 4)[0] != len(audio) - 8:
                raise ValueError()
            with wave.open(io.BytesIO(audio), "rb") as source:
                if (source.getnchannels(), source.getsampwidth(), source.getframerate(), source.getcomptype()) != (1, 2, 24000, "NONE") or not 0 < source.getnframes() <= 240000:
                    raise ValueError()
                if len(source.readframes(source.getnframes())) != source.getnframes() * 2:
                    raise ValueError()
        except (binascii.Error, wave.Error, EOFError, UnicodeError, struct.error) as exc:
            raise ValueError() from exc
        reference = (audio, transcript)
    return code, text, speed, design, reference


def handler_for(service):
    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            super().setup()
            self.connection.settimeout(5)

        def log_message(self, format, *args):
            pass

        def respond(self, status, payload, content_type="application/json", design_applied=False, reference_applied=False):
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            if design_applied:
                self.send_header("X-NPC-Voice-Design-Applied", "true")
            if reference_applied:
                self.send_header("X-NPC-Voice-Reference-Applied", "true")
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Connection", "close")
            self.end_headers()
            self.wfile.write(payload)
            self.close_connection = True

        def error_json(self, status, message):
            self.respond(status, json.dumps({"error": message}).encode())

        def do_GET(self):
            if self.path != "/health":
                return self.error_json(404, "not found")
            self.respond(200, json.dumps(service.health()).encode())

        def do_POST(self):
            if self.path != "/tts":
                return self.error_json(404, "not found")
            try:
                if self.headers.get("Transfer-Encoding") is not None:
                    raise ValueError()
                length = int(self.headers.get("Content-Length", ""))
                if length < 1 or length > MAX_BODY:
                    raise ValueError()
                body = self.rfile.read(length)
                if len(body) != length:
                    raise ValueError()
                code, text, speed, design, reference = validate(json.loads(body.decode("utf-8")))
            except (ValueError, UnicodeError, RecursionError, TimeoutError):
                return self.error_json(400, "invalid request")
            if service.state != "ready" or gpu_busy():
                return self.error_json(503, "unavailable")
            if not service.lock.acquire(blocking=False):
                return self.error_json(503, "busy")
            try:
                if gpu_busy():
                    return self.error_json(503, "unavailable")
                audio = (service.engine.synthesize(code, text, speed, voice_reference=reference) if reference is not None
                         else service.engine.synthesize(code, text, speed, design) if design is not None
                         else service.engine.synthesize(code, text, speed))
                self.respond(200, audio, "audio/wav", design_applied=design is not None, reference_applied=reference is not None)
            except Exception:
                self.error_json(503, "synthesis failed")
            finally:
                service.lock.release()
    return Handler


def main():
    service = Service()
    server = ThreadingHTTPServer(("127.0.0.1", PORT), handler_for(service))
    server.daemon_threads = True
    threading.Thread(target=service.load, daemon=True).start()
    try:
        server.serve_forever(poll_interval=0.2)
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
