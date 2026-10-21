"""Lease keeping shared by every job queue the worker serves.

`Heartbeat` was born in `loop` for GLB generation; the photo analysis job
(`vehicle_image.runner`) needs exactly the same guarantees — a background
beat that keeps the lease alive, a cancel flag, lease-loss detection, and no
beat ever after the terminal report — with its own status names. So the
stage table and the first status are parameters; the behaviour is unchanged.
"""

from __future__ import annotations

import logging
import threading
from typing import Any, Mapping, Protocol

from .backend import BackendRejected, BackendUnavailable, LeaseLost

LOGGER = logging.getLogger(__name__)


class JobCancelled(Exception):
    """The backend reported `cancelRequested` on a heartbeat."""


class HeartbeatClient(Protocol):
    def heartbeat(self, job_id: str, status: str, percent: int) -> dict[str, Any]:
        """Renew the lease; return the backend's answer."""


class Heartbeat:
    """Keeps the lease alive while the job is busy.

    Both the main thread (at stage boundaries) and the timer thread call
    `beat`, serialised by a lock so the backend sees one well-ordered stream
    of progress values. The timer repeats the *current* stage, which is how a
    twelve-minute generation stays leased without inventing fake progress.
    """

    def __init__(
        self,
        backend: HeartbeatClient,
        job_id: str,
        interval: float,
        *,
        stages: Mapping[str, int],
        initial: str,
    ) -> None:
        self._backend = backend
        self._job_id = job_id
        self._interval = max(interval, 0.01)
        self._stages = dict(stages)
        self._lock = threading.Lock()
        self._stage = (initial, self._stages[initial])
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
        value = self._stages[status] if percent is None else percent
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
