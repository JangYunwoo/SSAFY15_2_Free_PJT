"""Check a downloaded input image before it can reach the GPU.

The backend already sniffs the format and the pixel count at upload time
(`ImageProbe`), but it reads headers only and never decodes. A file whose
header is fine and whose body is truncated would pass there and crash the
provider here, after the job had already been charged a GPU slot. So the
worker repeats the cheap checks and adds the one the backend skips: a full
decode.

Order matters. Everything that can be decided from the bytes and the header
is decided *before* the decode, so an oversized or bomb-shaped file is refused
without ever allocating its bitmap.

What comes out is RGBA, upright (EXIF orientation applied) and no larger than
`MAX_WORKING_SIDE_PX` on its long side. RGBA rather than RGB on purpose: the
Hunyuan provider uses the alpha channel to tell a cut-out drawing from an
opaque photo (`HunyuanProvider.decode_views`), and RGB would erase that.
"""

from __future__ import annotations

import io
import warnings
from dataclasses import dataclass
from typing import Any

from PIL import Image, ImageOps, UnidentifiedImageError

from .providers import ContentError

#: Same three formats the backend accepts (`UploadService.ALLOWED_TYPES`).
ALLOWED_MIME_TYPES = ("image/png", "image/jpeg", "image/webp")

#: Below this, a garage drawing has no silhouette to read. The garage itself
#: exports 512 px and larger, so only a hand-crafted upload hits it.
MIN_IMAGE_SIDE_PX = 64

#: Mirrors the backend default `app.generation.max-image-pixels`.
MAX_IMAGE_PIXELS = 16_000_000

#: Hunyuan conditions on a ~512 px crop and rembg slows down with area, so a
#: 4000 px photo buys nothing but time. Aspect ratio is kept.
MAX_WORKING_SIDE_PX = 2048


class RejectedInput(ContentError):
    """An input image the pipeline must not use. Never retryable."""

    def __init__(self, code: str, detail: str) -> None:
        super().__init__(detail)
        self.code = code


@dataclass(frozen=True)
class PreparedImage:
    """A decoded, upright, size-capped RGBA image plus what was done to it."""

    image: Image.Image
    mime_type: str
    original_size: tuple[int, int]
    transposed: bool
    resized: bool
    color_space: str | None = None

    def as_metadata(self) -> dict[str, Any]:
        return {
            "mimeType": self.mime_type,
            "originalWidthPx": self.original_size[0],
            "originalHeightPx": self.original_size[1],
            "widthPx": self.image.width,
            "heightPx": self.image.height,
            "exifTransposed": self.transposed,
            "resized": self.resized,
            **({"colorSpace": self.color_space} if self.color_space else {}),
        }


def sniff_mime(data: bytes) -> str | None:
    """The real format from the leading bytes; the declared MIME is not trusted."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:2] == b"\xff\xd8":
        return "image/jpeg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _bare(mime_type: str | None) -> str:
    return (mime_type or "").split(";", 1)[0].strip().lower()


def prepare_image(
    data: bytes,
    declared_mime: str | None = None,
    *,
    max_bytes: int | None = None,
    min_side_px: int = MIN_IMAGE_SIDE_PX,
    max_pixels: int = MAX_IMAGE_PIXELS,
    max_working_side_px: int = MAX_WORKING_SIDE_PX,
    normalize_colors: bool = False,
) -> PreparedImage:
    """Validate and normalise one input image, or raise `RejectedInput`."""
    if not data:
        raise RejectedInput("INPUT_IMAGE_CORRUPT", "input image is empty (0 bytes)")
    if max_bytes is not None and len(data) > max_bytes:
        raise RejectedInput("INPUT_TOO_LARGE", f"input image is {len(data)} bytes, limit is {max_bytes}")

    actual = sniff_mime(data)
    if actual is None:
        raise RejectedInput("INPUT_UNSUPPORTED_FORMAT", "input is not a PNG, JPEG or WebP image")
    declared = _bare(declared_mime)
    if declared and declared not in ALLOWED_MIME_TYPES:
        raise RejectedInput("INPUT_UNSUPPORTED_FORMAT", f"declared type {declared} is not allowed")
    if declared and declared != actual:
        raise RejectedInput("INPUT_MIME_MISMATCH", f"declared {declared} but the bytes are {actual}")

    try:
        with warnings.catch_warnings():
            # Pillow's own bomb guard warns between 1x and 2x its limit; ours
            # is tighter and checked below, so the warning is only noise.
            warnings.simplefilter("ignore", Image.DecompressionBombWarning)
            image = Image.open(io.BytesIO(data))
    except Image.DecompressionBombError as error:
        raise RejectedInput("INPUT_RESOLUTION_TOO_LARGE", str(error)) from error
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError) as error:
        raise RejectedInput("INPUT_IMAGE_CORRUPT", f"image header could not be read: {error}") from error

    # Header only so far: the size is known, the bitmap is not allocated.
    width, height = image.size
    if width < min_side_px or height < min_side_px:
        raise RejectedInput(
            "INPUT_RESOLUTION_TOO_SMALL",
            f"image is {width}x{height}px, each side needs at least {min_side_px}px",
        )
    if width * height > max_pixels:
        raise RejectedInput(
            "INPUT_RESOLUTION_TOO_LARGE",
            f"image is {width}x{height}px, limit is {max_pixels} pixels",
        )

    try:
        image.load()
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as error:
        # Truncated or otherwise broken pixel data behind a valid header.
        raise RejectedInput("INPUT_IMAGE_CORRUPT", f"image data could not be decoded: {error}") from error

    # A phone photo stores "rotate me" in EXIF instead of rotating the pixels.
    # Hunyuan reads pixels only, so a sideways car would come out sideways.
    transposed = _has_orientation(image)
    if transposed:
        image = ImageOps.exif_transpose(image)
    color_space = "srgb-assumed" if normalize_colors else None
    if normalize_colors and image.info.get("icc_profile"):
        try:
            from PIL import ImageCms
            profile = ImageCms.ImageCmsProfile(io.BytesIO(image.info["icc_profile"]))
            alpha = image.convert("RGBA").getchannel("A")
            source = image if image.mode in ("RGB", "CMYK", "LAB", "L") else image.convert("RGB")
            image = ImageCms.profileToProfile(source, profile, ImageCms.createProfile("sRGB"), outputMode="RGB")
            image.putalpha(alpha)
            color_space = "icc-to-srgb"
        except Exception as error:
            raise RejectedInput("INPUT_COLOR_PROFILE_INVALID", "사진 색상 프로필을 읽지 못했습니다. sRGB 사진으로 다시 저장해 주세요.") from error
    rgba = image.convert("RGBA")

    resized = False
    if max(rgba.size) > max_working_side_px:
        rgba.thumbnail((max_working_side_px, max_working_side_px), Image.Resampling.LANCZOS)
        resized = True

    return PreparedImage(
        image=rgba,
        mime_type=actual,
        original_size=(width, height),
        transposed=transposed,
        resized=resized,
        color_space=color_space,
    )


def _has_orientation(image: Image.Image) -> bool:
    """True when EXIF asks for anything but the identity orientation (tag 274)."""
    try:
        return int(image.getexif().get(274, 1)) not in (0, 1)
    except Exception:  # malformed EXIF is not worth failing the job over
        return False
