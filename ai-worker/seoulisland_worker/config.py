"""Environment-driven settings for the Seoul Island generation worker.

One worker process owns one GPU and runs one job at a time, so every setting
here is process-wide and read once at boot. Nothing in this module may ever
print `WORKER_SECRET`, a lease token, or a full presigned URL: presigned URLs
carry their authorisation in the query string, so a leaked log line is a
leaked write capability until the signature expires.
"""

from __future__ import annotations

import hashlib
import os
from dataclasses import dataclass, fields
from urllib.parse import urlsplit

TRUE_VALUES = frozenset({"1", "true", "yes", "on"})
FALSE_VALUES = frozenset({"0", "false", "no", "off"})

#: Field names whose values must never reach a log line verbatim.
SECRET_FIELDS = frozenset({"worker_secret"})


class ConfigError(RuntimeError):
    """A required environment variable is missing or unparseable."""


def mask_secret(value: str | None) -> str:
    """Render a secret as a stable, non-reversible fingerprint.

    The fingerprint lets two log lines be compared ("is this the same secret
    the backend has?") without disclosing the secret itself.
    """
    if not value:
        return "<unset>"
    return f"<redacted:{hashlib.sha256(value.encode('utf-8')).hexdigest()[:8]}>"


def redact(url: str | None) -> str:
    """Strip the signature from a presigned URL so it is safe to log.

    A presigned S3/MinIO URL looks like
    ``https://host/bucket/models/<uuid>.glb?X-Amz-Signature=...``. The query
    string *is* the credential. We keep only the host and the first path
    segment (useful: tells you which bucket), replace the rest with an
    ellipsis, and append a short digest of the whole URL so two log lines
    about the same URL can still be correlated.
    """
    if not url:
        return "<none>"
    digest = hashlib.sha256(url.encode("utf-8")).hexdigest()[:8]
    parts = urlsplit(url)
    segments = [segment for segment in parts.path.split("/") if segment]
    head = segments[0] if segments else ""
    tail = "/…" if len(segments) > 1 else ""
    origin = f"{parts.scheme}://{parts.netloc}" if parts.scheme and parts.netloc else ""
    return f"{origin}/{head}{tail}#{digest}"


def _raw(name: str, default: str | None) -> str | None:
    value = os.environ.get(name)
    if value is None:
        return default
    value = value.strip()
    return value if value else default


def _required(name: str, environ_default: str | None = None) -> str:
    value = _raw(name, environ_default)
    if not value:
        raise ConfigError(f"{name} is required but not set")
    return value


def _as_bool(name: str, default: bool) -> bool:
    value = _raw(name, None)
    if value is None:
        return default
    lowered = value.lower()
    if lowered in TRUE_VALUES:
        return True
    if lowered in FALSE_VALUES:
        return False
    raise ConfigError(f"{name} must be a boolean, got {value!r}")


def _as_int(name: str, default: int) -> int:
    value = _raw(name, None)
    if value is None:
        return default
    try:
        return int(value)
    except ValueError as error:
        raise ConfigError(f"{name} must be an integer, got {value!r}") from error


def _as_float(name: str, default: float) -> float:
    value = _raw(name, None)
    if value is None:
        return default
    try:
        return float(value)
    except ValueError as error:
        raise ConfigError(f"{name} must be a number, got {value!r}") from error


@dataclass(frozen=True)
class WorkerConfig:
    """Everything the worker needs to know, resolved at boot."""

    backend_url: str = "http://localhost:8080"
    worker_id: str = "worker-local"
    worker_secret: str = ""

    provider: str = "hunyuan"
    hunyuan_repo: str = ""
    low_vram: bool = True

    poll_interval_seconds: float = 3.0
    heartbeat_interval_seconds: float = 20.0
    job_timeout_seconds: float = 900.0
    http_timeout_seconds: float = 30.0

    steps: int = 5
    octree: int = 256
    guidance: float = 5.0
    chunks: int = 8000
    seed: int = 1234
    seed_per_input: bool = True  # 같은 입력 · 설정이면 같은 seed (작업지시 4번 고정 제작 id). false 면 SEED 하나
    include_color: bool = True
    max_faces: int = 40000

    target_car_length_m: float = 4.3
    max_width_ratio: float = 0.6
    max_system_retries: int = 2
    max_input_bytes: int = 25 * 1024 * 1024
    fake_delay_seconds: float = 0.05
    #: fake provider only: "template" (default) or "model" — hand the same car back as a fused
    #: model body, so the quality gate and the wheel mask can be exercised without a GPU.
    fake_body: str = "template"

    #: Photo → customization analysis queue (`vehicle_image`). CPU only; each
    #: poll tries it before the generation queue.
    photo_analysis_enabled: bool = True
    photo_analysis_timeout_seconds: float = 60.0
    #: ``auto`` | ``border`` | ``u2net`` (`vehicle_image.saliency`). A directly built config
    #: (tests) keeps the dependency-free border model; ``from_env`` defaults to ``auto``.
    photo_segmenter: str = "border"
    game_input_enabled: bool = False
    game_input_sdxl_path: str = ""
    game_input_controlnet_path: str = ""
    game_input_only: bool = False
    photo_texture_enabled: bool = False
    photo_texture_path: str = ""

    @property
    def internal_base(self) -> str:
        """Root of the backend's worker-only API."""
        return f"{self.backend_url.rstrip('/')}/internal/v1"

    @classmethod
    def from_env(cls) -> "WorkerConfig":
        # Identity first: a missing WORKER_ID is the likeliest mistake, and
        # reporting a provider problem instead sends the operator hunting.
        worker_id = _required("WORKER_ID")
        worker_secret = _required("WORKER_SECRET")
        provider = (_raw("GENERATION_PROVIDER", "hunyuan") or "hunyuan").lower()
        if provider not in {"hunyuan", "fake"}:
            raise ConfigError(
                f"GENERATION_PROVIDER must be 'hunyuan' or 'fake', got {provider!r}"
            )
        hunyuan_repo = _raw("HUNYUAN_REPO", "") or ""
        if provider == "hunyuan" and not hunyuan_repo and not _as_bool("GAME_INPUT_ONLY", False):
            raise ConfigError(
                "HUNYUAN_REPO must point at a Hunyuan3D-2 checkout "
                "(it supplies the hy3dgen package) when GENERATION_PROVIDER=hunyuan"
            )
        return cls(
            backend_url=(_raw("BACKEND_URL", "http://localhost:8080") or "").rstrip("/"),
            worker_id=worker_id,
            worker_secret=worker_secret,
            provider=provider,
            hunyuan_repo=hunyuan_repo,
            low_vram=_as_bool("LOW_VRAM", True),
            poll_interval_seconds=_as_float("POLL_INTERVAL_SECONDS", 3.0),
            heartbeat_interval_seconds=_as_float("HEARTBEAT_INTERVAL_SECONDS", 20.0),
            job_timeout_seconds=_as_float("JOB_TIMEOUT_SECONDS", 900.0),
            http_timeout_seconds=_as_float("HTTP_TIMEOUT_SECONDS", 30.0),
            steps=_as_int("STEPS", 5),
            octree=_as_int("OCTREE", 256),
            guidance=_as_float("GUIDANCE", 5.0),
            chunks=_as_int("CHUNKS", 8000),
            seed=_as_int("SEED", 1234),
            seed_per_input=os.environ.get("SEED_PER_INPUT", "true").strip().lower() not in ("0", "false", "no"),
            include_color=_as_bool("INCLUDE_COLOR", True),
            max_faces=_as_int("MAX_FACES", 40000),
            target_car_length_m=_as_float("TARGET_CAR_LENGTH_M", 4.3),
            max_width_ratio=_as_float("MAX_WIDTH_RATIO", 0.6),
            max_system_retries=_as_int("MAX_SYSTEM_RETRIES", 2),
            max_input_bytes=_as_int("MAX_INPUT_BYTES", 25 * 1024 * 1024),
            fake_delay_seconds=_as_float("FAKE_DELAY_SECONDS", 0.05),
            fake_body=(_raw("FAKE_BODY", "template") or "template").lower(),
            photo_analysis_enabled=_as_bool("PHOTO_ANALYSIS_ENABLED", True),
            photo_analysis_timeout_seconds=_as_float("PHOTO_ANALYSIS_TIMEOUT_SECONDS", 60.0),
            photo_segmenter=(_raw("PHOTO_SEGMENTER", "auto") or "auto").strip().lower(),
            game_input_enabled=_as_bool("GAME_INPUT_ENABLED", False),
            game_input_sdxl_path=_raw("GAME_INPUT_SDXL_PATH", "") or "",
            game_input_controlnet_path=_raw("GAME_INPUT_CONTROLNET_PATH", "") or "",
            game_input_only=_as_bool("GAME_INPUT_ONLY", False),
            photo_texture_enabled=_as_bool("PHOTO_TEXTURE_ENABLED", False),
            photo_texture_path=_raw("PHOTO_TEXTURE_PATH", "") or "",
        )

    def __repr__(self) -> str:
        rendered = ", ".join(
            f"{field.name}={mask_secret(getattr(self, field.name))}"
            if field.name in SECRET_FIELDS
            else f"{field.name}={getattr(self, field.name)!r}"
            for field in fields(self)
        )
        return f"WorkerConfig({rendered})"

    __str__ = __repr__
