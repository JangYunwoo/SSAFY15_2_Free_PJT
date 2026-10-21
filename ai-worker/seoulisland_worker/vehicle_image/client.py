"""Client for `/internal/v1/vehicle-image-jobs` (contract §7).

Same transport, auth headers, bounded backoff and failure taxonomy as the
generation client (`backend.BackendClient`, which this subclasses), with the
analysis queue's own rules:

* every heartbeat / complete / fail body carries the claim's ``attempt``, and
  the ``X-Lease-Token`` header carries the fencing token from the claim;
* ``409 JOB_LEASE_LOST`` → `LeaseLost`: lease expired, the job was cancelled,
  or token/attempt no longer match. The caller must never report after it.

The claim's ``source.downloadUrl`` is a presigned GET — its query string is
the credential — so this module logs only `config.redact`-ed forms of it.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Any

from ..backend import BackendClient, BackendError
from ..config import mask_secret, redact

LOGGER = logging.getLogger(__name__)

BASE = "/vehicle-image-jobs"

#: `contract.v1.json analysisJob.heartbeatStatuses`, in transition order.
HEARTBEAT_STATUSES = ("ANALYZING", "REMOVING_BACKGROUND", "EXTRACTING_STYLE", "GENERATING")

#: Same column limits as the generation `fail` body.
FAIL_CODE_MAX = 60
FAIL_MESSAGE_MAX = 500
FAIL_REASON_MAX = 60


@dataclass(frozen=True)
class PhotoSource:
    download_url: str = field(repr=False)
    mime_type: str
    size_bytes: int
    checksum: str

    @classmethod
    def from_json(cls, raw: dict[str, Any]) -> "PhotoSource":
        return cls(
            download_url=str(raw["downloadUrl"]),
            mime_type=str(raw.get("mimeType", "")),
            size_bytes=int(raw.get("sizeBytes", 0) or 0),
            checksum=str(raw.get("checksum", "") or ""),
        )


@dataclass(frozen=True)
class AnalysisJob:
    """A claimed analysis job. `lease_token` and the URL are never in `repr`."""

    job_id: str
    attempt: int
    lease_token: str = field(repr=False)
    lease_expires_at: str
    vehicle_asset_id: str
    template_code: str
    template_version: int
    source: PhotoSource
    limits: dict[str, Any]

    @classmethod
    def from_json(cls, raw: dict[str, Any]) -> "AnalysisJob":
        template = raw.get("template") or {}
        return cls(
            job_id=str(raw["jobId"]),
            attempt=int(raw["attempt"]),
            lease_token=str(raw["leaseToken"]),
            lease_expires_at=str(raw.get("leaseExpiresAt", "")),
            vehicle_asset_id=str(raw["vehicleAssetId"]),
            template_code=str(template["code"]),
            template_version=int(template["version"]),
            source=PhotoSource.from_json(raw["source"]),
            limits=dict(raw.get("limits") or {}),
        )


class VehicleImageClient(BackendClient):
    """Stateful like its parent: remembers the lease token *and* attempt of the held job."""

    LEASE_LOST_CODES = frozenset({"JOB_LEASE_LOST"})

    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._held_attempt: int | None = None

    @property
    def attempt(self) -> int | None:
        return self._held_attempt

    def clear_lease(self) -> None:
        super().clear_lease()
        self._held_attempt = None

    def _fenced(self, body: dict[str, Any]) -> dict[str, Any]:
        if self._held_attempt is None:
            raise BackendError("no analysis job held; claim one first")
        return {"attempt": self._held_attempt, **body}

    # ------------------------------------------------------------- operations

    def claim(self) -> AnalysisJob | None:  # type: ignore[override]
        """Take the oldest queued analysis job, or `None` on 204."""
        self.clear_lease()
        status, payload = self._post(f"{BASE}/claim", {}, with_lease=False)
        if status == 204 or not payload:
            return None
        job = AnalysisJob.from_json(payload)
        self._lease_token = job.lease_token
        self._held_attempt = job.attempt
        LOGGER.info(
            "claimed analysis job %s (attempt=%d template=%s/%d mime=%s bytes=%d source=%s lease=%s)",
            job.job_id,
            job.attempt,
            job.template_code,
            job.template_version,
            job.source.mime_type,
            job.source.size_bytes,
            redact(job.source.download_url),
            mask_secret(job.lease_token),
        )
        return job

    def heartbeat(self, job_id: str, status: str, percent: int) -> dict[str, Any]:
        """Renew the lease; the response says whether the user cancelled."""
        if status not in HEARTBEAT_STATUSES:
            raise ValueError(f"unknown analysis heartbeat status {status!r}")
        _, payload = self._post(
            f"{BASE}/{job_id}/heartbeat",
            self._fenced({"status": status, "progressPercent": int(percent)}),
            with_lease=True,
        )
        return payload or {}

    def complete(self, job_id: str, payload: dict[str, Any]) -> dict[str, Any]:
        """`payload` is ``{"candidates": [...], "analysis": {...}}``; attempt is added."""
        _, body = self._post(f"{BASE}/{job_id}/complete", self._fenced(dict(payload)), with_lease=True)
        return body or {}

    def fail(  # type: ignore[override]
        self,
        job_id: str,
        code: str,
        message: str,
        retryable: bool,
        *,
        reason: str,
    ) -> dict[str, Any]:
        body = self._fenced({
            "errorCode": code[:FAIL_CODE_MAX],
            "errorMessage": message[:FAIL_MESSAGE_MAX],
            "retryable": bool(retryable),
            "reason": reason[:FAIL_REASON_MAX],
        })
        _, response = self._post(f"{BASE}/{job_id}/fail", body, with_lease=True)
        return response or {}
