"""Deterministic foreground (vehicle) estimation — no model, no randomness.

The photo MVP asks for a car photographed *inside* the frame against its
surroundings, so the frame border is background by assumption:

1. **Background model**: every opaque pixel in a `BORDER_PX` frame, in
   CIELAB, rounded to whole units and de-duplicated. A KD-tree over those
   colours gives each pixel its distance to the *nearest* background colour,
   which handles a sky gradient above a road (the side borders sample every
   row) where a single mean would not.
2. **Foreground**: distance > `FOREGROUND_DELTA_E`, plus nothing transparent.
   A 3×3 opening (noise, JPEG ringing) and closing (thin gaps), then holes
   filled — sky seen through a window is still the car.
3. **Components** (`scipy.ndimage.label`, 4-connectivity) below
   `NOISE_SHARE` of the frame are ignored. Then, in this order:

   * none left                                   → ``NO_VEHICLE_FOUND``
   * the main component touches ≥ 3 frame edges   → ``NO_VEHICLE_FOUND``
     (the "foreground" is really the background or the car is cropped, so
     the border model is wrong)
   * a second component ≥ `MULTIPLE_RATIO` of the largest and ≥
     `MULTIPLE_MIN_SHARE` of the frame          → ``MULTIPLE_VEHICLES``
   * largest < `MIN_VEHICLE_SHARE` of the frame, or its bounding box's long
     side < `MIN_VEHICLE_SPAN` of the frame's  → ``VEHICLE_TOO_SMALL``

Known limitation: a car that fills the frame edge to edge, or a background
with the car's own colour on the border, is refused rather than guessed.
On real photos that is most white, black and grey cars (a white wall or a
grey road on the border), so when a **saliency mask** is available
(`saliency.py`, U2Net via rembg) it replaces steps 1–2:

* foreground = saliency ≥ `SALIENCY_THRESHOLD`; steps 3's cleaning and
  component checks are the same, except that only a component touching all
  four edges is "unclear" (a close-up that crops the bumpers is still a car);
* a salient object that is not car-shaped — convex-hull solidity below
  `SOLIDITY_MIN` (a building behind a tiny car; measured: cars 0.85–0.97,
  side views lowest because of the wheel arches) — is refused as
  ``NO_VEHICLE_FOUND / not-vehicle``. It is a heuristic, not a car detector;
* `certainty` (mean saliency inside the mask, 0..1) stands in for the border
  colour separation in the confidence score.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from scipy import ndimage
from scipy.spatial import cKDTree

from .errors import AnalysisFailure

BORDER_PX = 6
FOREGROUND_DELTA_E = 12.0
MORPH_ITERATIONS = 2
NOISE_SHARE = 0.004
MULTIPLE_RATIO = 0.35
MULTIPLE_MIN_SHARE = 0.02
MIN_VEHICLE_SHARE = 0.06
MIN_VEHICLE_SPAN = 0.35
SALIENCY_THRESHOLD = 0.5
SOLIDITY_MIN = 0.83

_SQUARE = np.ones((3, 3), dtype=bool)


@dataclass(frozen=True)
class Foreground:
    """The single vehicle region and how it was separated."""

    mask: np.ndarray               # (H, W) bool, filled vehicle component
    background_distance: np.ndarray  # (H, W) ΔE76 to the nearest border colour
    bbox: tuple[int, int, int, int]  # row0, row1 (exclusive), col0, col1 (exclusive)
    coverage: float                # mask share of the frame
    second_ratio: float            # second component area / largest (0 when alone)
    background_colors: int
    method: str = "border"         # "border" (colour model) | "saliency" (U2Net mask)
    certainty: float | None = None  # saliency only: mean mask probability mapped to 0..1
    solidity: float | None = None   # saliency only: area / convex hull area

    def as_metadata(self) -> dict[str, object]:
        row0, row1, col0, col1 = self.bbox
        height, width = self.mask.shape
        return {
            "coverage": round(self.coverage, 4),
            "bbox": [round(col0 / width, 4), round(row0 / height, 4), round(col1 / width, 4), round(row1 / height, 4)],
            "secondComponentRatio": round(self.second_ratio, 4),
            "backgroundColors": self.background_colors,
            "foregroundDeltaE": FOREGROUND_DELTA_E,
            "method": self.method,
            **({"certainty": round(self.certainty, 4)} if self.certainty is not None else {}),
            **({"solidity": round(self.solidity, 4)} if self.solidity is not None else {}),
        }


def _border(values: np.ndarray, width: int) -> np.ndarray:
    return np.concatenate([
        values[:width].reshape(-1, *values.shape[2:]),
        values[-width:].reshape(-1, *values.shape[2:]),
        values[width:-width, :width].reshape(-1, *values.shape[2:]),
        values[width:-width, -width:].reshape(-1, *values.shape[2:]),
    ])


def background_distance(lab: np.ndarray, opaque: np.ndarray) -> tuple[np.ndarray, int]:
    """ΔE76 of every pixel to the nearest opaque border colour (0 for transparent)."""
    height, width = opaque.shape
    border_lab = _border(lab, BORDER_PX)
    border_opaque = _border(opaque, BORDER_PX)
    samples = border_lab[border_opaque]
    if samples.size == 0:
        # A cut-out whose whole border is transparent: alpha is the segmentation.
        distance = np.where(opaque, 100.0, 0.0)
        return distance, 0
    palette = np.unique(np.round(samples), axis=0)
    distance, _ = cKDTree(palette).query(lab.reshape(-1, 3))
    distance = distance.reshape(height, width)
    distance[~opaque] = 0.0
    return distance, int(len(palette))


def _solidity(mask: np.ndarray) -> float:
    """Mask area over its convex hull area (1 for a convex blob)."""
    rows, cols = np.nonzero(mask)
    if rows.size < 3:
        return 1.0
    from scipy.spatial import ConvexHull, QhullError

    try:
        hull = ConvexHull(np.column_stack([cols, rows]).astype(np.float64))
    except QhullError:
        return 1.0
    return float(min(1.0, mask.sum() / max(hull.volume, 1.0)))


def find_vehicle(lab: np.ndarray, opaque: np.ndarray, saliency: np.ndarray | None = None) -> Foreground:
    """Return the single vehicle region or raise the user-facing reason why not.

    `saliency` (H, W) in 0..1 replaces the border colour model when given.
    """
    height, width = opaque.shape
    total = float(height * width)
    distance, palette_size = background_distance(lab, opaque)

    if saliency is not None:
        raw = (np.asarray(saliency) >= SALIENCY_THRESHOLD) & opaque
    else:
        raw = (distance > FOREGROUND_DELTA_E) & opaque
    cleaned = ndimage.binary_opening(raw, structure=_SQUARE, iterations=MORPH_ITERATIONS)
    cleaned = ndimage.binary_closing(cleaned, structure=_SQUARE, iterations=MORPH_ITERATIONS)
    cleaned = ndimage.binary_fill_holes(cleaned) & opaque

    labels, count = ndimage.label(cleaned)
    if count == 0:
        raise AnalysisFailure("NO_VEHICLE_FOUND", "no-foreground", "nothing differs from the background")
    areas = np.bincount(labels.ravel(), minlength=count + 1)[1:].astype(np.float64)
    # Stable order: area descending, label ascending on ties.
    order = sorted(range(count), key=lambda index: (-areas[index], index))
    kept = [index for index in order if areas[index] / total >= NOISE_SHARE]
    if not kept:
        raise AnalysisFailure(
            "NO_VEHICLE_FOUND", "no-foreground",
            f"largest foreground blob is {areas[order[0]] / total:.4f} of the frame",
        )

    main = kept[0]
    mask = labels == main + 1
    rows = np.flatnonzero(mask.any(axis=1))
    cols = np.flatnonzero(mask.any(axis=0))
    row0, row1, col0, col1 = int(rows[0]), int(rows[-1]) + 1, int(cols[0]), int(cols[-1]) + 1
    touches = sum((row0 == 0, row1 == height, col0 == 0, col1 == width))
    if touches >= (4 if saliency is not None else 3):
        raise AnalysisFailure(
            "NO_VEHICLE_FOUND", "foreground-unclear",
            f"the foreground touches {touches} frame edges; the background could not be separated",
        )

    coverage = areas[main] / total
    second_ratio = areas[kept[1]] / areas[main] if len(kept) > 1 else 0.0
    if len(kept) > 1 and second_ratio >= MULTIPLE_RATIO and areas[kept[1]] / total >= MULTIPLE_MIN_SHARE:
        raise AnalysisFailure(
            "MULTIPLE_VEHICLES", "multiple-foreground",
            f"second foreground object is {second_ratio:.2f}x the largest",
        )
    solidity = certainty = None
    if saliency is not None:
        solidity = _solidity(mask)
        if solidity < SOLIDITY_MIN:
            raise AnalysisFailure(
                "NO_VEHICLE_FOUND", "not-vehicle",
                f"salient object has solidity {solidity:.2f}, not a car shape",
            )
        certainty = float(np.clip((float(np.asarray(saliency)[mask].mean()) - 0.5) / 0.45, 0.0, 1.0))
    span = max((row1 - row0) / height, (col1 - col0) / width)
    if coverage < MIN_VEHICLE_SHARE or span < MIN_VEHICLE_SPAN:
        raise AnalysisFailure(
            "VEHICLE_TOO_SMALL", "too-small",
            f"vehicle covers {coverage:.3f} of the frame (span {span:.2f})",
        )

    return Foreground(
        mask=mask,
        background_distance=distance,
        bbox=(row0, row1, col0, col1),
        coverage=float(coverage),
        second_ratio=float(second_ratio),
        background_colors=palette_size,
        method="saliency" if saliency is not None else "border",
        certainty=certainty,
        solidity=solidity,
    )
