"""Where the wheels of a generated car body are, so the game can swap in stable default wheels.

A Hunyuan body is one fused mesh: the wheels it made are part of the same
surface as the panels. The player may still pick "stable default wheels", so
the game needs to know which vertices are the generated wheels (to hide them)
and where the axles are (to put the default wheels back in the same places).

This is a rule, not a detector. It reuses what the quality gate already
trusts — the separate runs where the side silhouette touches the ground
(`vehicle_template.wheel_columns`) — and marks every vertex inside the wheel
disc seen from the side (a circle standing on the floor at each run). Anything
doubtful (fewer than two runs, more than four, an implausible radius, too few
or too many marked vertices) returns no mask; the game then keeps the
generated wheels and does not offer the swap. Nothing here can fail a job.

Runs on the mesh in its final frame (`y-up; front=+z; floor=y0; units=m`), so
the axle positions are GLB coordinates the game can use as they are.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np
import trimesh

from .appearance import WHEEL_ATTRIBUTE  # 1 = generated wheel, 0 = body
from .frame import left_view_silhouette

BAND = 0.12                      # bottom share of the silhouette height that counts as "touching the ground"
MIN_RUN_SHARE = 0.03             # a run narrower than this share of the length is noise
RADIUS_OF_LENGTH = (0.04, 0.20)  # plausible wheel radius for a car of this length
MASKED_SHARE = (0.005, 0.40)     # plausible share of vertices that belong to the wheels
MARGIN = 1.25                    # slack around the wheel circle, so the whole tyre edge goes with the wheel
MAX_RUNS = 4


@dataclass
class WheelZone:
    ok: bool
    mask: np.ndarray | None = None
    axles: list[dict[str, float]] = field(default_factory=list)
    track_half: float = 0.0
    runs: int = 0
    reason: str = ""

    def as_extras(self) -> dict[str, Any]:
        """What the GLB scene declares (`extras.seoulislandVehicle.wheelMask`)."""
        if not self.ok:
            return {"ok": False, "runs": self.runs, "reason": self.reason}
        return {
            "ok": True,
            "attribute": WHEEL_ATTRIBUTE,
            "runs": self.runs,
            "axles": self.axles,
            "trackHalf": round(self.track_half, 4),
        }


def _runs(columns: np.ndarray) -> list[tuple[int, int]]:
    out, start = [], None
    for i, on in enumerate(columns):
        if on and start is None:
            start = i
        elif not on and start is not None:
            out.append((start, i))
            start = None
    if start is not None:
        out.append((start, len(columns)))
    return out


def ground_runs(silhouette: np.ndarray, band: float = BAND) -> list[tuple[float, float]]:
    """(centre, width) of each ground-touching run, as shares (0..1) of the image width."""
    rows = np.flatnonzero(silhouette.any(axis=1))
    if len(rows) < 2:
        return []
    height = rows[-1] - rows[0] + 1
    bottom = silhouette[max(rows[-1] - max(int(round(height * band)), 1) + 1, 0):rows[-1] + 1]
    width = silhouette.shape[1]
    minimum = max(int(width * MIN_RUN_SHARE), 1)
    return [(((a + b) / 2) / width, (b - a) / width) for a, b in _runs(bottom.any(axis=0)) if b - a >= minimum]


def wheel_zone(mesh: trimesh.Trimesh) -> WheelZone:
    """Mark the generated wheels of a body in its final frame, or say why not."""
    vertices = np.asarray(mesh.vertices, dtype=np.float64)
    if len(vertices) == 0 or not np.isfinite(vertices).all():
        return WheelZone(False, reason="EMPTY")
    runs = ground_runs(left_view_silhouette(mesh))
    if len(runs) < 2:
        return WheelZone(False, runs=len(runs), reason="NO_WHEEL_RUNS")
    if len(runs) > MAX_RUNS:
        return WheelZone(False, runs=len(runs), reason="TOO_MANY_RUNS")

    z_min, z_max = float(vertices[:, 2].min()), float(vertices[:, 2].max())
    length = z_max - z_min
    floor = float(vertices[:, 1].min())
    if length <= 0:
        return WheelZone(False, runs=len(runs), reason="EMPTY")
    # The "left" camera looks along +X with image-right = world -Z (frame.BASES): share c ↔ z = z_max - c·length.
    # Keep the front-most and the rear-most run: those are the axles a side view can see.
    ordered = sorted(runs)
    picked = [ordered[0], ordered[-1]]
    axles, mask = [], np.zeros(len(vertices), dtype=bool)
    # The width w measured in a bottom band of height h is a chord of the wheel circle, so r = (w²/4 + h²) / 2h
    # (w/2 alone undershoots: the chord is shorter than the diameter).
    band_height = BAND * (float(vertices[:, 1].max()) - floor)
    for centre, width in picked:
        z = z_max - centre * length
        chord = width * length
        radius = max(chord / 2, (chord * chord / 4 + band_height * band_height) / (2 * band_height)) if band_height > 0 else chord / 2
        if not RADIUS_OF_LENGTH[0] * length <= radius <= RADIUS_OF_LENGTH[1] * length:
            return WheelZone(False, runs=len(runs), reason="RADIUS_IMPLAUSIBLE")
        # The wheel disc as seen from the side: only the circle, so the body panels around the arch stay
        inside = (vertices[:, 2] - z) ** 2 + (vertices[:, 1] - floor - radius) ** 2 <= (radius * MARGIN) ** 2
        mask |= inside
        axles.append({"z": round(z, 4), "y": round(floor + radius, 4), "r": round(radius, 4)})

    share = float(mask.mean())
    if not MASKED_SHARE[0] <= share <= MASKED_SHARE[1]:
        return WheelZone(False, runs=len(runs), reason="MASK_SHARE")
    track_half = float(np.abs(vertices[mask, 0]).max())
    return WheelZone(True, mask=mask, axles=sorted(axles, key=lambda a: -a["z"]), track_half=track_half, runs=len(runs))
