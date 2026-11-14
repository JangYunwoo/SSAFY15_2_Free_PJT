"""Typed client for the backend's worker-only API (`/internal/v1`).

Deliberately built on `urllib.request`: the worker already depends on a large
GPU stack, and a job runner that talks to exactly four endpoints does not need
another HTTP library in the dependency set.

Failure taxonomy — the loop branches on these, so they must stay distinct:

``LeaseLost``          the backend answered 409 LEASE_INVALID. Another worker
                       owns this job now (or the lease simply expired). The
                       only correct reaction is to drop everything silently;
                       reporting a failure would corrupt the other worker's run.
``BackendUnavailable`` connection refused, timeout, or 5xx. The backend is
                       down, not the job. Back off and retry; burning one of
                       the job's two retries for our own outage is wrong.
``BackendRejected``    4xx that is not a lease problem, i.e. we sent something
                       the contract does not allow. Not retryable.
"""

from __future__ import annotations

import json
import logging
import socket
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Callable

from .config import WorkerConfig, mask_secret

LOGGER = logging.getLogger(__name__)

#: Bounded exponential backoff applied to `BackendUnavailable` only.
RETRY_ATTEMPTS = 4
RETRY_BASE_SECONDS = 0.5
RETRY_CAP_SECONDS = 15.0

#: Field limits of the backend's `FailRequest` (`WorkerDtos.java`).
FAIL_CODE_MAX = 60
FAIL_MESSAGE_MAX = 500
FAIL_STAGE_MAX = 40

HEARTBEAT_STATUSES = (
    "PREPROCESSING",
    "GENERATING",
    "STYLING",
    "OPTIMIZING",
    "VALIDATING",
)


class BackendError(RuntimeError):
    """Base class for every backend interaction failure."""


class LeaseLost(BackendError):
    """409 LEASE_INVALID — abandon the job without reporting anything."""


class BackendUnavailable(BackendError):
    """Transport error or 5xx — retry later, do not blame the job."""


class BackendRejected(BackendError):
    """4xx other than a lease problem — our request violated the contract."""

    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(f"{status} {code}: {message}")
        self.status = status
        self.code = code


@dataclass(frozen=True)
class UploadTicket:
    """One presigned destination handed out with the job."""

    file_id: str
    url: str
    method: str
    required_headers: dict[str, str]

    @classmethod
    def from_json(cls, raw: dict[str, Any]) -> "UploadTicket":
        return cls(
            file_id=str(raw["fileId"]),
            url=str(raw["url"]),
            method=str(raw.get("method", "PUT")).upper(),
            required_headers={
                str(key): str(value)
                for key, value in (raw.get("requiredHeaders") or {}).items()
            },
        )


@dataclass(frozen=True)
class JobInput:
    """One source photograph, with the digest the backend recorded for it."""

    view_role: str
    download_url: str
    mime_type: str
    size_bytes: int
    checksum: str

    @classmethod
    def from_json(cls, raw: dict[str, Any]) -> "JobInput":
        return cls(
            view_role=str(raw["viewRole"]).upper(),
            download_url=str(raw["downloadUrl"]),
            mime_type=str(raw.get("mimeType", "image/png")),
            size_bytes=int(raw.get("sizeBytes", 0)),
            checksum=str(raw.get("checksum", "")),
        )


#: Generation modes this worker understands (AI 자동차 2단계). The backend
#: owns the value (`generation_jobs.generation_mode`); every mode still runs
#: the same Hunyuan pipeline — the field only marks the path a later stage
#: will route to a different model.
GENERATION_MODES: tuple[str, ...] = ("LEGACY", "GAME_DESIGN", "REALISTIC_PHOTO")
DEFAULT_GENERATION_MODE = "LEGACY"


@dataclass(frozen=True)
class ClaimedJob:
    """A job this worker now holds a lease on."""

    job_id: str
    lease_token: str
    lease_expires_at: str
    job_type: str
    model_name: str
    model_version: str
    attempt_count: int
    vehicle_template: dict[str, Any]
    style_profile: dict[str, Any]
    inputs: tuple[JobInput, ...]
    model_upload: UploadTicket
    thumbnail_upload: UploadTicket
    #: 8번 공통 프로필 (`profile` in the claim). Old backends send none.
    profile: dict[str, Any] = field(default_factory=dict)
    #: Extra destination for the world LOD (profiles with `lod.count >= 2`).
    lod_upload: UploadTicket | None = None
    #: Operator content metadata (species code, prompt, display length…).
    content: dict[str, Any] = field(default_factory=dict)
    #: `generationMode` in the claim. Old backends send none → LEGACY. An
    #: unknown value is kept as-is (parsing never fails, so the lease can be
    #: answered) and rejected by `require_known_mode` before any work runs.
    generation_mode: str = DEFAULT_GENERATION_MODE

    @classmethod
    def from_json(cls, raw: dict[str, Any]) -> "ClaimedJob":
        upload = raw.get("upload") or {}
        return cls(
            job_id=str(raw["jobId"]),
            lease_token=str(raw["leaseToken"]),
            lease_expires_at=str(raw.get("leaseExpiresAt", "")),
            job_type=str(raw.get("jobType", "IMAGE_TO_VEHICLE")),
            model_name=str(raw.get("modelName", "")),
            model_version=str(raw.get("modelVersion", "")),
            attempt_count=int(raw.get("attemptCount", 0)),
            vehicle_template=dict(raw.get("vehicleTemplate") or {}),
            style_profile=dict(raw.get("styleProfile") or {}),
            inputs=tuple(JobInput.from_json(item) for item in (raw.get("inputs") or [])),
            model_upload=UploadTicket.from_json(upload["model"]),
            thumbnail_upload=UploadTicket.from_json(upload["thumbnail"]),
            profile=dict(raw.get("profile") or {}),
            lod_upload=UploadTicket.from_json(upload["lod"]) if upload.get("lod") else None,
            content=dict(raw.get("content") or {}),
            generation_mode=_mode(raw.get("generationMode")),
        )

    @property
    def mode_known(self) -> bool:
        return self.generation_mode in GENERATION_MODES

    @property
    def profile_code(self) -> str:
        return str(self.profile.get("code") or ("FISH" if self.job_type == "IMAGE_TO_FISH" else "VEHICLE"))


def _mode(raw: Any) -> str:
    """Claim value → mode name. Missing/blank → LEGACY; anything else is kept
    (trimmed, capped) so the contract error can name it without echoing an
    unbounded string into the log."""
    if raw is None:
        return DEFAULT_GENERATION_MODE
    value = str(raw).strip()
    return value[:40] if value else DEFAULT_GENERATION_MODE


class BackendClient:
    """Stateful: remembers the lease token of the currently held job.

    Subclasses for other job queues (`vehicle_image.client`) reuse the
    transport, auth headers, backoff and failure taxonomy and only change
    the 409 code that means "lease lost" (`LEASE_LOST_CODES`).
    """

    #: 409 error codes that mean the lease is gone (→ `LeaseLost`).
    LEASE_LOST_CODES: frozenset[str] = frozenset({"LEASE_INVALID"})

    def __init__(
        self,
        config: WorkerConfig,
        *,
        opener: Callable[[urllib.request.Request, float], Any] | None = None,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._config = config
        self._sleep = sleep
        self._lease_token: str | None = None
        self._readiness: dict[str, Any] = {}
        self._open = opener or (
            lambda request, timeout: urllib.request.urlopen(request, timeout=timeout)
        )

    # ------------------------------------------------------------------ lease

    @property
    def lease_token(self) -> str | None:
        return self._lease_token

    def clear_lease(self) -> None:
        self._lease_token = None

    # --------------------------------------------------------------- requests

    def _headers(self, *, with_lease: bool) -> dict[str, str]:
        headers = {
            "Content-Type": "application/json; charset=utf-8",
            "Accept": "application/json",
            "X-Worker-Id": self._config.worker_id,
            "X-Worker-Secret": self._config.worker_secret,
        }
        if with_lease:
            if not self._lease_token:
                raise BackendError("no lease token held; claim a job first")
            headers["X-Lease-Token"] = self._lease_token
        return headers

    def _attempt(
        self, path: str, body: dict[str, Any], *, with_lease: bool
    ) -> tuple[int, dict[str, Any] | None]:
        url = f"{self._config.internal_base}{path}"
        payload = json.dumps(body, ensure_ascii=False).encode("utf-8")
        request = urllib.request.Request(
            url, data=payload, headers=self._headers(with_lease=with_lease), method="POST"
        )
        try:
            with self._open(request, self._config.http_timeout_seconds) as response:
                status = int(response.status)
                raw = response.read()
        except urllib.error.HTTPError as error:
            status = int(error.code)
            try:
                raw = error.read()
            finally:
                error.close()  # an HTTPError holds the response socket open
            parsed = _parse(raw)
            if status == 409 and (parsed or {}).get("code") in self.LEASE_LOST_CODES:
                raise LeaseLost(f"lease invalid for POST {path}") from error
            if status >= 500:
                raise BackendUnavailable(f"backend returned {status} for POST {path}") from error
            raise BackendRejected(
                status,
                str((parsed or {}).get("code", "UNKNOWN")),
                str((parsed or {}).get("message", raw[:200].decode("utf-8", "replace"))),
            ) from error
        except (urllib.error.URLError, socket.timeout, ConnectionError, TimeoutError) as error:
            raise BackendUnavailable(f"cannot reach backend for POST {path}: {error}") from error
        return status, _parse(raw)

    def _post(
        self, path: str, body: dict[str, Any], *, with_lease: bool
    ) -> tuple[int, dict[str, Any] | None]:
        """POST with bounded exponential backoff on `BackendUnavailable`.

        `LeaseLost` and `BackendRejected` are not retried: repeating them
        cannot change the answer.
        """
        delay = RETRY_BASE_SECONDS
        last: BackendUnavailable | None = None
        for attempt in range(1, RETRY_ATTEMPTS + 1):
            try:
                return self._attempt(path, body, with_lease=with_lease)
            except BackendUnavailable as error:
                last = error
                if attempt == RETRY_ATTEMPTS:
                    break
                LOGGER.warning(
                    "backend unavailable (attempt %d/%d), retrying in %.1fs: %s",
                    attempt,
                    RETRY_ATTEMPTS,
                    delay,
                    error,
                )
                self._sleep(delay)
                delay = min(delay * 2, RETRY_CAP_SECONDS)
        assert last is not None
        raise last

    # ------------------------------------------------------------- operations

    def claim(self) -> ClaimedJob | None:
        """Take the next queued job, or `None` when the queue is empty (204)."""
        self._lease_token = None
        status, payload = self._post("/generation-jobs/claim", self._readiness, with_lease=False)
        if status == 204 or not payload:
            return None
        job = ClaimedJob.from_json(payload)
        self._lease_token = job.lease_token
        LOGGER.info(
            "claimed job %s (type=%s mode=%s model=%s/%s attempt=%d lease=%s)",
            job.job_id,
            job.job_type,
            job.generation_mode,
            job.model_name,
            job.model_version,
            job.attempt_count,
            mask_secret(job.lease_token),
        )
        return job

    def readiness(self, payload: dict[str, Any]) -> None:
        self._readiness = dict(payload)
        self._post("/generation-jobs/readiness", self._readiness, with_lease=False)

    def heartbeat(self, job_id: str, status: str, percent: int) -> dict[str, Any]:
        """Renew the lease and learn whether the user asked to cancel."""
        if status not in HEARTBEAT_STATUSES:
            raise ValueError(f"unknown heartbeat status {status!r}")
        _, payload = self._post(
            f"/generation-jobs/{job_id}/heartbeat",
            {"status": status, "progressPercent": int(percent)},
            with_lease=True,
        )
        return payload or {}

    def complete(self, job_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        _, body = self._post(
            f"/generation-jobs/{job_id}/complete", payload, with_lease=True
        )
        return body or {}

    def fail(
        self,
        job_id: str,
        code: str,
        message: str,
        retryable: bool,
        *,
        stage: str | None = None,
    ) -> dict[str, Any]:
        body: dict[str, Any] = {
            "errorCode": code[:FAIL_CODE_MAX],
            # The backend validator refuses anything longer with a 400, which
            # would lose the report and leave the job to expire its lease.
            "errorMessage": message[:FAIL_MESSAGE_MAX],
            "retryable": bool(retryable),
        }
        if stage:
            # Finer than the heartbeat status: tells an operator which step died.
            body["failedStage"] = stage[:FAIL_STAGE_MAX]
        _, response = self._post(f"/generation-jobs/{job_id}/fail", body, with_lease=True)
        return response or {}


def _parse(raw: bytes | None) -> dict[str, Any] | None:
    if not raw:
        return None
    try:
        decoded = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None
    return decoded if isinstance(decoded, dict) else None
