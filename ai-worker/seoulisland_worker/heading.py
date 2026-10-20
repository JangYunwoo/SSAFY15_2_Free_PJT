"""Find which end of a side-view car drawing is the front.

The garage drawing goes into Hunyuan as its ``"left"`` view, and in that frame
image-left becomes world ``+Z`` — the front every vehicle GLB promises
(``photo_colors.BASES["left"]``: image-right is ``(0, 0, -1)``). A player who
draws the nose pointing right therefore gets a car that drives backwards, and
nothing after generation can tell: the mesh faithfully matches the drawing
either way. The only evidence of "front" is in the drawing itself.

So this module reads the silhouette's top edge and looks at two cues that
hold for most cars a player draws:

  * **windshield slope** — the roof rises gently over the windshield and drops
    more steeply at the rear (hatchbacks, vans, pickups, sedans alike);
  * **hood vs trunk** — the low part in front of the cabin is usually longer
    than the one behind it (sedans, hatchbacks, coupes). Pickups break this
    (the bed is long and at the back), which is why it never decides alone.

The guess is deliberately conservative. The garage tells players to draw the
front on the left, so ``"left"`` is the default and the drawing is mirrored
only when both cues agree that the front is on the right. A wrong flip turns
a correct drawing backwards, which is worse than leaving a reversed one alone.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING

import numpy as np
from scipy.ndimage import binary_fill_holes

if TYPE_CHECKING:  # pragma: no cover - typing only
    from PIL import Image

#: Columns the silhouette is resampled into, so the cues do not depend on the
#: drawing's pixel size.
BINS = 96

#: Fractions of the roof height (measured from the lowest silhouette pixel).
#: Below ``BODY_LEVEL`` is hood/trunk; between it and ``ROOF_LEVEL`` is the
#: windshield / rear window slope.
BODY_LEVEL = 0.70
ROOF_LEVEL = 0.92

#: How strongly the combined cues must point right before the drawing is
#: mirrored, and how far a single cue may point the other way before the two
#: are treated as contradicting each other.
FLIP_THRESHOLD = 0.20
CONTRADICTION = 0.10

#: A pickup's long bed makes the hood cue point backwards while its windshield
#: slope is unmistakable. A strong slope wins over a mild contradiction; a
#: strong hood cue (a fastback's long rear slope) still blocks it.
STRONG_SLOPE = 0.60
MILD_HOOD = 0.40

#: Below this many silhouette columns the shape is too small to judge.
MIN_COLUMNS = 24


@dataclass(frozen=True)
class Heading:
    """Where the front of the drawn car is, and why we think so."""

    front: str            # "left" or "right"
    decided: bool         # False → no clear evidence; ``front`` is the default
    slope: float          # +1 front-left … -1 front-right
    hood: float           # same sign convention
    score: float

    def as_metadata(self) -> dict[str, object]:
        return {
            "drawingFront": self.front,
            "drawingFrontDecided": self.decided,
            "drawingFrontScore": round(self.score, 3),
            "drawingFrontSlope": round(self.slope, 3),
            "drawingFrontHood": round(self.hood, 3),
        }


DEFAULT = Heading(front="left", decided=False, slope=0.0, hood=0.0, score=0.0)


def _balance(left: float, right: float) -> float:
    total = left + right
    return 0.0 if total <= 0 else (left - right) / total


def top_profile(mask: np.ndarray, bins: int = BINS) -> np.ndarray | None:
    """Silhouette height per column, 0 at the lowest pixel and 1 at the roof.

    Outline drawings are filled first, so a car drawn as a closed line gives
    the same profile as a filled one. Returns ``None`` for an empty mask.
    """
    mask = binary_fill_holes(np.asarray(mask, dtype=bool))
    columns = np.flatnonzero(mask.any(axis=0))
    rows = np.flatnonzero(mask.any(axis=1))
    if len(columns) < MIN_COLUMNS or len(rows) < 2:
        return None
    mask = mask[rows[0]:rows[-1] + 1, columns[0]:columns[-1] + 1]
    height, width = mask.shape
    # First filled row per column; empty columns (gaps between parts) count as
    # height 0 so they read as "low", never as roof.
    first = np.where(mask.any(axis=0), mask.argmax(axis=0), height)
    heights = (height - first) / height
    edges = np.linspace(0, width, bins + 1).astype(int)
    profile = np.array([heights[a:max(b, a + 1)].max() for a, b in zip(edges[:-1], edges[1:])])
    peak = profile.max()
    return None if peak <= 0 else profile / peak


def _run_from(profile: np.ndarray, below: float) -> int:
    """Length of the run of columns under `below`, counted from index 0."""
    above = np.flatnonzero(profile >= below)
    return int(above[0]) if len(above) else len(profile)


def _slope_width(profile: np.ndarray) -> int:
    """Columns between leaving the body level and reaching the roof level."""
    start = _run_from(profile, BODY_LEVEL)
    roof = _run_from(profile, ROOF_LEVEL)
    return max(roof - start, 0)


def detect_front(mask: np.ndarray) -> Heading:
    """Guess which side of a side-view car silhouette is the front."""
    profile = top_profile(mask)
    if profile is None:
        return DEFAULT
    reverse = profile[::-1]

    slope = _balance(_slope_width(profile), _slope_width(reverse))
    hood = _balance(_run_from(profile, BODY_LEVEL), _run_from(reverse, BODY_LEVEL))
    score = 0.6 * slope + 0.4 * hood

    contradicted = max(slope, hood) > CONTRADICTION and min(slope, hood) < -CONTRADICTION
    if contradicted:
        if abs(slope) >= STRONG_SLOPE and abs(hood) < MILD_HOOD:
            return Heading("left" if slope > 0 else "right", True, slope, hood, slope)
        return Heading("left", False, slope, hood, score)
    if score <= -FLIP_THRESHOLD:
        return Heading("right", True, slope, hood, score)
    return Heading("left", score >= FLIP_THRESHOLD, slope, hood, score)


def orient_drawing(image: "Image.Image") -> "tuple[Image.Image, Heading]":
    """Mirror a cut-out RGBA drawing so its front ends up on the left.

    Mirroring the input (rather than turning the mesh afterwards) keeps every
    later step consistent for free: Hunyuan builds the nose at ``+Z`` and the
    colour projection reads the same mirrored pixels.
    """
    from PIL import ImageOps

    heading = detect_front(np.asarray(image.getchannel("A")) > 127)
    if heading.front == "right":
        return ImageOps.mirror(image), heading
    return image, heading
