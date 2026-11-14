"""The photo analysis job against a stub backend: protocol, failures, lease, cancel, loop integration.

Like `test_loop_contract`, a real `http.server` on a loopback port serves the
`/internal/v1/vehicle-image-jobs` API and the "presigned" photo URL, so the
worker's own urllib code, headers and bodies are what is checked.
"""

from __future__ import annotations

import functools
import hashlib
import json
import logging
import os
import threading
import unittest
import uuid
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable
from unittest import mock

import conftest  # noqa: F401
from vehicle_image_fixtures import VEHICLE_ASSET_ID, contract, photo_bytes

from seoulisland_worker import storage
from seoulisland_worker.backend import BackendClient
from seoulisland_worker.config import WorkerConfig
from seoulisland_worker.loop import WorkerLoop
from seoulisland_worker.providers.fake import FakeProvider
from seoulisland_worker.vehicle_image import runner as runner_module
from seoulisland_worker.vehicle_image.client import VehicleImageClient
from seoulisland_worker.vehicle_image.runner import AnalysisRunner
from seoulisland_worker.vehicle_image.schema import SubsetValidator

WORKER_SECRET = "analysis-worker-secret-9f"
LEASE_TOKEN = "analysis-lease-token-once"
SIGNATURE = "X-Amz-Signature=FEEDFACE0123456789ABCDEF"
JOB_ID = str(uuid.UUID(int=42))
PHOTO_PATH = "/objects/photos/source.jpg"


@dataclass
class Call:
    method: str
    path: str
    headers: dict[str, str]
    body: Any


@dataclass
class Stub:
    origin: str = ""
    analysis_jobs: list[dict[str, Any]] = field(default_factory=list)
    photo: bytes = b""
    photo_status: int = 200
    analysis_claim_status: int = 200
    calls: list[Call] = field(default_factory=list)
    heartbeats: int = 0
    on_heartbeat: Callable[[int, dict], tuple[int, dict | None]] | None = None
    complete_status: int = 200
    lock: threading.Lock = field(default_factory=threading.Lock)

    def internal(self, suffix: str) -> list[Call]:
        return [call for call in self.calls if call.path.startswith("/internal/v1") and call.path.endswith(suffix)]

    def internal_paths(self) -> list[str]:
        return [call.path.split("/internal/v1")[1] for call in self.calls if call.path.startswith("/internal/v1")]


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    @property
    def stub(self) -> Stub:
        return self.server.stub  # type: ignore[attr-defined]

    def log_message(self, fmt: str, *args) -> None:
        pass

    def _send(self, status: int, payload: Any = None) -> None:
        body = b"" if payload is None else json.dumps(payload).encode("utf-8")
        self.send_response(status)
        if body:
            self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_GET(self) -> None:
        with self.stub.lock:
            self.stub.calls.append(Call("GET", self.path, {}, None))
        if self.path.split("?")[0] != PHOTO_PATH or self.stub.photo_status != 200:
            self._send(self.stub.photo_status if self.stub.photo_status != 200 else 404, {"code": "NOPE"})
            return
        self.send_response(200)
        self.send_header("Content-Type", "image/jpeg")
        self.send_header("Content-Length", str(len(self.stub.photo)))
        self.end_headers()
        self.wfile.write(self.stub.photo)

    def do_POST(self) -> None:
        length = int(self.headers.get("Content-Length", "0") or 0)
        raw = self.rfile.read(length) if length else b""
        body = json.loads(raw) if raw else {}
        headers = {name.lower(): value for name, value in self.headers.items()}
        with self.stub.lock:
            self.stub.calls.append(Call("POST", self.path, headers, body))
        path = self.path.split("?")[0]
        if path == "/internal/v1/generation-jobs/readiness":
            self._send(204)
            return
        if path == "/internal/v1/generation-jobs/claim":
            self._send(204)
            return
        if not path.startswith("/internal/v1/vehicle-image-jobs/"):
            self._send(404, {"code": "NOT_FOUND"})
            return
        if path.endswith("/claim"):
            if self.stub.analysis_claim_status != 200:
                self._send(self.stub.analysis_claim_status, {"code": "NOT_FOUND", "message": "no route"})
                return
            with self.stub.lock:
                job = self.stub.analysis_jobs.pop(0) if self.stub.analysis_jobs else None
            self._send(200, job) if job else self._send(204)
            return
        if path.endswith("/heartbeat"):
            with self.stub.lock:
                self.stub.heartbeats += 1
                index = self.stub.heartbeats
            status, payload = self.stub.on_heartbeat(index, body) if self.stub.on_heartbeat else (200, None)
            if status == 200 and payload is None:
                payload = {"jobId": JOB_ID, "status": body.get("status"), "cancelRequested": False,
                           "leaseExpiresAt": "2026-10-21T12:00:00Z"}
            self._send(status, payload)
            return
        if path.endswith("/complete"):
            if self.stub.complete_status != 200:
                self._send(self.stub.complete_status, {"code": "JOB_LEASE_LOST", "message": "gone"})
                return
            self._send(200, {"jobId": JOB_ID, "status": "COMPLETED"})
            return
        if path.endswith("/fail"):
            self._send(200, {"jobId": JOB_ID, "status": "FAILED", "retryable": body.get("retryable")})
            return
        self._send(404, {"code": "NOT_FOUND"})


def lease_lost(_index: int, _body: dict) -> tuple[int, dict]:
    return 409, {"code": "JOB_LEASE_LOST", "message": "lease expired"}


class AnalysisCase(unittest.TestCase):
    def setUp(self) -> None:
        self.stub = Stub()
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.stub = self.stub  # type: ignore[attr-defined]
        self.stub.origin = f"http://127.0.0.1:{self.server.server_port}"
        thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        thread.start()

        def shutdown() -> None:
            self.server.shutdown()
            self.server.server_close()
            thread.join(timeout=5)

        self.addCleanup(shutdown)
        self.use_photo("photos/red-car.jpg")

    # --------------------------------------------------------------- helpers

    def use_photo(self, file: str) -> None:
        self.stub.photo = photo_bytes(file)

    def config(self, **overrides: Any) -> WorkerConfig:
        values = dict(
            backend_url=self.stub.origin, worker_id="worker-analysis", worker_secret=WORKER_SECRET,
            provider="fake", poll_interval_seconds=0.01, heartbeat_interval_seconds=0.02,
            http_timeout_seconds=10.0, photo_analysis_timeout_seconds=30.0, fake_delay_seconds=0.0,
        )
        values.update(overrides)
        return WorkerConfig(**values)

    def claim_payload(self, *, attempt: int = 1, mime: str = "image/jpeg", checksum: str | None = None,
                      size: int | None = None) -> dict[str, Any]:
        return {
            "jobId": JOB_ID,
            "attempt": attempt,
            "leaseToken": LEASE_TOKEN,
            "leaseExpiresAt": "2026-10-21T12:00:00Z",
            "vehicleAssetId": VEHICLE_ASSET_ID,
            "template": {"code": "seoul-car", "version": 1},
            "source": {
                "downloadUrl": f"{self.stub.origin}{PHOTO_PATH}?{SIGNATURE}",
                "mimeType": mime,
                "sizeBytes": len(self.stub.photo) if size is None else size,
                "checksum": hashlib.sha256(self.stub.photo).hexdigest() if checksum is None else checksum,
            },
            "limits": {"maxBytes": 10485760, "minSidePx": 256, "maxPixels": 40000000},
        }

    def runner(self, config: WorkerConfig | None = None, *, clock: Callable[[], float] | None = None,
               timeout: float | None = None) -> AnalysisRunner:
        config = config or self.config()
        return AnalysisRunner(
            VehicleImageClient(config, sleep=lambda _s: None),
            contract(),
            heartbeat_interval=config.heartbeat_interval_seconds,
            timeout_seconds=config.photo_analysis_timeout_seconds if timeout is None else timeout,
            http_timeout=config.http_timeout_seconds,
            download=functools.partial(storage.download, sleep=lambda _s: None),
            **({"clock": clock} if clock else {}),
        )

    def run_one(self, payload: dict[str, Any] | None = None, **kwargs: Any):
        self.stub.analysis_jobs.append(payload or self.claim_payload())
        runner = self.runner(**kwargs)
        job = runner.client.claim()
        self.assertIsNotNone(job)
        return runner.run(job)

    def heartbeat_bodies(self) -> list[dict]:
        return [call.body for call in self.stub.internal("/heartbeat")]

    def fail_body(self) -> dict:
        fails = self.stub.internal("/fail")
        self.assertEqual(len(fails), 1, self.stub.internal_paths())
        return fails[0].body


class ProtocolTests(AnalysisCase):
    def test_claim_heartbeats_in_contract_order_then_complete(self):
        outcome = self.run_one()
        self.assertEqual(outcome.kind, "completed", outcome.detail)
        paths = self.stub.internal_paths()
        self.assertEqual(paths[0], "/vehicle-image-jobs/claim")
        self.assertEqual(paths[-1], f"/vehicle-image-jobs/{JOB_ID}/complete")
        self.assertTrue(all(path.endswith("/heartbeat") for path in paths[1:-1]))

        statuses = [body["status"] for body in self.heartbeat_bodies()]
        distinct = [status for index, status in enumerate(statuses) if index == 0 or statuses[index - 1] != status]
        self.assertEqual(distinct, ["ANALYZING", "REMOVING_BACKGROUND", "EXTRACTING_STYLE", "GENERATING"])
        progress = [body["progressPercent"] for body in self.heartbeat_bodies()]
        self.assertEqual(progress, sorted(progress))
        expected = contract().progress
        for body in self.heartbeat_bodies():
            self.assertEqual(body["progressPercent"], expected[body["status"]])

    def test_every_report_is_fenced_by_attempt_and_lease_token(self):
        self.run_one(self.claim_payload(attempt=2))
        for call in self.stub.calls:
            if not call.path.startswith("/internal/v1"):
                continue
            self.assertEqual(call.headers["x-worker-id"], "worker-analysis")
            self.assertEqual(call.headers["x-worker-secret"], WORKER_SECRET)
            if call.path.endswith("/claim"):
                self.assertNotIn("x-lease-token", call.headers)
                self.assertEqual(call.body, {})
            else:
                self.assertEqual(call.headers["x-lease-token"], LEASE_TOKEN)
                self.assertEqual(call.body["attempt"], 2)

    def test_complete_body_carries_valid_candidates_and_analysis(self):
        self.run_one()
        body = self.stub.internal("/complete")[0].body
        self.assertEqual(set(body), {"attempt", "candidates", "analysis"})
        validator = SubsetValidator(contract().schema)
        self.assertEqual(body["candidates"][0]["candidateId"], "dominant")
        for item in body["candidates"]:
            self.assertIsNone(validator.first_error(item["customization"]))
            self.assertEqual(item["customization"]["vehicleAssetId"], VEHICLE_ASSET_ID)
        self.assertEqual(body["analysis"]["version"], "photo-analysis-v2")

    def test_no_heartbeat_after_the_terminal_report(self):
        self.run_one()
        paths = self.stub.internal_paths()
        self.assertTrue(paths[-1].endswith("/complete"))
        self.assertEqual(sum(path.endswith("/complete") for path in paths), 1)


class FailureTests(AnalysisCase):
    def test_user_failure_is_not_retryable_and_has_a_reason(self):
        self.use_photo("photos/dark.jpg")
        outcome = self.run_one()
        self.assertEqual(outcome.kind, "failed")
        body = self.fail_body()
        self.assertEqual(body["attempt"], 1)
        self.assertEqual((body["errorCode"], body["retryable"], body["reason"]), ("IMAGE_QUALITY_TOO_LOW", False, "dark"))
        self.assertTrue(body["errorMessage"].startswith("사진이 너무 어두워요"))
        self.assertLessEqual(len(body["errorMessage"]), 500)
        self.assertEqual(self.stub.internal("/complete"), [])

    def test_mime_mismatch_from_the_claim(self):
        self.use_photo("photos/png-named-jpg.jpg")
        self.run_one()
        body = self.fail_body()
        self.assertEqual((body["errorCode"], body["reason"], body["retryable"]), ("UNSUPPORTED_IMAGE", "mime-mismatch", False))

    def test_checksum_mismatch_is_the_files_fault(self):
        self.run_one(self.claim_payload(checksum="ab" * 32))
        body = self.fail_body()
        self.assertEqual((body["errorCode"], body["reason"], body["retryable"]), ("UNSUPPORTED_IMAGE", "checksum-mismatch", False))

    def test_declared_size_over_the_limit_is_refused_before_download(self):
        self.run_one(self.claim_payload(size=10485761))
        self.assertEqual(self.fail_body()["reason"], "too-large")
        self.assertFalse(any(call.method == "GET" for call in self.stub.calls))

    def test_download_failure_is_retryable_infrastructure(self):
        for status in (503, 403):
            with self.subTest(status):
                self.stub.calls.clear()
                self.stub.photo_status = status
                self.run_one()
                body = self.fail_body()
                self.assertEqual((body["errorCode"], body["retryable"], body["reason"]),
                                 ("WORKER_INPUT_UNAVAILABLE", True, "download"))

    def test_internal_exception_is_retryable_and_says_nothing_specific(self):
        with mock.patch.object(runner_module, "analyze", side_effect=RuntimeError("boom at /secret/path")):
            with self.assertLogs("seoulisland_worker", level="ERROR"):
                self.run_one()
        body = self.fail_body()
        self.assertEqual((body["errorCode"], body["retryable"], body["reason"]), ("WORKER_INTERNAL", True, "exception"))
        self.assertNotIn("/secret/path", body["errorMessage"])

    def test_deadline_reports_a_retryable_timeout(self):
        ticks = iter(range(10_000))
        self.run_one(clock=lambda: float(next(ticks)), timeout=2.5)
        body = self.fail_body()
        self.assertEqual((body["errorCode"], body["retryable"]), ("JOB_TIMEOUT", True))
        self.assertEqual(self.stub.internal("/complete"), [])

    def test_last_attempt_turns_an_infrastructure_fault_terminal(self):
        self.stub.photo_status = 503
        self.run_one(self.claim_payload(attempt=contract().max_attempts))
        body = self.fail_body()
        self.assertEqual((body["errorCode"], body["retryable"]), ("WORKER_INPUT_UNAVAILABLE", False))


class LeaseAndCancelTests(AnalysisCase):
    def test_lease_lost_on_a_heartbeat_reports_nothing(self):
        self.stub.on_heartbeat = lease_lost
        outcome = self.run_one()
        self.assertEqual(outcome.kind, "abandoned")
        self.assertEqual(self.stub.internal("/complete"), [])
        self.assertEqual(self.stub.internal("/fail"), [])

    def test_lease_lost_mid_job_reports_nothing(self):
        self.stub.on_heartbeat = lambda index, body: lease_lost(index, body) if index >= 3 else (200, None)
        outcome = self.run_one()
        self.assertEqual(outcome.kind, "abandoned")
        self.assertEqual(self.stub.internal("/complete") + self.stub.internal("/fail"), [])

    def test_lease_lost_on_a_user_failure_reports_nothing(self):
        self.use_photo("photos/two-cars.jpg")
        self.stub.on_heartbeat = lambda index, body: lease_lost(index, body) if index >= 2 else (200, None)
        outcome = self.run_one()
        self.assertEqual(outcome.kind, "abandoned")
        self.assertEqual(self.stub.internal("/fail"), [])

    def test_lease_lost_on_complete_is_not_followed_by_a_fail(self):
        self.stub.complete_status = 409
        outcome = self.run_one()
        self.assertEqual(outcome.kind, "abandoned")
        self.assertEqual(len(self.stub.internal("/complete")), 1)
        self.assertEqual(self.stub.internal("/fail"), [])

    def test_cancel_stops_without_any_terminal_report(self):
        def cancel(index: int, body: dict) -> tuple[int, dict]:
            return 200, {"jobId": JOB_ID, "status": body.get("status"), "cancelRequested": index >= 2,
                         "leaseExpiresAt": "2026-10-21T12:00:00Z"}

        self.stub.on_heartbeat = cancel
        outcome = self.run_one()
        self.assertEqual(outcome.kind, "cancelled")
        self.assertEqual(self.stub.internal("/complete") + self.stub.internal("/fail"), [])
        statuses = [body["status"] for body in self.heartbeat_bodies()]
        self.assertNotIn("GENERATING", statuses)

    def test_generation_client_keeps_its_own_lease_code(self):
        self.assertEqual(BackendClient.LEASE_LOST_CODES, frozenset({"LEASE_INVALID"}))
        self.assertEqual(VehicleImageClient.LEASE_LOST_CODES, frozenset({"JOB_LEASE_LOST"}))


class LoggingTests(AnalysisCase):
    def test_no_secret_token_url_image_or_location_reaches_a_log_line(self):
        self.use_photo("photos/exif-rotated.jpg")
        with self.assertLogs("seoulisland_worker", level="DEBUG") as captured:
            outcome = self.run_one()
        self.assertEqual(outcome.kind, "completed", outcome.detail)
        text = "\n".join(captured.output)
        for leak in (WORKER_SECRET, LEASE_TOKEN, SIGNATURE, PHOTO_PATH, "GPS", "FixtureCam", "126.0", "37.0"):
            self.assertNotIn(leak, text)
        self.assertIn("event=analysis_completed", text)
        self.assertIn(JOB_ID, text)

    def test_failure_log_carries_codes_not_urls(self):
        self.stub.photo_status = 503
        with self.assertLogs("seoulisland_worker", level="DEBUG") as captured:
            self.run_one()
        text = "\n".join(captured.output)
        self.assertIn("WORKER_INPUT_UNAVAILABLE", text)
        self.assertNotIn(SIGNATURE, text)
        self.assertNotIn(PHOTO_PATH, text)
        self.assertNotIn(SIGNATURE, self.fail_body()["errorMessage"])


class LoopIntegrationTests(AnalysisCase):
    def loop(self, config: WorkerConfig, **kwargs: Any) -> WorkerLoop:
        return WorkerLoop(config, provider=FakeProvider(config), sleep=lambda _s: None, **kwargs)

    def test_each_poll_tries_the_analysis_queue_first(self):
        self.stub.analysis_jobs.append(self.claim_payload())
        config = self.config()
        processed = self.loop(config, analysis=self.runner(config)).run(max_polls=3)
        self.assertEqual(processed, 1)
        claims = [path for path in self.stub.internal_paths() if path.endswith("/claim")]
        self.assertEqual(claims, [
            "/vehicle-image-jobs/claim",          # job → run it, next poll
            "/vehicle-image-jobs/claim", "/generation-jobs/claim",
            "/vehicle-image-jobs/claim", "/generation-jobs/claim",
        ])
        self.assertEqual(len(self.stub.internal("/complete")), 1)

    def test_default_loop_builds_the_analysis_runner_from_config(self):
        config = self.config()
        self.assertTrue(config.photo_analysis_enabled)
        self.loop(config).run(max_polls=1)
        self.assertEqual(self.stub.internal_paths(), ["/generation-jobs/readiness","/generation-jobs/readiness","/vehicle-image-jobs/claim", "/generation-jobs/claim","/generation-jobs/readiness"])

    def test_disabled_analysis_leaves_generation_polling_unchanged(self):
        self.loop(self.config(photo_analysis_enabled=False)).run(max_polls=2)
        self.assertEqual(self.stub.internal_paths(), ["/generation-jobs/readiness","/generation-jobs/readiness"]+["/generation-jobs/claim"] * 2+["/generation-jobs/readiness"])

    def test_rejected_analysis_claim_falls_through_to_generation_and_logs_once(self):
        self.stub.analysis_claim_status = 404
        with self.assertLogs("seoulisland_worker", level="ERROR") as captured:
            self.loop(self.config()).run(max_polls=3)
        self.assertEqual(self.stub.internal_paths().count("/generation-jobs/claim"), 3)
        self.assertEqual(sum("analysis claim rejected" in line for line in captured.output), 1)

    def test_environment_switch(self):
        env = {"WORKER_ID": "w", "WORKER_SECRET": "s", "GENERATION_PROVIDER": "fake"}
        with mock.patch.dict(os.environ, env, clear=True):
            self.assertTrue(WorkerConfig.from_env().photo_analysis_enabled)
        with mock.patch.dict(os.environ, {**env, "PHOTO_ANALYSIS_ENABLED": "false",
                                          "PHOTO_ANALYSIS_TIMEOUT_SECONDS": "12"}, clear=True):
            config = WorkerConfig.from_env()
        self.assertFalse(config.photo_analysis_enabled)
        self.assertEqual(config.photo_analysis_timeout_seconds, 12.0)


logging.getLogger("seoulisland_worker").addHandler(logging.NullHandler())

if __name__ == "__main__":
    unittest.main()
