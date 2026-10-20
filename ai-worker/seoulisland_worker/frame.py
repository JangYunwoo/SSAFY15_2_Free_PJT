"""Turn Hunyuan's mesh so the garage drawing lies where the rest of the worker expects it.

The garage drawing goes in as Hunyuan's ``"left"`` view, and everything after
generation — ``photo_colors.BASES["left"]`` and ``normalize`` — assumes the
drawing then lies in the Y-Z plane with image-left at ``+Z`` (the front).
Measured on a real Hunyuan3D-2mv turbo run that is not what comes back: the
drawn side profile lies in the X-Y plane and the model invents the depth along
Z. The car came out as its own profile extruded backwards, the profile was
squeezed into the width cap, and the colours were projected onto the wrong
faces.

Rather than hard-code the model's frame (and break again when the checkpoint
or view handling changes), this module measures it: it looks at the mesh from
the "left" camera in each of the four quarter turns about Y and keeps the turn
whose silhouette matches the drawing best. Mirror-image turns give different
silhouettes, so the match also settles which end is the drawing's left.
"""

from __future__ import annotations

import numpy as np
import trimesh
from PIL import Image
from scipy.ndimage import binary_fill_holes

from .photo_colors import BASES, depth_buffer

#: Silhouettes are compared at this size, stretched to fill it, so the score
#: rates shape rather than proportions: the model's invented depth can make
#: the true profile shorter or longer than the drawing.
COMPARE_W, COMPARE_H = 96, 48

#: Raster size for the mesh silhouette.
RASTER = 256

TURNS_DEG = (0, 90, 180, 270)


def _fit(mask: np.ndarray) -> np.ndarray | None:
    """Crop a boolean mask to its content and stretch it to the compare size."""
    rows = np.flatnonzero(mask.any(axis=1))
    columns = np.flatnonzero(mask.any(axis=0))
    if len(rows) < 2 or len(columns) < 2:
        return None
    crop = mask[rows[0]:rows[-1] + 1, columns[0]:columns[-1] + 1]
    image = Image.fromarray(crop.astype(np.uint8) * 255).resize((COMPARE_W, COMPARE_H))
    return np.asarray(image) > 127


def left_view_silhouette(mesh: trimesh.Trimesh) -> np.ndarray:
    """What the "left" camera sees: image-right is world -Z, image-down is -Y."""
    vertices = np.asarray(mesh.vertices, dtype=np.float64)
    right, camera = (np.asarray(v, dtype=np.float64) for v in BASES["left"])
    plane = np.column_stack((vertices @ right, -vertices[:, 1]))
    low = plane.min(axis=0)
    span = np.maximum(plane.max(axis=0) - low, 1e-9)
    uv = (plane - low) / span * (RASTER - 1)
    depth = vertices @ camera
    return np.isfinite(depth_buffer(uv, depth, np.asarray(mesh.faces), RASTER))


def _iou(a: np.ndarray, b: np.ndarray) -> float:
    union = np.logical_or(a, b).sum()
    return 0.0 if union == 0 else float(np.logical_and(a, b).sum() / union)


def align_to_drawing(
    mesh: trimesh.Trimesh, drawing_mask: np.ndarray
) -> tuple[trimesh.Trimesh, dict[str, object]]:
    """Return a copy of `mesh` turned about Y so the drawing faces the "left" camera.

    Vertex order and count are preserved (only `apply_transform`), so this can
    run before colour projection or after it.
    """
    reference = _fit(binary_fill_holes(np.asarray(drawing_mask, dtype=bool)))
    if reference is None:
        return mesh.copy(), {"frameTurnDeg": 0, "frameMatched": False}

    scores: dict[int, float] = {}
    best_turn, best_mesh, best_score = 0, mesh.copy(), -1.0
    for turn in TURNS_DEG:
        candidate = mesh.copy()
        if turn:
            candidate.apply_transform(
                trimesh.transformations.rotation_matrix(np.radians(turn), [0, 1, 0])
            )
        seen = _fit(left_view_silhouette(candidate))
        scores[turn] = 0.0 if seen is None else _iou(seen, reference)
        if scores[turn] > best_score:
            best_turn, best_mesh, best_score = turn, candidate, scores[turn]

    return best_mesh, {
        "frameTurnDeg": best_turn,
        "frameMatched": True,
        "frameIoU": round(best_score, 3),
        "frameIoUByTurn": {str(turn): round(score, 3) for turn, score in scores.items()},
    }
