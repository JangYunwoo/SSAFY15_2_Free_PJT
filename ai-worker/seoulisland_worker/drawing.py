"""Read the garage drawing as a design: where the car is, which way it faces, what colour it is.

The garage exports an opaque PNG: crayon strokes on a white board
(`frontend/src/components/DrawCanvas.jsx`). Two things downstream need more
than raw pixels:

  * the quality gate compares the generated mesh's side silhouette against the
    *drawing's* silhouette, and
  * the template fallback paints the drawing onto a stable car body, so it
    needs the drawing's colours, its outline and its main body colour.

Background vs. white paint
--------------------------
White is one of the crayons, and a car drawn as a black outline is white
inside. So "near-white" cannot simply mean "background". The background is the
near-white region **connected to the image border**; white enclosed by ink is
paint. Small gaps in a hand-drawn outline would let the border flood leak into
the car, so the ink is closed (dilated) before the flood and the flood is
grown back afterwards.

A drawing that already carries alpha (a cut-out upload) is trusted as is.

No pixel data ever goes into the metadata — shares and booleans only.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from typing import TYPE_CHECKING, Any

import numpy as np
from scipy.ndimage import binary_dilation, binary_fill_holes, label

from .heading import Heading, detect_front
from .palette import PALETTE_SRGB

if TYPE_CHECKING:  # pragma: no cover - typing only
    from PIL import Image

#: A pixel at or above this on every channel (0-255) counts as board white.
#: Matches `drawGuide.inkBounds` so the garage's "too small" check and the
#: worker agree on what ink is.
WHITE_THRESHOLD = 245

#: Gap in a hand-drawn outline (px at 768 px board width) the flood must not
#: leak through. The thinnest garage brush is 4 px wide.
CLOSE_RADIUS_PX = 6

#: Below this share of the image the drawing is a stray dot, not a car.
MIN_INK_SHARE = 0.002

#: Outline/tyre colour: dark enough that it is drawn lines, not body paint.
DARK_LIGHTNESS = 0.22

#: Main colour is the most-used crayon on the car *excluding* dark outline,
#: unless dark covers this much of the car (a car painted black on purpose).
DARK_BODY_SHARE = 0.55


class EmptyDrawing(ValueError):
    """Nothing in the image looks like a drawn car."""


@dataclass(frozen=True)
class Drawing:
    """A cut-out, front-left drawing cropped to the car."""

    #: Straight sRGB in [0, 1], shape (H, W, 3), cropped to the car's bbox.
    rgb: np.ndarray
    #: True where the car is (ink or paint enclosed by ink), same crop.
    mask: np.ndarray
    #: Dark outline pixels inside the mask.
    outline: np.ndarray
    #: Main body colour, straight sRGB.
    main_srgb: tuple[float, float, float]
    heading: Heading
    method: str
    ink_share: float
    white_paint_share: float

    def mirrored(self) -> "Drawing":
        """The same drawing flipped left-right (front on the other side)."""
        front = "left" if self.heading.front == "right" else "right"
        return replace(
            self,
            rgb=self.rgb[:, ::-1].copy(),
            mask=self.mask[:, ::-1].copy(),
            outline=self.outline[:, ::-1].copy(),
            heading=replace(self.heading, front=front),
        )

    def facing_left_as(self, front: str | None) -> "Drawing":
        """Re-orient so the provider's own heading decision wins.

        `read_drawing` mirrors a right-facing drawing; a provider that already
        decided differently (from its own cut-out) built the mesh that way, so
        the gate must compare against the same orientation.
        """
        if front not in ("left", "right") or front == self.heading.front:
            return self
        return self.mirrored()

    @property
    def aspect(self) -> float:
        """Length over height of the drawn car."""
        height, width = self.mask.shape
        return width / max(height, 1)

    def as_metadata(self) -> dict[str, Any]:
        return {
            "drawingCutout": self.method,
            "drawingInkShare": round(self.ink_share, 4),
            "drawingWhitePaintShare": round(self.white_paint_share, 4),
            "drawingAspect": round(self.aspect, 3),
            "drawingMainColor": _hex(self.main_srgb),
            **self.heading.as_metadata(),
        }


def _hex(srgb: tuple[float, float, float]) -> str:
    return "#" + "".join(f"{round(min(max(c, 0.0), 1.0) * 255):02x}" for c in srgb)


def _disk(radius: int) -> np.ndarray:
    span = np.arange(-radius, radius + 1)
    return (span[:, None] ** 2 + span[None, :] ** 2) <= radius * radius


def cut_out(image: "Image.Image") -> tuple["Image.Image", str, float]:
    """Return an RGBA image whose alpha marks the car, the method used, and white-paint share.

    Raises `EmptyDrawing` when nothing is drawn.
    """
    from PIL import Image as PILImage

    rgba = np.asarray(image.convert("RGBA"), dtype=np.uint8)
    alpha = rgba[:, :, 3]
    if alpha.min() < 255:
        # Already a cut-out (or a transparent board): trust its alpha.
        mask = alpha > 127
        method = "alpha"
        white_share = 0.0
    else:
        white = (rgba[:, :, :3] >= WHITE_THRESHOLD).all(axis=2)
        ink = ~white
        if not ink.any():
            raise EmptyDrawing("the drawing has no ink")
        # Close small gaps in the outline before flooding from the border.
        closed = binary_dilation(ink, structure=_disk(CLOSE_RADIUS_PX))
        regions, _ = label(~closed)
        border = np.unique(np.concatenate(
            (regions[0, :], regions[-1, :], regions[:, 0], regions[:, -1])
        ))
        outside = np.isin(regions, border[border > 0])
        # Undo the dilation on the outside: grow the flood back over the
        # white ring the closing added around the ink, but never over ink.
        outside = binary_dilation(outside, structure=_disk(CLOSE_RADIUS_PX)) & white
        mask = ~outside
        method = "white-board-flood"
        inside_white = white & mask
        white_share = float(inside_white.sum() / max(mask.sum(), 1))

    if mask.mean() < MIN_INK_SHARE:
        raise EmptyDrawing("the drawing is too small to be a car")
    out = rgba.copy()
    out[:, :, 3] = np.where(mask, 255, 0).astype(np.uint8)
    return PILImage.fromarray(out, mode="RGBA"), method, white_share


def _main_colour(rgb: np.ndarray, mask: np.ndarray, outline: np.ndarray) -> tuple[float, float, float]:
    """The crayon covering most of the car, ignoring outline unless the car is dark."""
    pixels = rgb[mask]
    if len(pixels) == 0:
        return (0.82, 0.84, 0.88)
    nearest = np.argmin(
        ((pixels[:, None, :] - PALETTE_SRGB[None, :, :]) ** 2).sum(axis=2), axis=1
    )
    dark = outline[mask]
    counts = np.bincount(nearest[~dark], minlength=len(PALETTE_SRGB)) if (~dark).any() else None
    if counts is None or dark.mean() >= DARK_BODY_SHARE:
        counts = np.bincount(nearest, minlength=len(PALETTE_SRGB))
    winner = int(counts.argmax())
    # The mean of the pixels that chose this crayon, so an off-palette paint
    # (a JPEG upload) keeps its own hue instead of being forced to a crayon.
    chosen = pixels[nearest == winner]
    return tuple(float(c) for c in chosen.mean(axis=0))


def read_drawing(image: "Image.Image", *, orient: bool = True) -> Drawing:
    """Cut out, orient (front on the left) and crop a side-view car drawing.

    With ``orient=False`` the image is taken as already front-left (the
    Hunyuan provider has mirrored it itself); the heading is still measured
    for the metadata. Raises `EmptyDrawing` when there is no car to read.
    """
    cut, method, white_share = cut_out(image)
    rgba = np.asarray(cut, dtype=np.float64) / 255.0
    heading = detect_front(rgba[:, :, 3] > 0.5)
    if orient and heading.front == "right":
        rgba = rgba[:, ::-1]
    elif not orient:
        heading = replace(heading, front="left")
    mask_full = rgba[:, :, 3] > 0.5
    rows = np.flatnonzero(mask_full.any(axis=1))
    columns = np.flatnonzero(mask_full.any(axis=0))
    if len(rows) < 2 or len(columns) < 2:
        raise EmptyDrawing("the drawing has no extent")
    crop = (slice(rows[0], rows[-1] + 1), slice(columns[0], columns[-1] + 1))
    rgb = rgba[crop][:, :, :3]
    mask = mask_full[crop]
    lightness = (rgb.max(axis=2) + rgb.min(axis=2)) / 2
    outline = mask & (lightness < DARK_LIGHTNESS)
    return Drawing(
        rgb=rgb,
        mask=mask,
        outline=outline,
        main_srgb=_main_colour(rgb, mask, outline),
        heading=heading,
        method=method,
        ink_share=float(mask_full.mean()),
        white_paint_share=white_share,
    )


def filled_mask(drawing: Drawing) -> np.ndarray:
    """The drawing's silhouette with interior holes filled (windows drawn as gaps)."""
    return binary_fill_holes(drawing.mask)
