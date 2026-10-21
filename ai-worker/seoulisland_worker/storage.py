"""Presigned object-storage transfers.

The worker never holds storage credentials. The backend hands out a presigned
GET per input photo and a presigned PUT per output artefact, and the signature
lives in the URL's query string — so every log line here goes through
`config.redact`.
"""

from __future__ import annotations

import hashlib
import logging
import socket
import time
import urllib.error
import urllib.request
from typing import Callable

from .backend import UploadTicket
from .config import redact

LOGGER = logging.getLogger(__name__)

RETRY_ATTEMPTS = 3
RETRY_BASE_SECONDS = 0.5
RETRY_CAP_SECONDS = 8.0

#: `Content-Length` is computed by urllib from the body; echoing the header the
#: backend sent would risk a mismatch, and S3 signatures do not cover it.
SKIPPED_HEADERS = frozenset({"content-length"})


class StorageError(RuntimeError):
    """Base class for object-storage failures."""


class ChecksumMismatch(StorageError):
    """The bytes we fetched are not the bytes the backend recorded."""


class PayloadTooLarge(StorageError):
    """An input exceeds the configured ceiling; refuse before buffering it."""


class StorageUnavailable(StorageError):
    """Transport error or 5xx from object storage — a system fault."""


def _sleep_backoff(sleep: Callable[[float], None], attempt: int) -> None:
    sleep(min(RETRY_BASE_SECONDS * (2 ** (attempt - 1)), RETRY_CAP_SECONDS))


def download(
    url: str,
    expected_sha256: str | None = None,
    max_bytes: int = 25 * 1024 * 1024,
    *,
    timeout: float = 30.0,
    sleep: Callable[[float], None] = time.sleep,
    opener: Callable[[urllib.request.Request, float], object] | None = None,
) -> bytes:
    """Fetch a presigned object and verify its digest before returning it.

    A corrupted or substituted input must never reach the GPU: a 15-minute
    generation run on the wrong bytes costs more than the check.
    """
    open_url = opener or (
        lambda request, request_timeout: urllib.request.urlopen(
            request, timeout=request_timeout
        )
    )
    last: Exception | None = None
    for attempt in range(1, RETRY_ATTEMPTS + 1):
        request = urllib.request.Request(url, method="GET")
        try:
            with open_url(request, timeout) as response:  # type: ignore[attr-defined]
                declared = response.headers.get("Content-Length")
                if declared and int(declared) > max_bytes:
                    raise PayloadTooLarge(
                        f"{redact(url)} declares {declared} bytes, limit is {max_bytes}"
                    )
                # Read one byte past the limit so an undeclared oversize body
                # is caught too, without buffering the whole thing.
                data = response.read(max_bytes + 1)
        except urllib.error.HTTPError as error:
            error.close()  # an HTTPError holds the response socket open
            if error.code >= 500:
                last = StorageUnavailable(f"GET {redact(url)} -> {error.code}")
                if attempt < RETRY_ATTEMPTS:
                    _sleep_backoff(sleep, attempt)
                    continue
                raise last from error
            raise StorageError(f"GET {redact(url)} -> {error.code}") from error
        except (urllib.error.URLError, socket.timeout, ConnectionError, TimeoutError) as error:
            last = StorageUnavailable(f"GET {redact(url)} failed: {error}")
            if attempt < RETRY_ATTEMPTS:
                _sleep_backoff(sleep, attempt)
                continue
            raise last from error

        if len(data) > max_bytes:
            raise PayloadTooLarge(f"{redact(url)} exceeds {max_bytes} bytes")
        if expected_sha256:
            actual = hashlib.sha256(data).hexdigest()
            if actual.lower() != expected_sha256.strip().lower():
                raise ChecksumMismatch(
                    f"{redact(url)} digest {actual[:12]}… != expected "
                    f"{expected_sha256[:12]}…"
                )
        LOGGER.info("downloaded %d bytes from %s", len(data), redact(url))
        return data
    raise last or StorageUnavailable(f"GET {redact(url)} failed")


def upload(
    ticket: UploadTicket,
    data: bytes,
    *,
    timeout: float = 60.0,
    sleep: Callable[[float], None] = time.sleep,
    opener: Callable[[urllib.request.Request, float], object] | None = None,
) -> str:
    """PUT `data` to the presigned destination; returns the backend's file id.

    `requiredHeaders` is replayed verbatim because the signature covers it —
    except `content-length`, which the client sets from the body.
    """
    open_url = opener or (
        lambda request, request_timeout: urllib.request.urlopen(
            request, timeout=request_timeout
        )
    )
    headers = {
        name: value
        for name, value in ticket.required_headers.items()
        if name.lower() not in SKIPPED_HEADERS
    }
    last: Exception | None = None
    for attempt in range(1, RETRY_ATTEMPTS + 1):
        request = urllib.request.Request(
            ticket.url, data=data, headers=headers, method=ticket.method or "PUT"
        )
        try:
            with open_url(request, timeout) as response:  # type: ignore[attr-defined]
                response.read()
        except urllib.error.HTTPError as error:
            error.close()  # an HTTPError holds the response socket open
            if error.code >= 500:
                last = StorageUnavailable(f"PUT {redact(ticket.url)} -> {error.code}")
                if attempt < RETRY_ATTEMPTS:
                    _sleep_backoff(sleep, attempt)
                    continue
                raise last from error
            raise StorageError(f"PUT {redact(ticket.url)} -> {error.code}") from error
        except (urllib.error.URLError, socket.timeout, ConnectionError, TimeoutError) as error:
            last = StorageUnavailable(f"PUT {redact(ticket.url)} failed: {error}")
            if attempt < RETRY_ATTEMPTS:
                _sleep_backoff(sleep, attempt)
                continue
            raise last from error
        LOGGER.info(
            "uploaded %d bytes as file %s to %s",
            len(data),
            ticket.file_id,
            redact(ticket.url),
        )
        return ticket.file_id
    raise last or StorageUnavailable(f"PUT {redact(ticket.url)} failed")
