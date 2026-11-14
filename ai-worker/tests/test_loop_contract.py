"""The whole worker loop against a stub backend, with no GPU and no network.

A real `http.server` on an ephemeral loopback port serves both halves of the
contract — the `/internal/v1` job API and the "presigned" object URLs — so the
worker's own `urllib` code paths, headers and body shapes are exercised rather
than mocked away.
"""

from __future__ import annotations

import hashlib
import io
import json
import struct
import threading
import unittest
import uuid
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable

import conftest  # noqa: F401  (puts the worker package on sys.path)
import numpy as np
import trimesh
from PIL import Image

from seoulisland_worker.config import WorkerConfig
from seoulisland_worker.loop import WorkerLoop
from seoulisland_worker.providers import ContentError, GeneratedMesh, GenerationParams
from seoulisland_worker.providers.fake import FakeProvider, _build_car

WORKER_SECRET = "s3cr3t-worker-key"
LEASE_TOKEN = "lease-token-shown-once"
#: Distinctive marker so a leaked presigned URL is unmistakable in a log line.
SIGNATURE = "X-Amz-Signature=DEADBEEFCAFE0123456789"
TARGET_LENGTH = 4.3


def png_bytes(width: int, height: int, colour=(200, 40, 40, 255)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGBA", (width, height), colour).save(buffer, format="PNG")
    return buffer.getvalue()


@dataclass
class Call:
    method: str
    path: str
    headers: dict[str, str]
    body: Any


@dataclass
class StubState:
    """Everything the stub serves, plus everything it recorded."""

    origin: str = ""
    jobs: list[dict[str, Any]] = field(default_factory=list)
    inputs: dict[str, bytes] = field(default_factory=dict)
    calls: list[Call] = field(default_factory=list)
    uploads: dict[str, bytes] = field(default_factory=dict)
    heartbeat_count: int = 0
    #: `(index, body) -> (status, payload)`; index is 1-based.
    on_heartbeat: Callable[[int, dict], tuple[int, dict | None]] | None = None
    #: Status every presigned PUT answers with; 503 simulates a storage outage.
    put_status: int = 200
    lock: threading.Lock = field(default_factory=threading.Lock)

    def record(self, call: Call) -> None:
        with self.lock:
            self.calls.append(call)

    def internal(self, suffix: str) -> list[Call]:
        return [call for call in self.calls if call.path.startswith("/internal/v1") and suffix in call.path]

    def paths(self) -> list[str]:
        return [call.path.split("?")[0] for call in self.calls]


class StubHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    # -------------------------------------------------------------- plumbing

    @property
    def state(self) -> StubState:
        return self.server.state  # type: ignore[attr-defined]

    def log_message(self, fmt: str, *args) -> None:  # keep the test output clean
        pass

    def _read_body(self) -> bytes:
        length = int(self.headers.get("Content-Length", "0") or 0)
        return self.rfile.read(length) if length else b""

    def _headers(self) -> dict[str, str]:
        """Lower-cased: urllib capitalises header names (`X-worker-id`)."""
        return {name.lower(): value for name, value in self.headers.items()}

    def _send(self, status: int, payload: Any = None, content_type="application/json") -> None:
        body = b"" if payload is None else json.dumps(payload).encode("utf-8")
        self.send_response(status)
        if body:
            self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def _send_bytes(self, status: int, data: bytes, content_type: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    # --------------------------------------------------------------- methods

    def do_GET(self) -> None:
        key = self.path.split("?")[0]
        self.state.record(Call("GET", self.path, self._headers(), None))
        data = self.state.inputs.get(key)
        if data is None:
            self._send(404, {"code": "NOT_FOUND", "message": key})
            return
        self._send_bytes(200, data, "image/png")

    def do_PUT(self) -> None:
        key = self.path.split("?")[0]
        data = self._read_body()
        self.state.record(Call("PUT", self.path, self._headers(), data))
        if self.state.put_status != 200:
            self._send(self.state.put_status, {"code": "UNAVAILABLE"})
            return
        with self.state.lock:
            self.state.uploads[key] = data
        self._send(200, {"ok": True})

    def do_POST(self) -> None:
        raw = self._read_body()
        try:
            body = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            body = None
        self.state.record(Call("POST", self.path, self._headers(), body))
        path = self.path.split("?")[0]

        if path.endswith("/generation-jobs/readiness"):
            self._send(204)
            return

        if path.endswith("/generation-jobs/claim"):
            with self.state.lock:
                job = self.state.jobs.pop(0) if self.state.jobs else None
            if job is None:
                self._send(204)
            else:
                self._send(200, job)
            return

        if path.endswith("/heartbeat"):
            with self.state.lock:
                self.state.heartbeat_count += 1
                index = self.state.heartbeat_count
            hook = self.state.on_heartbeat
            status, payload = hook(index, body or {}) if hook else (200, None)
            if payload is None and status == 200:
                payload = {
                    "cancelRequested": False,
                    "leaseExpiresAt": "2026-10-19T12:00:00Z",
                    "status": (body or {}).get("status"),
                }
            self._send(status, payload)
            return

        if path.endswith("/complete"):
            self._send(200, {"jobId": _job_id(path), "status": "SUCCEEDED", "validationStatus": "PASSED"})
            return

        if path.endswith("/fail"):
            self._send(200, {"jobId": _job_id(path), "status": "QUEUED", "attemptCount": 1})
            return

        self._send(404, {"code": "NOT_FOUND", "message": path})


def _job_id(path: str) -> str:
    return path.split("/generation-jobs/")[1].split("/")[0]


class LoopContractCase(unittest.TestCase):
    """Boots a stub backend and a `fake`-provider worker for each test."""

    maxDiff = None

    def setUp(self) -> None:
        self.state = StubState()
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), StubHandler)
        self.server.state = self.state  # type: ignore[attr-defined]
        self.state.origin = f"http://127.0.0.1:{self.server.server_port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self._shutdown)

        self.front = png_bytes(640, 480)
        self.side = png_bytes(900, 420)
        self.state.inputs["/objects/inputs/front.png"] = self.front
        self.state.inputs["/objects/inputs/left.png"] = self.side

    def _shutdown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)

    # ----------------------------------------------------------- fixtures

    def config(self, **overrides) -> WorkerConfig:
        defaults = dict(
            backend_url=self.state.origin,
            worker_id="worker-test",
            worker_secret=WORKER_SECRET,
            provider="fake",
            poll_interval_seconds=0.01,
            # Aggressive on purpose: background beats then overlap every stage,
            # which is what catches a heartbeat landing after the final report.
            heartbeat_interval_seconds=0.02,
            job_timeout_seconds=60.0,
            http_timeout_seconds=10.0,
            target_car_length_m=TARGET_LENGTH,
            fake_delay_seconds=0.02,
            include_color=False,
            # These tests pin the generation queue's exact call sequence; the
            # analysis queue polled first is covered by test_vehicle_image_loop.
            photo_analysis_enabled=False,
        )
        defaults.update(overrides)
        return WorkerConfig(**defaults)

    def job_payload(self, *, checksum: str | None = None, attempt: int = 0) -> dict[str, Any]:
        origin = self.state.origin
        self.model_file_id = str(uuid.UUID(int=1))
        self.thumbnail_file_id = str(uuid.UUID(int=2))
        return {
            "jobId": str(uuid.UUID(int=7)),
            "leaseToken": LEASE_TOKEN,
            "leaseExpiresAt": "2026-10-19T12:00:00Z",
            "jobType": "IMAGE_TO_VEHICLE",
            "modelName": "Hunyuan3D-2mv",
            "modelVersion": "hunyuan3d-dit-v2-mv-turbo",
            "attemptCount": attempt,
            "vehicleTemplate": {"code": "seoul-car", "version": 1, "limitConfig": {"maxPolygons": 60000}},
            "styleProfile": {
                "code": "seoul-island",
                "version": 1,
                "shaderConfig": {"toon": True},
                "materialConfig": {},
                "paletteConfig": {},
            },
            "inputs": [
                {
                    "viewRole": "FRONT",
                    "downloadUrl": f"{origin}/objects/inputs/front.png?{SIGNATURE}",
                    "mimeType": "image/png",
                    "sizeBytes": len(self.front),
                    "checksum": checksum if checksum is not None else hashlib.sha256(self.front).hexdigest(),
                },
                {
                    "viewRole": "LEFT",
                    "downloadUrl": f"{origin}/objects/inputs/left.png?{SIGNATURE}",
                    "mimeType": "image/png",
                    "sizeBytes": len(self.side),
                    "checksum": hashlib.sha256(self.side).hexdigest(),
                },
            ],
            "upload": {
                "model": {
                    "fileId": self.model_file_id,
                    "url": f"{origin}/objects/models/model.glb?{SIGNATURE}",
                    "method": "PUT",
                    "requiredHeaders": {"content-type": "model/gltf-binary", "content-length": "999"},
                },
                "thumbnail": {
                    "fileId": self.thumbnail_file_id,
                    "url": f"{origin}/objects/thumbs/thumb.png?{SIGNATURE}",
                    "method": "PUT",
                    "requiredHeaders": {"content-type": "image/png"},
                },
            },
        }

    def run_worker(self, *, provider=None, max_jobs=1, max_polls=None, config=None) -> WorkerLoop:
        resolved = config or self.config()
        # No explicit provider -> WorkerLoop resolves GENERATION_PROVIDER=fake
        # through `create_provider`, the same path production takes.
        loop = WorkerLoop(resolved, provider=provider, sleep=lambda _seconds: None)
        loop.run(max_jobs=max_jobs, max_polls=max_polls)
        return loop

    # ------------------------------------------------------------ helpers

    def heartbeats(self) -> list[dict[str, Any]]:
        return [call.body for call in self.state.internal("/heartbeat")]

    def completes(self) -> list[Call]:
        return self.state.internal("/complete")

    def failures(self) -> list[Call]:
        return self.state.internal("/fail")

    def puts(self) -> list[Call]:
        return [call for call in self.state.calls if call.method == "PUT"]


class HappyPathTests(LoopContractCase):
    def setUp(self) -> None:
        super().setUp()
        self.state.jobs.append(self.job_payload())
        with self.assertLogs("seoulisland_worker", level="DEBUG") as captured:
            self.run_worker()
        self.log_lines = [record.getMessage() for record in captured.records]

    def test_call_sequence_is_claim_then_heartbeats_then_complete(self):
        internal = [call.path.split("/internal/v1")[1] for call in self.state.calls
                    if call.path.startswith("/internal/v1")]
        self.assertEqual(internal[:2],["/generation-jobs/readiness"]*2)
        self.assertTrue(internal[2].endswith("/claim"), internal)
        self.assertTrue(internal[-2].endswith("/complete"), internal)
        self.assertEqual(internal[-1],"/generation-jobs/readiness")
        self.assertTrue(all("/heartbeat" in path for path in internal[3:-2]), internal)
        self.assertEqual(self.failures(), [])

    def test_every_stage_is_reported_with_non_decreasing_progress(self):
        beats = self.heartbeats()
        progress = [beat["progressPercent"] for beat in beats]
        self.assertEqual(progress, sorted(progress), progress)
        stages: list[str] = []
        for beat in beats:
            if not stages or stages[-1] != beat["status"]:
                stages.append(beat["status"])
        self.assertEqual(
            stages, ["PREPROCESSING", "GENERATING", "STYLING", "OPTIMIZING", "VALIDATING"]
        )
        self.assertEqual(progress[0], 10)
        self.assertEqual(progress[-1], 95)

    def test_auth_headers_and_lease_token_scoping(self):
        internal = [call for call in self.state.calls if call.path.startswith("/internal/v1")]
        for call in internal:
            self.assertEqual(call.headers.get("x-worker-id"), "worker-test")
            self.assertEqual(call.headers.get("x-worker-secret"), WORKER_SECRET)
        claim = internal[2]
        self.assertIsNone(claim.headers.get("x-lease-token"))
        for call in internal:
            if call.path.endswith('/readiness') or call.path.endswith('/claim'):
                self.assertIsNone(call.headers.get("x-lease-token"))
            else:self.assertEqual(call.headers.get("x-lease-token"), LEASE_TOKEN)

    def test_two_presigned_puts_with_the_required_headers(self):
        puts = self.puts()
        self.assertEqual([call.path.split("?")[0] for call in puts],
                         ["/objects/models/model.glb", "/objects/thumbs/thumb.png"])
        self.assertEqual(puts[0].headers.get("content-type"), "model/gltf-binary")
        self.assertEqual(puts[1].headers.get("content-type"), "image/png")
        # The stale `content-length: 999` from requiredHeaders must not win.
        self.assertEqual(int(puts[0].headers["content-length"]), len(puts[0].body))

    def test_uploaded_glb_obeys_the_platform_conventions(self):
        glb = self.state.uploads["/objects/models/model.glb"]
        mesh = trimesh.load(io.BytesIO(glb), file_type="glb", force="mesh", process=False)
        vertices = np.asarray(mesh.vertices)
        self.assertAlmostEqual(float(vertices[:, 1].min()), 0.0, places=5)
        self.assertAlmostEqual(float(vertices[:, 2].max() - vertices[:, 2].min()), TARGET_LENGTH, places=5)
        self.assertAlmostEqual(float(vertices[:, 0].min() + vertices[:, 0].max()), 0.0, places=5)

    def test_uploaded_thumbnail_is_a_512px_render_with_transparency(self):
        png = self.state.uploads["/objects/thumbs/thumb.png"]
        image = Image.open(io.BytesIO(png))
        self.assertEqual((image.width, image.height, image.mode), (512, 512, "RGBA"))
        alpha = np.asarray(image)[:, :, 3]
        self.assertGreater(int((alpha > 0).sum()), 5000)  # the car is actually drawn
        self.assertEqual(int(alpha[0, 0]), 0)  # background stays transparent

    def test_complete_payload_carries_measured_dimensions_and_lineage(self):
        body = self.completes()[0].body
        glb = self.state.uploads["/objects/models/model.glb"]
        self.assertEqual(body["modelFileId"], self.model_file_id)
        self.assertEqual(body["thumbnailFileId"], self.thumbnail_file_id)
        self.assertEqual(body["fileSizeBytes"], len(glb))
        self.assertGreater(body["polygonCount"], 0)
        self.assertAlmostEqual(body["lengthM"], TARGET_LENGTH, places=4)
        self.assertGreater(body["widthM"], 0)
        self.assertGreater(body["heightM"], 0)
        metadata = body["metadata"]
        self.assertEqual(metadata["provider"], "fake")
        self.assertEqual(metadata["conventions"], "y-up;front=+z;floor=y0;units=m")
        self.assertEqual(metadata["vehicleTemplate"], {"code": "seoul-car", "version": 1})
        self.assertEqual(metadata["styleProfile"], {"code": "seoul-island", "version": 1})
        # 작업지시 4번: 같은 입력 · 설정이면 같은 seed (전역 SEED 1234 가 아니라 입력에서 정함)
        self.assertIsInstance(metadata["seed"], int)
        self.assertTrue(0 <= metadata["seed"] < 2**31)
        self.assertIn("normalizeScaleFactor", metadata)
        self.assertIn("generateSeconds", metadata)

    def test_no_secret_lease_token_or_signature_reaches_a_log_line(self):
        joined = "\n".join(self.log_lines)
        self.assertTrue(self.log_lines)
        self.assertNotIn(WORKER_SECRET, joined)
        self.assertNotIn(LEASE_TOKEN, joined)
        self.assertNotIn(SIGNATURE, joined)
        self.assertNotIn("X-Amz-Signature", joined)
        for message in self.log_lines:
            for token in message.split():
                if token.startswith("http"):
                    self.assertNotIn("?", token, message)


class IdleTests(LoopContractCase):
    def test_204_means_idle_and_nothing_else_is_called(self):
        self.run_worker(max_jobs=None, max_polls=3)
        ready="/internal/v1/generation-jobs/readiness"
        self.assertEqual(self.state.paths(), [ready,ready]+["/internal/v1/generation-jobs/claim"] * 3+[ready])
        self.assertEqual([call.body["readyModes"] for call in self.state.calls if call.path==ready],[[],[],[]]) # fake provider never advertises real model readiness


class AbandonTests(LoopContractCase):
    def test_lease_invalid_mid_job_abandons_without_reporting_failure(self):
        self.state.jobs.append(self.job_payload())
        self.state.on_heartbeat = lambda index, body: (
            (409, {"code": "LEASE_INVALID", "message": "taken", "requestId": "r1", "details": {}})
            if index >= 2
            else (200, None)
        )
        self.run_worker()
        self.assertEqual(self.failures(), [])
        self.assertEqual(self.completes(), [])
        self.assertEqual(self.puts(), [])

    def test_cancel_request_stops_the_job_without_a_terminal_report(self):
        self.state.jobs.append(self.job_payload())
        self.state.on_heartbeat = lambda index, body: (
            200,
            {"cancelRequested": index >= 2, "leaseExpiresAt": "2026-10-19T12:00:00Z",
             "status": body.get("status")},
        )
        self.run_worker()
        self.assertEqual(self.failures(), [])
        self.assertEqual(self.completes(), [])
        self.assertEqual(self.puts(), [])
        # The cancel was observed on a heartbeat, so the backend already knows.
        self.assertGreaterEqual(len(self.heartbeats()), 2)


class ExplodingProvider:
    name = "exploding"

    def load(self) -> None:
        pass

    def generate(self, views, params) -> GeneratedMesh:
        raise RuntimeError("CUDA kernel launch failed")


class RefusingProvider:
    name = "refusing"

    def load(self) -> None:
        pass

    def generate(self, views, params) -> GeneratedMesh:
        raise ContentError("a FRONT view is required to generate a vehicle")


class MuddyColourProvider:
    """The fake car, coloured like a projected drawing: crayon blue gone muddy."""

    name = "muddy"

    def __init__(self, config: WorkerConfig) -> None:
        self._fake = FakeProvider(config)

    def load(self) -> None:
        self._fake.load()

    def generate(self, views, params) -> GeneratedMesh:
        generated = self._fake.generate(views, params)
        muddy_blue = np.array([0.1022, 0.3968, 0.7913]) * 0.6   # linear #5aa9e6, darkened
        colors = np.tile(muddy_blue, (len(generated.mesh.vertices), 1)).astype(np.float32)
        return GeneratedMesh(mesh=generated.mesh, metadata=generated.metadata, vertex_colors=colors)


class PaletteTests(LoopContractCase):
    def test_projected_colours_reach_the_glb_reduced_to_the_island_palette(self):
        self.state.jobs.append(self.job_payload())
        self.run_worker(provider=MuddyColourProvider(self.config()))
        metadata = self.completes()[0].body["metadata"]
        self.assertEqual(metadata["paletteMode"], "island-palette")
        self.assertEqual(metadata["paletteColors"], ["#5aa9e6"])

        # COLOR_0 is linear; the crayon itself, not the muddy input, must be stored.
        glb = self.state.uploads["/objects/models/model.glb"]
        json_length = struct.unpack_from("<I", glb, 12)[0]
        tree = json.loads(glb[20:20 + json_length])
        accessor = tree["accessors"][tree["meshes"][0]["primitives"][0]["attributes"]["COLOR_0"]]
        view = tree["bufferViews"][accessor["bufferView"]]
        colors = np.frombuffer(glb, dtype="<f4", count=accessor["count"] * 3,
                               offset=20 + json_length + 8 + view.get("byteOffset", 0)).reshape(-1, 3)
        np.testing.assert_allclose(colors, np.tile([0.1022, 0.3968, 0.7913], (len(colors), 1)), atol=2e-3)

    def test_uncoloured_meshes_skip_the_palette(self):
        self.state.jobs.append(self.job_payload())
        self.run_worker()
        self.assertNotIn("paletteMode", self.completes()[0].body["metadata"])


class FailureTests(LoopContractCase):
    def test_provider_crash_is_reported_as_retryable(self):
        self.state.jobs.append(self.job_payload())
        self.run_worker(provider=ExplodingProvider())
        failure = self.failures()[0].body
        self.assertIs(failure["retryable"], True)
        self.assertEqual(failure["errorCode"], "WORKER_INTERNAL_ERROR")
        self.assertIn("CUDA kernel launch failed", failure["errorMessage"])
        self.assertEqual(self.completes(), [])
        self.assertEqual(self.puts(), [])

    def test_unusable_input_is_reported_as_not_retryable(self):
        self.state.jobs.append(self.job_payload())
        self.run_worker(provider=RefusingProvider())
        failure = self.failures()[0].body
        self.assertIs(failure["retryable"], False)
        self.assertEqual(failure["errorCode"], "INVALID_INPUT")

    def test_checksum_mismatch_never_reaches_the_provider(self):
        self.state.jobs.append(self.job_payload(checksum="00" * 32))
        self.run_worker(provider=ExplodingProvider())
        failure = self.failures()[0].body
        self.assertEqual(failure["errorCode"], "INPUT_CHECKSUM_MISMATCH")
        self.assertIs(failure["retryable"], False)
        self.assertEqual(self.heartbeats()[0]["status"], "PREPROCESSING")

    def test_exhausted_attempt_budget_turns_a_system_fault_terminal(self):
        self.state.jobs.append(self.job_payload(attempt=2))
        self.run_worker(provider=ExplodingProvider())
        self.assertIs(self.failures()[0].body["retryable"], False)

    def test_worker_keeps_polling_after_a_failed_job(self):
        self.state.jobs.append(self.job_payload())
        config = self.config()
        loop = WorkerLoop(config, provider=ExplodingProvider(), sleep=lambda _s: None)
        processed = loop.run(max_polls=3)
        self.assertEqual(processed, 1)
        claims = [path for path in self.state.paths() if path.endswith("/claim")]
        self.assertEqual(len(claims), 3)


class ShapeProvider:
    """Returns a fixed raw mesh, so the output checks see exactly that shape."""

    name = "shape"

    def __init__(self, mesh: trimesh.Trimesh) -> None:
        self._mesh = mesh

    def load(self) -> None:
        pass

    def generate(self, views, params) -> GeneratedMesh:
        return GeneratedMesh(mesh=self._mesh.copy(), metadata={"provider": self.name})


class CountingProvider(FakeProvider):
    """The fake provider, counting calls: proves a bad input never reaches the GPU."""

    def __init__(self, config: WorkerConfig) -> None:
        super().__init__(config)
        self.calls = 0

    def generate(self, views, params) -> GeneratedMesh:
        self.calls += 1
        return super().generate(views, params)


class InputValidationTests(LoopContractCase):
    def run_with_front(self, data: bytes, mime: str = "image/png") -> CountingProvider:
        self.front = data
        self.state.inputs["/objects/inputs/front.png"] = data
        job = self.job_payload()
        job["inputs"][0]["mimeType"] = mime
        self.state.jobs.append(job)
        provider = CountingProvider(self.config())
        self.run_worker(provider=provider)
        return provider

    def assert_input_rejected(self, provider: CountingProvider, code: str) -> dict:
        failure = self.failures()[0].body
        self.assertEqual(failure["errorCode"], code)
        self.assertIs(failure["retryable"], False)
        self.assertEqual(failure["failedStage"], "INPUT_CHECK")
        self.assertEqual(provider.calls, 0)
        self.assertEqual(self.puts(), [])
        self.assertEqual(self.completes(), [])
        return failure

    def test_corrupt_image_is_refused_before_generation(self):
        broken = png_bytes(640, 480)[:120]
        provider = self.run_with_front(broken)
        failure = self.assert_input_rejected(provider, "INPUT_IMAGE_CORRUPT")
        # The garage shows errorMessage verbatim: a sentence first, detail after.
        self.assertTrue(failure["errorMessage"].startswith("그림 파일이 손상됐어요"))

    def test_unsupported_format(self):
        buffer = io.BytesIO()
        Image.new("RGB", (640, 480)).save(buffer, format="GIF")
        provider = self.run_with_front(buffer.getvalue())
        self.assert_input_rejected(provider, "INPUT_UNSUPPORTED_FORMAT")

    def test_mime_that_disagrees_with_the_bytes(self):
        buffer = io.BytesIO()
        Image.new("RGB", (640, 480)).save(buffer, format="JPEG")
        provider = self.run_with_front(buffer.getvalue(), mime="image/png")
        self.assert_input_rejected(provider, "INPUT_MIME_MISMATCH")

    def test_image_too_small(self):
        provider = self.run_with_front(png_bytes(40, 40))
        self.assert_input_rejected(provider, "INPUT_RESOLUTION_TOO_SMALL")

    def test_oversized_file_is_refused_by_the_byte_limit(self):
        self.front = png_bytes(640, 480)
        self.state.inputs["/objects/inputs/front.png"] = self.front
        self.state.jobs.append(self.job_payload())
        self.run_worker(provider=ExplodingProvider(), config=self.config(max_input_bytes=100))
        failure = self.failures()[0].body
        self.assertEqual(failure["errorCode"], "INPUT_TOO_LARGE")
        self.assertIs(failure["retryable"], False)


class OutputValidationTests(LoopContractCase):
    def run_shape(self, mesh: trimesh.Trimesh) -> dict:
        job = self.job_payload()
        # A car-shaped mesh passes the quality gate; a template whose height
        # limit no car meets then makes the GLB check the one that refuses it.
        job["vehicleTemplate"]["limitConfig"] = {"bounds": {"heightM": {"min": 0.1, "max": 0.5}}}
        self.state.jobs.append(job)
        with self.assertLogs("seoulisland_worker", level="INFO") as captured:
            self.run_worker(provider=ShapeProvider(mesh))
        self.log_lines = [record.getMessage() for record in captured.records]
        # A result that failed validation must never be uploaded, so it can
        # never be saved, driven or listed.
        self.assertEqual(self.puts(), [])
        self.assertEqual(self.completes(), [])
        failure = self.failures()[0].body
        self.assertIs(failure["retryable"], False)
        return failure

    def test_out_of_bounds_car_is_never_uploaded(self):
        failure = self.run_shape(_build_car())
        self.assertEqual(failure["errorCode"], "OUTPUT_BOUNDS_INVALID")
        self.assertEqual(failure["failedStage"], "GLB_CHECK")
        self.assertIn("heightM", failure["errorMessage"])

    def test_template_limits_from_the_claim_are_applied(self):
        job = self.job_payload()
        job["vehicleTemplate"]["limitConfig"] = {"bounds": {"lengthM": {"min": 5.0, "max": 6.0}}}
        self.state.jobs.append(job)
        self.run_worker()
        self.assertEqual(self.failures()[0].body["errorCode"], "OUTPUT_BOUNDS_INVALID")
        self.assertEqual(self.puts(), [])

    def test_failure_leaves_a_structured_log_line(self):
        self.run_shape(_build_car())
        failed = [line for line in self.log_lines if line.startswith("event=job_failed")]
        self.assertEqual(len(failed), 1, self.log_lines)
        fields = dict(token.split("=", 1) for token in failed[0].split())
        self.assertEqual(fields["jobId"], str(uuid.UUID(int=7)))
        self.assertEqual(fields["provider"], "shape")
        self.assertEqual(fields["stage"], "GLB_CHECK")
        self.assertEqual(fields["attempt"], "0")
        self.assertEqual(fields["errorCode"], "OUTPUT_BOUNDS_INVALID")
        self.assertEqual(fields["retryable"], "False")
        self.assertIn("totalMs", fields)
        stages = [line for line in self.log_lines if line.startswith("event=job_stage")]
        self.assertTrue(any("stage=GENERATE" in line and "durationMs=" in line for line in stages))
        joined = "\n".join(self.log_lines)
        self.assertNotIn(SIGNATURE, joined)
        self.assertNotIn(LEASE_TOKEN, joined)


class RetryPolicyTests(LoopContractCase):
    def test_storage_outage_is_retryable_after_bounded_in_process_retries(self):
        self.state.jobs.append(self.job_payload())
        self.state.put_status = 503
        self.run_worker()
        failure = self.failures()[0].body
        self.assertEqual(failure["errorCode"], "STORAGE_UNAVAILABLE")
        self.assertIs(failure["retryable"], True)
        self.assertEqual(failure["failedStage"], "UPLOAD")
        # storage.RETRY_ATTEMPTS PUTs for the model, then it gives up: no thumbnail, no complete.
        self.assertEqual(len(self.puts()), 3)
        self.assertEqual(self.completes(), [])

    def test_job_timeout_is_retryable(self):
        self.state.jobs.append(self.job_payload())
        self.run_worker(config=self.config(job_timeout_seconds=-1.0))
        failure = self.failures()[0].body
        self.assertEqual(failure["errorCode"], "JOB_TIMEOUT")
        self.assertIs(failure["retryable"], True)
        self.assertEqual(self.puts(), [])

    def test_last_attempt_turns_a_transient_fault_terminal(self):
        self.state.jobs.append(self.job_payload(attempt=2))
        self.run_worker(config=self.config(job_timeout_seconds=-1.0))
        failure = self.failures()[0].body
        self.assertEqual(failure["errorCode"], "JOB_TIMEOUT")
        self.assertIs(failure["retryable"], False)

    def test_content_faults_stay_terminal_on_the_first_attempt(self):
        self.state.jobs.append(self.job_payload(attempt=0))
        self.run_worker(provider=RefusingProvider())
        self.assertIs(self.failures()[0].body["retryable"], False)

    def test_failure_message_fits_the_backend_limit(self):
        class Verbose(ExplodingProvider):
            def generate(self, views, params):
                raise RuntimeError("x" * 5000)

        self.state.jobs.append(self.job_payload())
        self.run_worker(provider=Verbose())
        self.assertLessEqual(len(self.failures()[0].body["errorMessage"]), 500)


class CompletionMetadataTests(LoopContractCase):
    def test_complete_reports_input_shape_and_glb_check(self):
        self.state.jobs.append(self.job_payload())
        self.run_worker()
        metadata = self.completes()[0].body["metadata"]
        self.assertEqual(metadata["glbCheck"], "passed")
        self.assertGreater(metadata["glbTriangleCount"], 0)
        self.assertEqual(metadata["inputs"]["FRONT"]["widthPx"], 640)
        self.assertEqual(metadata["inputs"]["FRONT"]["mimeType"], "image/png")


class FakeProviderTests(unittest.TestCase):
    def test_geometry_is_deterministic_and_shaped_by_the_photographs(self):
        config = WorkerConfig(worker_secret="x", provider="fake", fake_delay_seconds=0.0)
        provider = FakeProvider(config)
        views = {
            "FRONT": Image.open(io.BytesIO(png_bytes(640, 480))),
            "LEFT": Image.open(io.BytesIO(png_bytes(900, 420))),
        }
        first = provider.generate(views, GenerationParams.from_config(config))
        second = provider.generate(views, GenerationParams.from_config(config))
        np.testing.assert_array_equal(
            np.asarray(first.mesh.vertices), np.asarray(second.mesh.vertices)
        )
        np.testing.assert_array_equal(first.vertex_colors, second.vertex_colors)
        self.assertEqual(first.metadata["faceCount"], len(first.mesh.faces))
        # The template car painted with the drawing, never a grey box.
        self.assertEqual(first.body_source, "template")
        self.assertIs(first.metadata["templateDesign"], True)
        self.assertEqual(len(first.vertex_colors), len(first.mesh.vertices))

    def test_missing_front_view_is_a_content_error(self):
        config = WorkerConfig(worker_secret="x", provider="fake", fake_delay_seconds=0.0)
        with self.assertRaises(ContentError):
            FakeProvider(config).generate(
                {"LEFT": Image.open(io.BytesIO(png_bytes(64, 64)))},
                GenerationParams.from_config(config),
            )
