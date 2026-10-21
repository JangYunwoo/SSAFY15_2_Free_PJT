"""Run one claimed analysis job: heartbeats, cancel, deadline, terminal report.

Policy (mirrors the generation loop, with the analysis contract's codes):

``LeaseLost`` (409 JOB_LEASE_LOST)  abandon in silence — never report after it.
``cancelRequested``                 stop at the next stage boundary, no report;
                                    the backend already owns CANCELLED.
user fault                          ``fail(retryable=false, reason=…)``.
deadline passed                     ``fail(JOB_TIMEOUT, retryable=true)``.
download / storage failure          ``fail(WORKER_INPUT_UNAVAILABLE, retryable=true)``
                                    — except a checksum mismatch or an oversize
                                    body, which are the file's fault
                                    (``UNSUPPORTED_IMAGE``).
anything unexpected                 ``fail(WORKER_INTERNAL, retryable=true)``.

On the last allowed attempt (`analysisJob.maxAttempts`) a retryable fault is
reported as terminal: asking for a retry the backend cannot grant only delays
the player's error by a round trip.

Log lines carry the job id, attempt, stage, timings, codes and image shape —
never the photo bytes, mask pixels, a URL, the lease token or EXIF/GPS data.
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from typing import Any, Callable

from .. import storage
from ..backend import BackendRejected, BackendUnavailable, LeaseLost
from ..lease import Heartbeat, JobCancelled
from .candidates import JobTarget
from .client import AnalysisJob, VehicleImageClient
from .contract import Contract
from .errors import AnalysisFailure, unsupported
from .saliency import Saliency
from .pipeline import analyze

LOGGER = logging.getLogger(__name__)
EVENTS = logging.getLogger("seoulisland_worker.events")

Downloader = Callable[..., bytes]


@dataclass(frozen=True)
class AnalysisOutcome:
    """How a job ended: ``completed``, ``failed``, ``cancelled`` or ``abandoned``."""

    kind: str
    detail: str = ""


class _Deadline(Exception):
    """The job outlived its time budget."""


class AnalysisRunner:
    """Owns no queue state; one instance serves every analysis job of a worker."""

    def __init__(
        self,
        client: VehicleImageClient,
        contract: Contract,
        *,
        heartbeat_interval: float,
        timeout_seconds: float,
        http_timeout: float,
        clock: Callable[[], float] = time.monotonic,
        download: Downloader = storage.download,
        saliency: Saliency | None = None,
    ) -> None:
        self._client = client
        self._saliency = saliency
        self._contract = contract
        self._interval = heartbeat_interval
        self._timeout = timeout_seconds
        self._http_timeout = http_timeout
        self._clock = clock
        self._download = download

    @property
    def client(self) -> VehicleImageClient:
        return self._client

    # ------------------------------------------------------------------ run

    def run(self, job: AnalysisJob) -> AnalysisOutcome:
        started = self._clock()
        deadline = started + self._timeout
        heartbeat = Heartbeat(
            self._client, job.job_id, self._interval,
            stages=self._contract.progress, initial="ANALYZING",
        )
        stage = {"name": "CLAIMED"}
        self._event(logging.INFO, "analysis_claimed", job, stage["name"])
        heartbeat.start()
        try:
            outcome = self._execute(job, heartbeat, deadline, stage)
        except LeaseLost:
            LOGGER.warning("lease lost for analysis job %s; abandoning without a report", job.job_id)
            outcome = AnalysisOutcome("abandoned", "lease lost")
        except JobCancelled:
            LOGGER.info("analysis job %s cancelled by user; abandoning", job.job_id)
            outcome = AnalysisOutcome("cancelled")
        except AnalysisFailure as failure:
            outcome = self._report(job, heartbeat, failure, stage["name"])
        except _Deadline as error:
            outcome = self._report(job, heartbeat, AnalysisFailure("JOB_TIMEOUT", "deadline", str(error)), stage["name"])
        except Exception as error:  # any bug or library fault: retryable, never silent
            LOGGER.exception("unexpected failure on analysis job %s", job.job_id)
            failure = AnalysisFailure("WORKER_INTERNAL", "exception", type(error).__name__)
            outcome = self._report(job, heartbeat, failure, stage["name"])
        finally:
            heartbeat.stop()
            self._client.clear_lease()
        level = logging.WARNING if outcome.kind in {"failed", "abandoned"} else logging.INFO
        self._event(level, f"analysis_{outcome.kind}", job, stage["name"],
                    totalMs=int(round((self._clock() - started) * 1000)), detail=outcome.detail)
        return outcome

    def _execute(self, job: AnalysisJob, heartbeat: Heartbeat, deadline: float,
                 stage: dict[str, str]) -> AnalysisOutcome:
        limits = self._contract.photo_limits.merged(job.limits)

        def checkpoint(status: str) -> None:
            heartbeat.check()
            if self._clock() > deadline:
                raise _Deadline(f"analysis exceeded {self._timeout:.0f}s budget before {status}")
            heartbeat.beat(status)
            heartbeat.check()
            stage["name"] = status

        checkpoint("ANALYZING")
        stage["name"] = "DOWNLOAD"
        data = self._fetch(job, limits.max_bytes)
        heartbeat.check()

        first = {"pending": True}

        def on_stage(status: str) -> None:
            # ANALYZING was already reported before the download.
            if first["pending"] and status == "ANALYZING":
                first["pending"] = False
                stage["name"] = status
                return
            checkpoint(status)

        target = JobTarget(job.vehicle_asset_id, job.template_code, job.template_version)
        result = analyze(
            data, job.source.mime_type, target, self._contract,
            limits=limits, expected_checksum=job.source.checksum or None, on_stage=on_stage,
            saliency=self._saliency,
        )
        heartbeat.check()
        if self._clock() > deadline:
            raise _Deadline(f"analysis exceeded {self._timeout:.0f}s budget before COMPLETE")

        # No heartbeat may follow the terminal report.
        heartbeat.stop()
        if heartbeat.lease_lost.is_set():
            raise LeaseLost(f"lease lost for job {job.job_id}")
        if heartbeat.cancel_requested.is_set():
            raise JobCancelled(f"job {job.job_id} cancelled by user")
        stage["name"] = "COMPLETE"
        response = self._client.complete(job.job_id, {
            "candidates": result.candidates,
            "analysis": result.analysis,
        })
        return AnalysisOutcome(
            "completed",
            f"status={response.get('status')} candidates={len(result.candidates)}",
        )

    # ------------------------------------------------------------- plumbing

    def _fetch(self, job: AnalysisJob, max_bytes: int) -> bytes:
        if job.source.size_bytes > max_bytes:
            raise unsupported("too-large", f"declared {job.source.size_bytes} bytes, limit is {max_bytes}")
        try:
            # Checksum is verified by `intake` so a mismatch maps to its own reason.
            return self._download(job.source.download_url, None, max_bytes, timeout=self._http_timeout)
        except storage.PayloadTooLarge as error:
            raise unsupported("too-large", str(error)) from error
        except storage.StorageError as error:
            # 5xx after retries, transport errors, an expired or missing
            # presigned URL: none is the photo's fault, and the retry gets a
            # fresh URL from the next claim.
            raise AnalysisFailure("WORKER_INPUT_UNAVAILABLE", "download", str(error)) from error

    def _report(self, job: AnalysisJob, heartbeat: Heartbeat, failure: AnalysisFailure,
                stage: str) -> AnalysisOutcome:
        retryable = failure.retryable
        if retryable and job.attempt >= self._contract.max_attempts:
            LOGGER.warning(
                "analysis job %s is on attempt %d/%d; reporting %s as terminal",
                job.job_id, job.attempt, self._contract.max_attempts, failure.code,
            )
            retryable = False
        LOGGER.info(
            "analysis job %s failed at %s (%s/%s, retryable=%s): %s",
            job.job_id, stage, failure.code, failure.reason, retryable, failure.detail,
        )
        heartbeat.stop()
        if heartbeat.lease_lost.is_set():
            LOGGER.warning("lease already lost; skipping the failure report for %s", job.job_id)
            return AnalysisOutcome("abandoned", "lease lost")
        if heartbeat.cancel_requested.is_set():
            return AnalysisOutcome("cancelled")
        try:
            response = self._client.fail(job.job_id, failure.code, failure.message(), retryable,
                                         reason=failure.reason)
        except LeaseLost:
            return AnalysisOutcome("abandoned", "lease lost while reporting failure")
        except (BackendUnavailable, BackendRejected) as report_error:
            LOGGER.error("could not report failure for analysis job %s: %s", job.job_id, report_error)
            return AnalysisOutcome("failed", f"{failure.code} (report lost)")
        return AnalysisOutcome(
            "failed", f"{failure.code}/{failure.reason} status={response.get('status')} retryable={retryable}"
        )

    def _event(self, level: int, event: str, job: AnalysisJob, stage: str, **fields: Any) -> None:
        base = {"jobId": job.job_id, "queue": "vehicle-image", "attempt": job.attempt, "stage": stage}
        line = " ".join(f"{key}={_field(value)}" for key, value in {**base, **fields}.items())
        EVENTS.log(level, "event=%s %s", event, line)


def _field(value: Any) -> str:
    if value is None or value == "":
        return "-"
    return str(value).replace(" ", "_")
