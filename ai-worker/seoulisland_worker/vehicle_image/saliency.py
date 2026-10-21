"""Optional salient-object mask (U2Net via rembg) for the photo analysis.

The border colour model in `segment` cannot separate a white car from a white
wall or a grey car from a grey road — most real cars. U2Net finds the main
object of a photo regardless of its colour, so when it is available the
pipeline uses its mask instead (`segment.find_vehicle(saliency=...)`).

It stays optional: the base set (`requirements.txt`) has no rembg, and the
package must not import heavy modules at import time
(`test_vehicle_image_pipeline` checks torch/trimesh are never loaded). rembg
is imported only when a mask is first asked for.

``PHOTO_SEGMENTER``
    ``auto`` (default) U2Net when rembg loads, else the border model;
    ``border`` always the border model; ``u2net`` U2Net or refuse to start.

The model is the classic ``u2net`` on the CPU provider — the same session the
Hunyuan provider pins — so the same bytes give the same mask (ONNX CPU
inference is deterministic). rembg downloads the weights to ``U2NET_HOME`` on
first use; set it to a prepared directory on machines without internet.
"""

from __future__ import annotations

import logging
import os
from typing import Callable

import numpy as np

LOGGER = logging.getLogger(__name__)

MODES = ("auto", "border", "u2net")

#: (H, W, 3) uint8 sRGB → (H, W) float32 saliency in 0..1
Saliency = Callable[[np.ndarray], np.ndarray]


class SaliencyUnavailable(RuntimeError):
    """``PHOTO_SEGMENTER=u2net`` but rembg or its weights could not load."""


def u2net_saliency() -> Saliency:
    """Load rembg's ``u2net`` session once and return the mask function."""
    # pymatting's numba kernels are unused (only_mask, no alpha matting)
    os.environ.setdefault("NUMBA_DISABLE_JIT", "1")
    from PIL import Image
    from rembg import new_session, remove

    session = new_session("u2net", providers=["CPUExecutionProvider"])

    def saliency(rgb: np.ndarray) -> np.ndarray:
        mask = remove(Image.fromarray(np.ascontiguousarray(rgb, dtype=np.uint8)), session=session, only_mask=True)
        return np.asarray(mask, dtype=np.float32) / 255.0

    return saliency


def make_saliency(mode: str | None = None, loader: Callable[[], Saliency] = u2net_saliency) -> Saliency | None:
    """The mask function for ``mode`` (default ``PHOTO_SEGMENTER``), or ``None`` for the border model."""
    mode = (mode or os.environ.get("PHOTO_SEGMENTER") or "auto").strip().lower()
    if mode not in MODES:
        raise SaliencyUnavailable(f"PHOTO_SEGMENTER must be one of {', '.join(MODES)}, got {mode!r}")
    if mode == "border":
        return None
    try:
        saliency = loader()
    except Exception as error:  # noqa: BLE001 — any import/model failure means "not available"
        if mode == "u2net":
            raise SaliencyUnavailable(f"U2Net could not load: {error}") from error
        LOGGER.warning("photo segmenter: U2Net unavailable (%s); using the border colour model", type(error).__name__)
        return None
    LOGGER.info("photo segmenter: U2Net (rembg u2net, CPU)")
    return saliency
