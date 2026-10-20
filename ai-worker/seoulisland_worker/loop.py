"""The worker's state machine: poll → claim → generate → report.

One process, one GPU, one job at a time. The only concurrency is a heartbeat
thread, which exists because a Hunyuan run takes minutes and the backend's
lease would otherwise expire mid-generation.

Failure policy
--------------
``LeaseLost``        abandon in silence. The lease is gone, so any report we
                     send would be rejected — or worse, accepted against
                     another worker's attempt.
``cancel`` requested abandon after one final heartbeat; **no** `fail` call.
                     Cancellation is a user action the backend already knows
                     about: it owns the terminal state, and a `fail` from here
                     would race it and could flip a cancelled job into FAILED
                     (or consume one of its two retries). See README.
system fault         `fail(retryable=True)` — OOM, storage 5xx, provider crash.
                     The backend owns the retry budget (`MAX_SYSTEM_RETRIES`).
content fault        `fail(retryable=False)` — missing FRONT view, undecodable
                     photo, checksum mismatch, mesh that breaks conventions.
                     Re-running identical inputs cannot produce a better
                     outcome, so the attempt budget must not be spent on it.
"""

from __future__ import annotations

import logging
import signal
import threading
import time
from dataclasses import dataclass
from typing import Any, Callable

from . import storage
from .backend import (
    BackendClient,
    BackendRejected,
    BackendUnavailable,
    ClaimedJob,
    LeaseLost,
)
from .config import WorkerConfig, mask_secret
from .normalize import MeshError, assert_conventions, normalize_vehicle
from .palette import stylize_colors
from .photo_colors import export_color_glb
from .providers import (
    ContentError,
    GenerationParams,
    GenerationProvider,
    ProviderError,
    create_provider,
    load_image,
)
from .thumbnail import render_thumbnail

LOGGER = logging.getLogger(__name__)

#: Progress reported at each stage boundary. Monotonically increasing, because
#: the UI renders it as a progress bar and a going-backwards bar reads as a bug.
STAGES = {
    "PREPROCESSING": 10,
    "GENERATING": 40,
    "STYLING": 70,
    "OPTIMIZING": 85,
    "VALIDATING": 95,
}


class JobCancelled(Exception):
    """The backend reported `cancelRequested` on a heartbeat."""


class JobTimeout(Exception):
    """The job outlived `JOB_TIMEOUT_SECONDS`."""


class MeshRejected(Exception):
    """The produced mesh breaks a platform convention; never retryable."""


@dataclass
class _Outcome:
    """How a job ended — used by `run()` for logging and bounded runs."""

    kind: str
    detail: str = ""


class Heartbeat:
    """Keeps the lease alive while the GPU is busy.

    Both the main thread (at stage boundaries) and the timer thread call
    `beat`, serialised by a lock so the backend sees one well-ordered stream
    of progress values. The timer repeats the *current* stage, which is how a
    twelve-minute generation stays leased without inventing fake progress.
    """

    def __init__(self, backend: BackendClient, job_id: str, interval: float) -> None:
        self._backend = backend
        self._job_id = job_id
        self._interval = max(interval, 0.01)
        self._lock = threading.Lock()
        self._stage = ("PREPROCESSING", STAGES["PREPROCESSING"])
        self._stop = threading.Event()
        self._closed = False
        self._thread: threading.Thread | None = None
        self.cancel_requested = threading.Event()
        self.lease_lost = threading.Event()

    def start(self) -> None:
        self._thread = threading.Thread(
            target=self._run, name=f"heartbeat-{self._job_id[:8]}", daemon=True
        )
        self._thread.start()

    def stop(self) -> None:
        """Block further heartbeats, then wind the thread down.

        Taking the lock waits out any beat already in flight, and `_closed`
        rejects every later one. Callers rely on that ordering: a heartbeat
        arriving *after* `complete` or `fail` would be a liveness ping for a
        job that no longer exists. Idempotent.
        """
        self._stop.set()
        with self._lock:
            self._closed = True
        thread, self._thread = self._thread, None
        if thread is not None:
            thread.join(timeout=5.0)

    def beat(self, status: str, percent: int | None = None) -> None:
        """Report a stage transition synchronously and record it as current."""
        value = STAGES[status] if percent is None else percent
        with self._lock:
            self._stage = (status, value)
            self._send(status, value)

    def _send(self, status: str, percent: int) -> None:
        """Caller holds `self._lock`."""
        if self._closed:
            return
        try:
            response = self._backend.heartbeat(self._job_id, status, percent)
        except LeaseLost:
            self.lease_lost.set()
            self._stop.set()
            return
        except (BackendUnavailable, BackendRejected) as error:
            # The client already retried with backoff. Losing one heartbeat is
            # survivable — the lease has slack — so keep working and try again
            # on the next tick rather than killing a half-finished job.
            LOGGER.warning("heartbeat failed for job %s: %s", self._job_id, error)
            return
        if response.get("cancelRequested"):
            self.cancel_requested.set()

    def _run(self) -> None:
        while not self._stop.wait(self._interval):
            with self._lock:
                status, percent = self._stage
                self._send(status, percent)

    def check(self) -> None:
        """Stage-boundary checkpoint: raise if the job must not continue."""
        if self.lease_lost.is_set():
            raise LeaseLost(f"lease lost for job {self._job_id}")
        if self.cancel_requested.is_set():
            raise JobCancelled(f"job {self._job_id} cancelled by user")


class WorkerLoop:
    """Boot once, then poll forever (or for a bounded number of iterations)."""

    def __init__(
        self,
        config: WorkerConfig,
        *,
        backend: BackendClient | None = None,
        provider: GenerationProvider | None = None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._config = config
        self._backend = backend or BackendClient(config)
        self._provider = provider or create_provider(config)
        self._sleep = sleep
        self._clock = clock
        self._stopping = threading.Event()

    # ------------------------------------------------------------------ boot

    def request_stop(self) -> None:
        """Finish the current job, then leave the polling loop."""
        self._stopping.set()

    def install_signal_handlers(self) -> None:
        """SIGINT/SIGTERM stop the loop *between* jobs, never mid-job.

        Killing a job half-way would leave the backend holding a lease it
        cannot reclaim until expiry, so the worker always reaches a terminal
        report first.
        """
        def handler(signum: int, _frame: Any) -> None:
            LOGGER.info("signal %s received; finishing the current job then exiting", signum)
            self.request_stop()

        for name in ("SIGINT", "SIGTERM"):
            signal_number = getattr(signal, name, None)
            if signal_number is None:
                continue
            try:
                signal.signal(signal_number, handler)
            except ValueError:
                # Not the main thread (tests): nothing to install.
                LOGGER.debug("cannot install %s handler outside the main thread", name)

    def run(self, *, max_jobs: int | None = None, max_polls: int | None = None) -> int:
        """Poll until stopped. Returns the number of jobs processed.

        `max_jobs`/`max_polls` exist so tests (and one-shot operational runs)
        can bound the loop without faking the production path.
        """
        self._provider.load()
        LOGGER.info(
            "worker ready: id=%s provider=%s backend=%s secret=%s",
            self._config.worker_id,
            self._provider.name,
            self._config.backend_url,
            mask_secret(self._config.worker_secret),
        )

        processed = 0
        polls = 0
        backoff = self._config.poll_interval_seconds
        while not self._stopping.is_set():
            if max_polls is not None and polls >= max_polls:
                break
            polls += 1
            try:
                job = self._backend.claim()
            except BackendUnavailable as error:
                LOGGER.warning("claim failed, backing off %.1fs: %s", backoff, error)
                self._sleep(backoff)
                backoff = min(backoff * 2, 60.0)
                continue
            except BackendRejected as error:
                # Bad credentials or a contract violation: retrying in a tight
                # loop would just hammer the backend.
                LOGGER.error("claim rejected: %s", error)
                self._sleep(max(self._config.poll_interval_seconds, 5.0))
                continue
            backoff = self._config.poll_interval_seconds

            if job is None:
                self._sleep(self._config.poll_interval_seconds)
                continue

            outcome = self._run_job(job)
            processed += 1
            LOGGER.info("job %s finished: %s %s", job.job_id, outcome.kind, outcome.detail)
            if max_jobs is not None and processed >= max_jobs:
                break
        LOGGER.info("worker stopped after %d job(s)", processed)
        return processed

    # ------------------------------------------------------------------- job

    def _run_job(self, job: ClaimedJob) -> _Outcome:
        heartbeat = Heartbeat(
            self._backend, job.job_id, self._config.heartbeat_interval_seconds
        )
        deadline = self._clock() + self._config.job_timeout_seconds
        heartbeat.start()
        try:
            return self._execute(job, heartbeat, deadline)
        except LeaseLost:
            # Someone else owns this job now. Say nothing: a `fail` here would
            # be rejected at best and corrupt the new attempt at worst.
            LOGGER.warning("lease lost for job %s; abandoning without a report", job.job_id)
            return _Outcome("abandoned", "lease lost")
        except JobCancelled:
            LOGGER.info("job %s cancelled by user; abandoning", job.job_id)
            return _Outcome("cancelled")
        except (ContentError, MeshRejected, storage.ChecksumMismatch, storage.PayloadTooLarge,
                MeshError) as error:
            return self._report_failure(job, heartbeat, error, retryable=False)
        except (JobTimeout, ProviderError, storage.StorageError, BackendUnavailable) as error:
            return self._report_failure(job, heartbeat, error, retryable=True)
        except Exception as error:  # provider crash, unexpected library fault
            LOGGER.exception("unexpected failure on job %s", job.job_id)
            return self._report_failure(job, heartbeat, error, retryable=True)
        finally:
            heartbeat.stop()
            self._backend.clear_lease()

    def _execute(self, job: ClaimedJob, heartbeat: Heartbeat, deadline: float) -> _Outcome:
        timings: dict[str, float] = {}

        heartbeat.beat("PREPROCESSING")
        heartbeat.check()
        started = self._clock()
        views = self._download_inputs(job)
        timings["downloadSeconds"] = round(self._clock() - started, 3)
        self._check_deadline(deadline, heartbeat)

        heartbeat.beat("GENERATING")
        started = self._clock()
        generated = self._provider.generate(views, GenerationParams.from_config(self._config))
        timings["generateSeconds"] = round(self._clock() - started, 3)
        heartbeat.check()
        self._check_deadline(deadline, heartbeat)

        # STYLING marks the point where photo colour has been transferred onto
        # the vertices (the Hunyuan provider does it inside `generate`, because
        # it needs the cut-out images it already prepared).
        heartbeat.beat("STYLING")

        started = self._clock()
        mesh, dimensions = normalize_vehicle(
            generated.mesh,
            self._config.target_car_length_m,
            max_width_ratio=self._config.max_width_ratio,
        )
        timings["normalizeSeconds"] = round(self._clock() - started, 3)
        heartbeat.beat("OPTIMIZING")
        heartbeat.check()

        violations = assert_conventions(mesh)
        if violations:
            raise MeshRejected("; ".join(violations))

        # Projected drawing colours come back muddy (outline and edge bleed);
        # reduce them to the island palette the style profile describes.
        colors, palette = generated.vertex_colors, {}
        if colors is not None:
            palette_config = (job.style_profile or {}).get("paletteConfig")
            colors, palette = stylize_colors(
                colors, palette_config if isinstance(palette_config, dict) else None
            )

        glb = (
            export_color_glb(mesh, colors)
            if colors is not None
            else mesh.export(file_type="glb")
        )
        started = self._clock()
        png = render_thumbnail(mesh)
        timings["thumbnailSeconds"] = round(self._clock() - started, 3)
        self._check_deadline(deadline, heartbeat)

        heartbeat.beat("VALIDATING")
        heartbeat.check()
        model_file_id = storage.upload(
            job.model_upload, glb, timeout=self._config.http_timeout_seconds
        )
        thumbnail_file_id = storage.upload(
            job.thumbnail_upload, png, timeout=self._config.http_timeout_seconds
        )

        payload: dict[str, Any] = {
            "modelFileId": model_file_id,
            "thumbnailFileId": thumbnail_file_id,
            "polygonCount": int(len(mesh.faces)),
            "fileSizeBytes": int(len(glb)),
            **dimensions.as_payload(),
            "metadata": {
                **generated.metadata,
                "workerId": self._config.worker_id,
                "attemptCount": job.attempt_count,
                "jobType": job.job_type,
                "requestedModel": job.model_name,
                "requestedModelVersion": job.model_version,
                "vehicleTemplate": _reference(job.vehicle_template),
                "styleProfile": _reference(job.style_profile),
                "targetLengthM": self._config.target_car_length_m,
                "normalizeScaleFactor": round(dimensions.scale_factor, 6),
                "conventions": "y-up;front=+z;floor=y0;units=m",
                "thumbnailBytes": int(len(png)),
                **palette,
                **timings,
            },
        }
        # Silence the heartbeat thread first: a ping arriving after `complete`
        # would be a liveness report for a job that is already finished.
        heartbeat.stop()
        response = self._backend.complete(job.job_id, payload)
        return _Outcome(
            "completed",
            f"status={response.get('status')} validation={response.get('validationStatus')}",
        )

    # -------------------------------------------------------------- plumbing

    def _download_inputs(self, job: ClaimedJob) -> dict[str, Any]:
        if not job.inputs:
            raise ContentError("job carries no input images")
        views: dict[str, Any] = {}
        for item in job.inputs:
            data = storage.download(
                item.download_url,
                item.checksum or None,
                self._config.max_input_bytes,
                timeout=self._config.http_timeout_seconds,
            )
            views[item.view_role] = load_image(data)
        if "FRONT" not in views:
            raise ContentError("a FRONT view is required to generate a vehicle")
        return views

    def _check_deadline(self, deadline: float, heartbeat: Heartbeat) -> None:
        heartbeat.check()
        if self._clock() > deadline:
            raise JobTimeout(
                f"job exceeded {self._config.job_timeout_seconds:.0f}s budget"
            )

    def _report_failure(
        self, job: ClaimedJob, heartbeat: Heartbeat, error: Exception, *, retryable: bool
    ) -> _Outcome:
        code = getattr(error, "code", None) or _code_for(error)
        message = f"{type(error).__name__}: {error}"
        if retryable and job.attempt_count >= self._config.max_system_retries:
            # The backend owns the budget, but asking for a retry it cannot
            # grant only delays the user's error message by one round trip.
            LOGGER.warning(
                "job %s already used %d/%d system attempts; reporting as terminal",
                job.job_id,
                job.attempt_count,
                self._config.max_system_retries,
            )
            retryable = False
        LOGGER.error(
            "job %s failed (%s, retryable=%s): %s", job.job_id, code, retryable, error
        )
        if heartbeat.lease_lost.is_set():
            LOGGER.warning("lease already lost; skipping the failure report")
            return _Outcome("abandoned", "lease lost")
        heartbeat.stop()
        try:
            response = self._backend.fail(job.job_id, code, message, retryable)
        except LeaseLost:
            return _Outcome("abandoned", "lease lost while reporting failure")
        except (BackendUnavailable, BackendRejected) as report_error:
            LOGGER.error("could not report failure for %s: %s", job.job_id, report_error)
            return _Outcome("failed", f"{code} (report lost)")
        return _Outcome(
            "failed", f"{code} status={response.get('status')} attempts={response.get('attemptCount')}"
        )


def _reference(entry: dict[str, Any]) -> dict[str, Any] | None:
    """Keep only the lineage fields; shader/material blobs are the backend's."""
    if not entry:
        return None
    return {"code": entry.get("code"), "version": entry.get("version")}


def _code_for(error: Exception) -> str:
    if isinstance(error, MeshRejected):
        return "MESH_CONVENTION_VIOLATION"
    if isinstance(error, MeshError):
        return "MESH_INVALID"
    if isinstance(error, JobTimeout):
        return "JOB_TIMEOUT"
    if isinstance(error, storage.ChecksumMismatch):
        return "INPUT_CHECKSUM_MISMATCH"
    if isinstance(error, storage.PayloadTooLarge):
        return "INPUT_TOO_LARGE"
    if isinstance(error, storage.StorageError):
        return "STORAGE_UNAVAILABLE"
    if isinstance(error, BackendUnavailable):
        return "BACKEND_UNAVAILABLE"
    return "WORKER_INTERNAL_ERROR"
