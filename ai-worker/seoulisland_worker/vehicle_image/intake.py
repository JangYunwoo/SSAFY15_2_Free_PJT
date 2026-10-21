"""Turn the downloaded photo bytes into one metadata-free working image.

Order: checksum (the bytes are the bytes the backend recorded) → declared MIME
is on the analysis allowlist → `inputs.prepare_image` with the analysis
limits (byte size, magic-byte sniff vs the declared MIME, each side ≥ 256 px,
≤ 40 M pixels — all before the bitmap is allocated — then a full decode and
the EXIF orientation applied *to the pixels*) → one fixed resize.

Determinism rules, pinned here so two workers give one answer:

* **EXIF**: orientation is applied, then every tag is dropped. The working
  image is rebuilt from a bare pixel array, so it carries no EXIF, no GPS, no
  ICC profile and no text chunks, and nothing derived from it can leak the
  location the photo was taken at.
* **ICC**: embedded profiles are *ignored* — pixels are taken as sRGB, which
  is what browsers assume for untagged uploads and what the editor shows.
  Whether a profile was present is recorded, never applied.
* **Resize**: the long side becomes exactly `workingLongSidePx` (512) with
  Pillow's LANCZOS filter and no `reducing_gap` shortcut, up or down, so
  every pixel threshold downstream is in one scale.
* **Alpha**: pixels with alpha < 128 are "transparent" and count as known
  background.
"""

from __future__ import annotations

import hashlib
import io
from dataclasses import dataclass
from typing import Any

import numpy as np
from PIL import Image

from ..inputs import RejectedInput, prepare_image
from .contract import PhotoLimits
from .errors import AnalysisFailure, unsupported

#: `inputs.RejectedInput.code` → `UNSUPPORTED_IMAGE` reason.
_REASONS = {
    "INPUT_IMAGE_CORRUPT": "corrupt",
    "INPUT_TOO_LARGE": "too-large",
    "INPUT_UNSUPPORTED_FORMAT": "unsupported-format",
    "INPUT_MIME_MISMATCH": "mime-mismatch",
    "INPUT_RESOLUTION_TOO_SMALL": "too-small",
    "INPUT_RESOLUTION_TOO_LARGE": "too-many-pixels",
}

#: `prepare_image` must not shrink: the analysis does its own fixed resize.
_NO_PREPARE_RESIZE = 1 << 30

RESAMPLE = Image.Resampling.LANCZOS


@dataclass(frozen=True)
class WorkingPhoto:
    """Upright, metadata-free, fixed-size pixels plus a description of what was done."""

    image: Image.Image          # RGB, no `info`, long side = working size
    rgb: np.ndarray             # (H, W, 3) uint8
    opaque: np.ndarray          # (H, W) bool, alpha >= 128
    metadata: dict[str, Any]


def _bare(mime: str | None) -> str:
    return (mime or "").split(";", 1)[0].strip().lower()


def verify_checksum(data: bytes, expected: str | None) -> None:
    """Compare against the claim's SHA-256 (hex, optional ``sha256:`` prefix)."""
    if not expected:
        return
    wanted = expected.strip().lower()
    if wanted.startswith("sha256:"):
        wanted = wanted[len("sha256:"):]
    actual = hashlib.sha256(data).hexdigest()
    if actual != wanted:
        raise unsupported("checksum-mismatch", f"digest {actual[:12]}… != expected {wanted[:12]}…")


def load_photo(
    data: bytes,
    declared_mime: str | None,
    limits: PhotoLimits,
    *,
    expected_checksum: str | None = None,
) -> WorkingPhoto:
    """Validate and normalise the photo, or raise `AnalysisFailure(UNSUPPORTED_IMAGE)`."""
    if not data:
        raise unsupported("corrupt", "photo is empty (0 bytes)")
    if len(data) > limits.max_bytes:
        raise unsupported("too-large", f"photo is {len(data)} bytes, limit is {limits.max_bytes}")
    verify_checksum(data, expected_checksum)
    declared = _bare(declared_mime)
    if declared not in limits.mime_types:
        raise unsupported("unsupported-format", f"declared type {declared or '<none>'} is not allowed")

    try:
        prepared = prepare_image(
            data,
            declared,
            max_bytes=limits.max_bytes,
            min_side_px=limits.min_side_px,
            max_pixels=limits.max_pixels,
            max_working_side_px=_NO_PREPARE_RESIZE,
        )
    except RejectedInput as error:
        raise unsupported(_REASONS.get(error.code, "corrupt"), str(error)) from error

    icc_present = _has_icc(data)
    upright = prepared.image  # RGBA, orientation applied
    target = limits.working_long_side_px
    width, height = upright.size
    scale = target / max(width, height)
    size = (max(1, int(round(width * scale))), max(1, int(round(height * scale))))
    if size != upright.size:
        upright = upright.resize(size, RESAMPLE, reducing_gap=None)

    rgba = np.asarray(upright.convert("RGBA"), dtype=np.uint8)
    rgb = np.ascontiguousarray(rgba[..., :3])
    opaque = rgba[..., 3] >= 128
    if not opaque.any():
        raise AnalysisFailure("NO_VEHICLE_FOUND", "transparent", "every pixel is transparent")
    # Rebuilt from the bare array: no EXIF, GPS, ICC or text chunk survives.
    clean = Image.fromarray(rgb)

    return WorkingPhoto(
        image=clean,
        rgb=rgb,
        opaque=opaque,
        metadata={
            "mimeType": prepared.mime_type,
            "originalWidthPx": prepared.original_size[0],
            "originalHeightPx": prepared.original_size[1],
            "uprightWidthPx": prepared.image.width,
            "uprightHeightPx": prepared.image.height,
            "workingWidthPx": size[0],
            "workingHeightPx": size[1],
            "exifTransposed": prepared.transposed,
            "metadataStripped": True,
            "iccProfile": "ignored" if icc_present else "none",
            "transparentShare": round(float(1.0 - opaque.mean()), 4),
        },
    )


def _has_icc(data: bytes) -> bool:
    """Header-only look for an embedded ICC profile (recorded, never applied)."""
    # `prepare_image` already decoded these bytes, so the header open cannot fail.
    with Image.open(io.BytesIO(data)) as probe:
        return bool(probe.info.get("icc_profile"))
