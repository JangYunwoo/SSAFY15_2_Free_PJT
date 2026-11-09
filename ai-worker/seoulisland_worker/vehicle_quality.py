"""Decide whether a free-form generated mesh still reads as a car.

`glb_check` proves a GLB is *valid*: finite, on the floor, inside the size
bounds, within budget. A melted mould passes all of that. This gate asks the
question the player asks — "is that my car?" — with measurements cheap enough
to run on every job and simple enough to test without a GPU:

  ``EMPTY`` / ``NON_FINITE`` / ``TOO_FEW_FACES``
      nothing usable came back at all;
  ``TOO_FLAT`` / ``TOO_TALL``
      height over length outside what any drawn car has (a pancake, a tower);
  ``TOO_THIN`` / ``TOO_WIDE``
      width over length outside the same — the sliver and the square lump
      `normalize` used to stretch or squash silently;
  ``FRAGMENTED``
      the surface falls apart into separate lumps (voxel components);
  ``SILHOUETTE_MISMATCH``
      seen from the side, the mesh does not look like the drawing;
  ``SILHOUETTE_LUMPY``
      the side view filled in what the drawing left open (wheel clearance,
      gaps) — the "blob" failure;
  ``NO_WHEELS``
      the side view stands on one solid run instead of separate wheels.

The side checks need the mesh in the drawing's frame (``frame`` does that for
a lone garage drawing), so for multi-view photo jobs only the frame-free checks
run. Every metric is reported, pass or fail, so thresholds can be tuned from
real jobs' metadata rather than guessed again.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np
import trimesh
from scipy.ndimage import binary_dilation, label

from .drawing import Drawing, filled_mask
from .frame import _fit, _iou, left_view_silhouette
from .vehicle_template import wheel_columns

GATE_VERSION = "vehicle-quality-v2"

MIN_FACES = 500
HEIGHT_RATIO = (0.18, 0.80)
WIDTH_RATIO = (0.15, 0.95)
MIN_SILHOUETTE_IOU = 0.70
MAX_FILL_EXCESS = 0.15
MAX_FILL_WITHOUT_DRAWING = 0.95
# 그림 윤곽이 상자를 거의 다 채움 = 흰 판이 없어 배경을 못 걸러낸 사진 (실제 차 옆모습은 0.6~0.85).
# 이 기준(직사각형)과 비교하면 멀쩡한 차도 IoU = 차 채움(~0.69) 이라 늘 SILHOUETTE_MISMATCH 였다 (1108 #3 현실 세트 9/9)
DEGENERATE_DRAWING_FILL = 0.97
MIN_LARGEST_SHARE = 0.80
MAX_SIGNIFICANT_COMPONENTS = 3
SIGNIFICANT_SHARE = 0.02

#: Voxel edge for the fragmentation check, as a share of the longest extent.
VOXEL_SHARE = 1 / 40
SURFACE_SAMPLES = 20000

#: Floaters: components below this share of all faces are dropped, the same
#: rule as upstream's `FloaterRemover` (pymeshlab, ``nbfaceratio=0.005``) —
#: except components standing in the wheel zone, which are what a separately
#: modelled wheel looks like and must never be thrown away.
FLOATER_SHARE = 0.005
WHEEL_ZONE = 0.45


@dataclass
class QualityReport:
    passed: bool
    failures: list[str] = field(default_factory=list)
    metrics: dict[str, Any] = field(default_factory=dict)
    checks: list[str] = field(default_factory=list)

    def as_metadata(self) -> dict[str, Any]:
        return {
            "version": GATE_VERSION,
            "passed": self.passed,
            "failures": list(self.failures),
            "checks": list(self.checks),
            "metrics": dict(self.metrics),
        }


def _voxel_components(mesh: trimesh.Trimesh) -> tuple[int, float]:
    """Significant spatial components and the largest one's share of occupied voxels.

    Topological components would count every separately modelled part (a
    wheel, a bumper, each panel of the template) as a fragment. Voxels with a
    one-cell dilation join parts that touch or nearly touch, so only lumps
    that float apart count.
    """
    points, _ = trimesh.sample.sample_surface(mesh, SURFACE_SAMPLES, seed=0)
    points = np.vstack((points, np.asarray(mesh.vertices)))
    low = points.min(axis=0)
    span = points.max(axis=0) - low
    edge = max(float(span.max()) * VOXEL_SHARE, 1e-9)
    cells = np.floor((points - low) / edge).astype(int)
    shape = cells.max(axis=0) + 1
    grid = np.zeros(shape, dtype=bool)
    grid[cells[:, 0], cells[:, 1], cells[:, 2]] = True
    grown = binary_dilation(grid, structure=np.ones((3, 3, 3), dtype=bool))
    labels, count = label(grown, structure=np.ones((3, 3, 3), dtype=bool))
    if count == 0:
        return 0, 0.0
    sizes = np.bincount(labels[grid], minlength=count + 1)[1:]
    total = float(sizes.sum())
    significant = int((sizes / total >= SIGNIFICANT_SHARE).sum())
    return significant, float(sizes.max() / total)


def evaluate(mesh: trimesh.Trimesh, drawing: Drawing | None, *, side_view: bool) -> QualityReport:
    """Measure `mesh` (Y-up, length along Z) and decide whether it is a car.

    `side_view` says the mesh has been turned into the drawing's frame, so the
    side silhouette checks are meaningful.
    """
    report = QualityReport(passed=False)
    vertices = np.asarray(mesh.vertices, dtype=np.float64)
    faces = np.asarray(mesh.faces)
    metrics = report.metrics
    metrics["faceCount"] = int(len(faces))
    if vertices.ndim != 2 or len(vertices) == 0 or len(faces) == 0:
        report.failures.append("EMPTY")
        return report
    if not np.isfinite(vertices).all():
        report.failures.append("NON_FINITE")
        return report
    if len(faces) < MIN_FACES:
        report.failures.append("TOO_FEW_FACES")

    span = vertices.max(axis=0) - vertices.min(axis=0)
    report.checks.append("components")
    significant, largest = _voxel_components(mesh)
    metrics["significantComponents"] = significant
    metrics["largestComponentShare"] = round(largest, 4)
    if largest < MIN_LARGEST_SHARE or significant > MAX_SIGNIFICANT_COMPONENTS:
        report.failures.append("FRAGMENTED")

    if side_view:
        length = float(span[2])
        if length <= 0:
            report.failures.append("EMPTY")
            return report
        report.checks.append("proportions")
        height_ratio = float(span[1]) / length
        width_ratio = float(span[0]) / length
        metrics["heightRatio"] = round(height_ratio, 4)
        metrics["widthRatio"] = round(width_ratio, 4)
        if height_ratio < HEIGHT_RATIO[0]:
            report.failures.append("TOO_FLAT")
        elif height_ratio > HEIGHT_RATIO[1]:
            report.failures.append("TOO_TALL")
        if width_ratio < WIDTH_RATIO[0]:
            report.failures.append("TOO_THIN")
        elif width_ratio > WIDTH_RATIO[1]:
            report.failures.append("TOO_WIDE")

        report.checks.append("side-silhouette")
        seen_raw = left_view_silhouette(mesh)
        seen = _fit(seen_raw)
        mesh_fill = 0.0 if seen is None else float(seen.mean())
        metrics["silhouetteFill"] = round(mesh_fill, 4)
        mesh_wheels = len(wheel_columns(seen_raw))
        metrics["meshWheelRuns"] = mesh_wheels
        if mesh_wheels < 2:
            report.failures.append("NO_WHEELS")
        reference = _fit(filled_mask(drawing)) if drawing is not None else None
        if reference is not None and float(reference.mean()) >= DEGENERATE_DRAWING_FILL:
            metrics["drawingIgnored"] = "background-not-separated"
            drawing = None  # 비교할 윤곽이 없다: 그림 없는 경우처럼 덩어리 검사만
        if drawing is not None:
            iou = 0.0 if seen is None or reference is None else _iou(seen, reference)
            drawn_fill = 0.0 if reference is None else float(reference.mean())
            metrics["silhouetteIoU"] = round(iou, 4)
            metrics["drawingFill"] = round(drawn_fill, 4)
            metrics["drawingWheelRuns"] = len(wheel_columns(drawing.mask))
            if iou < MIN_SILHOUETTE_IOU:
                report.failures.append("SILHOUETTE_MISMATCH")
            if mesh_fill - drawn_fill > MAX_FILL_EXCESS:
                report.failures.append("SILHOUETTE_LUMPY")
        elif mesh_fill > MAX_FILL_WITHOUT_DRAWING:
            report.failures.append("SILHOUETTE_LUMPY")

    report.passed = not report.failures
    return report


def remove_floaters(mesh: trimesh.Trimesh) -> tuple[trimesh.Trimesh, dict[str, Any]]:
    """Drop tiny disconnected bits, keeping anything that could be a wheel.

    Replaces upstream's `FloaterRemover`, which deletes every component below
    0.5 % of the faces — a separately modelled wheel on a coarse mesh can be
    that small, and losing it is how a car ends up with three wheels.
    A component is kept when it is big enough *or* sits in the lower
    `WHEEL_ZONE` of the height inside the footprint of the big components.
    """
    faces = np.asarray(mesh.faces)
    if len(faces) == 0:
        return mesh, {"floaterComponents": 0, "floaterFacesRemoved": 0, "wheelZoneComponentsKept": 0}
    merged = mesh.copy()
    merged.merge_vertices()
    labels = trimesh.graph.connected_component_labels(merged.face_adjacency, node_count=len(merged.faces))
    counts = np.bincount(labels)
    big = counts / len(merged.faces) >= FLOATER_SHARE
    big[int(counts.argmax())] = True
    vertices = np.asarray(merged.vertices)
    body_points = vertices[np.unique(merged.faces[big[labels]])]
    low, high = vertices.min(axis=0), vertices.max(axis=0)
    zone_top = low[1] + WHEEL_ZONE * (high[1] - low[1])
    foot_low, foot_high = body_points.min(axis=0), body_points.max(axis=0)
    margin = 0.05 * (foot_high - foot_low)

    keep = np.ones(len(merged.faces), dtype=bool)
    removed = kept_for_wheels = 0
    for component in np.flatnonzero(counts):
        if big[component]:
            continue
        members = labels == component
        points = vertices[np.unique(merged.faces[members])]
        centre = points.mean(axis=0)
        in_zone = (
            centre[1] <= zone_top
            and foot_low[0] - margin[0] <= centre[0] <= foot_high[0] + margin[0]
            and foot_low[2] - margin[2] <= centre[2] <= foot_high[2] + margin[2]
        )
        if in_zone:
            kept_for_wheels += 1
            continue
        keep[members] = False
        removed += 1
    info = {
        "floaterComponents": removed,
        "floaterFacesRemoved": int((~keep).sum()),
        "wheelZoneComponentsKept": kept_for_wheels,
    }
    if keep.all():
        return mesh, info
    cleaned = merged.submesh([np.flatnonzero(keep)], append=True, repair=False)
    return cleaned, info
