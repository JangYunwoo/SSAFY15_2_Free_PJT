"""Put a generated mesh into the coordinate conventions the platform promises.

Every GLB this worker uploads is guaranteed to be:

  * **Y-up**, with the vehicle's **front facing +Z**,
  * resting on the ground plane — the lowest vertex sits exactly at ``y = 0``,
  * centred on X and Z,
  * measured in **metres**.

Why we may assume the incoming axes rather than detect them
-----------------------------------------------------------
Hunyuan3D-2mv emits its mesh in a fixed frame, and the reference project
depends on that frame in two independent places:

  * ``3-design/tools/hunyuan-local/photo_colors.py:17-23`` — the ``BASES``
    table projects the *front* photograph along camera direction ``(0, 0, 1)``
    with image-right ``(1, 0, 0)``, and ``project_colors`` builds its image
    plane from ``(vertices @ right, -vertices[:, 1])``. Using ``-Y`` as the
    image's downward axis is only correct if world ``+Y`` is up; using ``+Z``
    as the front camera direction is only correct if the subject faces ``+Z``.
    Those projections verifiably land the red front photo on the ``+Z`` pole
    of a sphere (see that project's `test_photo_colors.py`).
  * ``3-design/src/generate/local.ts:26`` — "The mesh arrives facing +Z".

So the mesh is already Y-up; what it lacks is a floor, an origin, and a unit.
Which end is the front, and which axis is the length, are settled before this
module runs: `heading` mirrors a right-facing drawing and `frame` turns the
mesh so the drawing's left is +Z. Nothing here rotates. It runs after colour projection, but the
colours live on the vertices and a rigid rotation keeps vertex order, so they
travel with the geometry.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import trimesh

#: Default slack for the floor-contact check: 0.1 mm at car scale.
FLOOR_TOLERANCE_M = 1e-4

#: Slack for "centred on X and Z" and "Z extent equals the target length".
#: Same order as the floor check: anything larger is a bug, not rounding.
ORIGIN_TOLERANCE_M = 1e-3

#: A raw provider mesh outside this span is garbage, not a car at an odd
#: unit: Hunyuan emits roughly a unit cube. Scaling a 1e-9 speck up to 4.3 m
#: would "succeed" and ship noise.
MIN_RAW_EXTENT = 1e-6
MAX_RAW_EXTENT = 1e6

#: Bounding box of the built-in starter car (``frontend/src/game/car.js``,
#: wheels included). Its width-to-length ratio is the reference shape a thin
#: generated car is widened back to.
DEFAULT_CAR_WIDTH_M = 1.70
DEFAULT_CAR_LENGTH_M = 2.68
DEFAULT_CAR_WIDTH_RATIO = DEFAULT_CAR_WIDTH_M / DEFAULT_CAR_LENGTH_M

#: Width bounds the backend validator enforces on every vehicle GLB
#: (``vehicle_templates`` seed, ``V7__seed_mvp3.sql``). Below the minimum the
#: width is a failed guess, not a design; the maximum is never exceeded.
MIN_VEHICLE_WIDTH_M = 1.0
MAX_VEHICLE_WIDTH_M = 2.8


class MeshError(ValueError):
    """The mesh cannot be normalised — a content fault, never retryable."""


@dataclass(frozen=True)
class Dimensions:
    """Bounding-box measurements, in metres, taken *after* normalisation."""

    width_m: float
    height_m: float
    length_m: float
    scale_factor: float

    def as_payload(self) -> dict[str, float]:
        """The three fields the backend's `complete` call expects."""
        return {
            "widthM": round(self.width_m, 4),
            "heightM": round(self.height_m, 4),
            "lengthM": round(self.length_m, 4),
        }


def _vertices(mesh: trimesh.Trimesh) -> np.ndarray:
    vertices = np.asarray(mesh.vertices, dtype=np.float64)
    if vertices.ndim != 2 or vertices.shape[1] != 3:
        raise MeshError("mesh vertices are not an (N, 3) array")
    return vertices


def measure(mesh: trimesh.Trimesh) -> tuple[float, float, float]:
    """Axis-aligned extents as ``(width_x, height_y, length_z)``."""
    vertices = _vertices(mesh)
    if len(vertices) == 0:
        raise MeshError("mesh has no vertices")
    low = vertices.min(axis=0)
    high = vertices.max(axis=0)
    span = high - low
    return float(span[0]), float(span[1]), float(span[2])


def normalize_vehicle(
    mesh: trimesh.Trimesh, target_length_m: float, *, max_width_ratio: float | None = None,
    preserve_proportions: bool = False,
) -> tuple[trimesh.Trimesh, Dimensions]:
    """Return a copy of `mesh` in platform conventions, plus its measurements.

    The transform is a translate → uniform scale → translate chain, applied in
    that order for reasons given inline. The caller's mesh is never mutated:
    the colour array produced earlier is indexed by vertex, and silently
    re-ordering or re-processing vertices would invalidate it, so we only ever
    `copy()` and `apply_transform`, both of which preserve vertex order and
    count.
    """
    if target_length_m <= 0:
        raise MeshError(f"target length must be positive, got {target_length_m}")

    vertices = _vertices(mesh)
    if len(vertices) == 0 or len(np.asarray(mesh.faces)) == 0:
        raise MeshError("mesh is empty (no vertices or no faces)")
    if not np.isfinite(vertices).all():
        raise MeshError("mesh contains non-finite vertices (NaN or infinity)")

    working = mesh.copy()

    # 0. No turning here. Which way the car faces is settled before colour
    #    transfer (`frame` turns the mesh so the drawing's left is +Z). Turning
    #    by "longer axis = length" used to live here, but Hunyuan's invented
    #    depth is often longer than the drawn profile, so that rule turned
    #    correctly aligned cars sideways again. A too-deep car is narrowed by
    #    the width cap in 2b instead.
    span = vertices.max(axis=0) - vertices.min(axis=0)
    if span[0] <= 0 or span[2] <= 0:
        raise MeshError("mesh has zero extent along X or Z; cannot scale to a length")
    if float(span.max()) < MIN_RAW_EXTENT or float(span.max()) > MAX_RAW_EXTENT:
        raise MeshError(f"raw mesh extent {float(span.max()):.3g} is outside [{MIN_RAW_EXTENT}, {MAX_RAW_EXTENT}]")

    low = vertices.min(axis=0)
    high = vertices.max(axis=0)
    span = high - low

    # 1. Centre on X and Z but *not* on Y. The vehicle template positions
    #    wheels, seats and camera rigs relative to the model origin, so the
    #    model must sit on the origin in plan view. Y is handled in step 3,
    #    because "centred vertically" and "standing on the floor" conflict.
    centre_xz = np.array([(low[0] + high[0]) / 2.0, 0.0, (low[2] + high[2]) / 2.0])
    working.apply_translation(-centre_xz)

    # 2. One uniform factor converts Hunyuan's unitless output to metres.
    #    Uniform, never per-axis: a per-axis fit to a template bounding box
    #    would stretch the car and is visible immediately as a wrong-looking
    #    vehicle. Length (Z) is the anchor because it is the dimension users
    #    and the template actually specify ("a 4.3 m car").
    scale_factor = float(target_length_m / span[2])
    working.apply_scale(scale_factor)

    # 2b. The one exception to "uniform": a single drawing says nothing about
    #     width, so the model guesses, and it often guesses a car too fat for
    #     the template. Narrow X alone down to the cap rather than fail a car
    #     whose silhouette is fine.
    if max_width_ratio is not None:
        max_width = max_width_ratio * target_length_m
        width = float(span[0]) * scale_factor
        if width > max_width:
            working.apply_transform(np.diag([max_width / width, 1.0, 1.0, 1.0]))

    # 2c. The opposite guess: a single side drawing hides the car's width, and
    #     the model sometimes extrudes it into a sliver (0.1 m wide). That is
    #     the model's fault, not the player's, so widen X alone back to the
    #     starter car's proportions. The mesh is already centred on X, so a
    #     scale about the origin keeps it centred; Y and Z are untouched.
    width = measure(working)[0]
    if width < MIN_VEHICLE_WIDTH_M and not preserve_proportions:
        target_width = min(DEFAULT_CAR_WIDTH_RATIO * target_length_m, MAX_VEHICLE_WIDTH_M)
        working.apply_transform(np.diag([target_width / width, 1.0, 1.0, 1.0]))

    # 3. Drop the mesh onto the ground *after* scaling — scaling about the
    #    origin moves Y, so flooring first would be undone here. The lowest
    #    vertex becomes exactly y = 0, which is what the viewer, the physics
    #    ground plane and the backend validator all assume.
    scaled = _vertices(working)
    working.apply_translation(np.array([0.0, -float(scaled[:, 1].min()), 0.0]))

    width_m, height_m, length_m = measure(working)
    return working, Dimensions(
        width_m=width_m,
        height_m=height_m,
        length_m=length_m,
        scale_factor=scale_factor,
    )


def assert_conventions(
    mesh: trimesh.Trimesh,
    tolerance: float = FLOOR_TOLERANCE_M,
    *,
    target_length_m: float | None = None,
    origin_tolerance: float = ORIGIN_TOLERANCE_M,
) -> list[str]:
    """List every convention the mesh breaks; empty list means it is shippable.

    Run immediately before upload. The backend validates the same properties
    and would mark the job FAILED; catching it here turns a wasted round trip
    into a precise, non-retryable error message.
    """
    violations: list[str] = []
    try:
        vertices = _vertices(mesh)
    except MeshError as error:
        return [str(error)]

    faces = np.asarray(mesh.faces)
    if len(vertices) == 0:
        violations.append("mesh has no vertices")
    if faces.size == 0:
        violations.append("mesh has no faces")
    if len(vertices) == 0 or faces.size == 0:
        return violations

    if not np.isfinite(vertices).all():
        bad = int((~np.isfinite(vertices)).any(axis=1).sum())
        violations.append(f"mesh contains {bad} non-finite vertices (NaN or infinity)")
        return violations  # every further measurement would be meaningless

    floor = float(vertices[:, 1].min())
    if abs(floor) > tolerance:
        violations.append(
            f"floor contact broken: lowest vertex is at y={floor:.6f}, expected 0 "
            f"(tolerance {tolerance})"
        )

    low = vertices.min(axis=0)
    high = vertices.max(axis=0)
    span = high - low
    for axis, name in enumerate(("width (X)", "height (Y)", "length (Z)")):
        if span[axis] <= 0:
            violations.append(f"mesh is degenerate: zero {name} extent")

    # The vehicle template places wheels, seat and camera relative to the
    # origin, so an off-centre car drives with its body beside its wheels.
    centre_x = float((low[0] + high[0]) / 2.0)
    centre_z = float((low[2] + high[2]) / 2.0)
    if abs(centre_x) > origin_tolerance or abs(centre_z) > origin_tolerance:
        violations.append(
            f"origin broken: bounding box centred at x={centre_x:.6f}, z={centre_z:.6f}, "
            f"expected 0 (tolerance {origin_tolerance})"
        )
    if target_length_m is not None and abs(float(span[2]) - target_length_m) > origin_tolerance:
        violations.append(
            f"length (Z) is {float(span[2]):.6f} m, expected {target_length_m} m"
        )
    return violations
