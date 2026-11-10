"""Fish profile post-processing (8번 공통 생성 플랫폼 — FISH 프로필).

A fish is not a car, so none of the vehicle steps (wheel mask, chassis fit,
paint mask, "front = +Z") apply. What the fish collection (7번 도감) needs
instead, and what this module guarantees for every fish GLB:

  * **Y-up, head = +X** — the body's long axis lies on X and the head points
    to +X (the 2D reference drawings are drawn head-right, too);
  * resting on ``y = 0`` and centred on X and Z;
  * scaled to the species' display length in metres;
  * **left/right symmetric** about the ``z = 0`` plane within the profile's
    ``checks.symmetry.maxAsymmetryRatio``;
  * shipped as **two LODs**: the detailed one (collection viewer) and a world
    one (fish in the sea / on the boat) under the profile's
    ``lod.worldMaxPolygonCount`` · ``lod.worldMaxFileSizeBytes``.

Everything here is plain numpy/scipy so it runs on the CPU in tests with
synthetic meshes; no generation model is involved. The 3D model that made
the raw mesh is recorded by the caller, never assumed here — the pipeline is
model-agnostic on purpose (the Hunyuan3D licence territory question in
`docs/fishing/fishing-collection-design.md` is still open).
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import trimesh
from scipy.spatial import cKDTree

from .photo_colors import export_color_glb

#: Display length when the job does not say (a mackerel-sized fish).
DEFAULT_FISH_LENGTH_M = 0.4

#: Raw meshes outside this span are noise, not a fish at an odd unit.
MIN_RAW_EXTENT = 1e-6
MAX_RAW_EXTENT = 1e6

#: Points sampled for the symmetry check: enough for a stable mean distance,
#: small enough for a KD-tree query in milliseconds.
SYMMETRY_SAMPLES = 4000

#: Percentile of mirror distances used as the asymmetry score.
ASYMMETRY_PERCENTILE = 90

#: Slices along the body for the head/tail decision.
HEAD_SLICES = 20

#: World LOD clustering tries finer grids first and coarsens until it fits.
LOD_GRID_START = 64
LOD_GRID_MIN = 4


class FishRejected(ValueError):
    """The mesh cannot become a fish asset — a content fault, never retryable."""


@dataclass(frozen=True)
class FishLimits:
    """The parts of the FISH profile ``limitConfig`` this module needs."""

    detail_max_polygons: int = 30000
    detail_max_bytes: int = 1572864
    world_max_polygons: int = 3000
    world_max_bytes: int = 512000
    max_asymmetry_ratio: float = 0.08

    @classmethod
    def from_config(cls, config: dict[str, Any] | None) -> "FishLimits":
        config = config if isinstance(config, dict) else {}
        budget = config.get("budget") or {}
        lod = config.get("lod") or {}
        symmetry = (config.get("checks") or {}).get("symmetry") or {}
        default = cls()
        return cls(
            detail_max_polygons=int(budget.get("maxPolygonCount") or default.detail_max_polygons),
            detail_max_bytes=int(budget.get("maxFileSizeBytes") or default.detail_max_bytes),
            world_max_polygons=int(lod.get("worldMaxPolygonCount") or default.world_max_polygons),
            world_max_bytes=int(lod.get("worldMaxFileSizeBytes") or default.world_max_bytes),
            max_asymmetry_ratio=float(symmetry.get("maxAsymmetryRatio") or default.max_asymmetry_ratio),
        )


@dataclass(frozen=True)
class FishLod:
    """One exported level of detail."""

    level: int
    glb: bytes
    polygon_count: int
    sha256: str

    def as_metadata(self) -> dict[str, Any]:
        return {"level": self.level, "polygonCount": self.polygon_count,
                "fileSizeBytes": len(self.glb), "sha256": self.sha256}


@dataclass(frozen=True)
class FishResult:
    """Normalised fish + its LODs + what was measured on the way."""

    mesh: trimesh.Trimesh
    lods: tuple[FishLod, ...]
    length_m: float
    width_m: float
    height_m: float
    asymmetry_ratio: float
    head_flipped: bool
    scale_factor: float
    notes: dict[str, Any] = field(default_factory=dict)

    @property
    def detail(self) -> FishLod:
        return self.lods[0]

    @property
    def world(self) -> FishLod:
        return self.lods[-1]

    def dimensions_payload(self) -> dict[str, float]:
        """The backend measures width on X, height on Y, length on Z (vehicle names).

        For a fish the body length is X, so ``widthM`` carries it and
        ``lengthM`` is the body thickness. The FISH profile bounds are written
        the same way.
        """
        return {"widthM": round(self.length_m, 4), "heightM": round(self.height_m, 4),
                "lengthM": round(self.width_m, 4)}

    def as_metadata(self) -> dict[str, Any]:
        return {
            "conventions": "y-up;head=+x;floor=y0;units=m",
            "fishLengthM": round(self.length_m, 4),
            "fishThicknessM": round(self.width_m, 4),
            "fishHeightM": round(self.height_m, 4),
            "asymmetryRatio": round(self.asymmetry_ratio, 4),
            "headFlipped": self.head_flipped,
            "normalizeScaleFactor": round(self.scale_factor, 6),
            "lods": [lod.as_metadata() for lod in self.lods],
            **self.notes,
        }


# ------------------------------------------------------------------ axes


def _horizontal_long_axis(vertices: np.ndarray) -> np.ndarray:
    """Unit vector (x, 0, z) of the body's long axis, by PCA on the ground plane."""
    flat = vertices[:, [0, 2]] - vertices[:, [0, 2]].mean(axis=0)
    covariance = flat.T @ flat
    values, vectors = np.linalg.eigh(covariance)
    main = vectors[:, int(np.argmax(values))]
    # Eigenvectors define an axis, not a direction: ``main`` and ``-main``
    # are both valid and different LAPACK builds may return either one.
    # Pick one half-plane before rotating so head detection is reproducible.
    tolerance = np.finfo(float).eps * 16
    if main[0] < -tolerance or (abs(main[0]) <= tolerance and main[1] < 0.0):
        main = -main
    return np.array([main[0], 0.0, main[1]])


def _rotation_to_x(axis: np.ndarray) -> np.ndarray:
    """4x4 rotation about Y that turns `axis` (horizontal) onto +X."""
    angle = np.arctan2(axis[2], axis[0])
    # Right-handed R_y(t) maps x' = x cos t + z sin t, z' = −x sin t + z cos t,
    # so t = atan2(z, x) sends (cos t, 0, sin t) onto (1, 0, 0).
    return trimesh.transformations.rotation_matrix(angle, [0.0, 1.0, 0.0])


def head_is_negative_x(vertices: np.ndarray) -> bool:
    """Which end is the head, once the long axis lies on X.

    A fish is deepest (tallest in Y) and thickest (Z) a little behind the
    head, and narrows to the tail stalk before the tail fin. So the body's
    cross-section *area* is weighted toward the head: we slice along X,
    take height × thickness per slice, and compare the area-weighted centre
    with the geometric centre. If the bulk sits on −X, the head is on −X.
    """
    x = vertices[:, 0]
    low, high = float(x.min()), float(x.max())
    if high - low <= 0:
        return False
    edges = np.linspace(low, high, HEAD_SLICES + 1)
    index = np.clip(np.digitize(x, edges) - 1, 0, HEAD_SLICES - 1)
    centres = (edges[:-1] + edges[1:]) / 2.0
    areas = np.zeros(HEAD_SLICES)
    for slice_index in range(HEAD_SLICES):
        part = vertices[index == slice_index]
        if len(part) < 2:
            continue
        areas[slice_index] = np.ptp(part[:, 1]) * np.ptp(part[:, 2])
    if areas.sum() <= 0:
        return False
    weighted = float((areas * centres).sum() / areas.sum())
    return weighted < (low + high) / 2.0


def normalize_fish(
    mesh: trimesh.Trimesh,
    target_length_m: float = DEFAULT_FISH_LENGTH_M,
    *,
    head_hint: str | None = None,
) -> tuple[trimesh.Trimesh, dict[str, Any]]:
    """Long axis → X, head → +X, floor at y=0, centred, scaled to `target_length_m`.

    `head_hint` = ``"+X"`` trusts the reference drawing's convention (head
    right) and skips the shape heuristic; ``None`` decides from the shape.
    """
    if target_length_m <= 0:
        raise FishRejected(f"target length must be positive, got {target_length_m}")
    if mesh is None or len(mesh.vertices) < 4 or len(mesh.faces) < 1:
        raise FishRejected("the generated fish mesh is empty")
    work = mesh.copy()
    vertices = np.asarray(work.vertices, dtype=float)
    if not np.isfinite(vertices).all():
        raise FishRejected("the generated fish mesh has non-finite vertices")
    extent = float(np.ptp(vertices, axis=0).max())
    if not MIN_RAW_EXTENT <= extent <= MAX_RAW_EXTENT:
        raise FishRejected(f"raw fish extent {extent} is outside [{MIN_RAW_EXTENT}, {MAX_RAW_EXTENT}]")

    work.apply_transform(_rotation_to_x(_horizontal_long_axis(vertices)))
    flipped = False
    if head_hint != "+X" and head_is_negative_x(np.asarray(work.vertices)):
        work.apply_transform(trimesh.transformations.rotation_matrix(np.pi, [0.0, 1.0, 0.0]))
        flipped = True

    bounds = work.bounds
    length = float(bounds[1][0] - bounds[0][0])
    if length <= 0:
        raise FishRejected("the fish has no length along its body axis")
    scale = target_length_m / length
    work.apply_scale(scale)
    bounds = work.bounds
    centre = (bounds[0] + bounds[1]) / 2.0
    work.apply_translation((-centre[0], -bounds[0][1], -centre[2]))
    return work, {"headFlipped": flipped, "scaleFactor": scale}


# -------------------------------------------------------------- symmetry


def asymmetry_ratio(mesh: trimesh.Trimesh, *, samples: int = SYMMETRY_SAMPLES, seed: int = 0) -> float:
    """How far the surface is from its own mirror about z = 0, over body length.

    Surface points (not vertices) are mirrored and matched both ways; the
    90th percentile of those distances is the score, so a single bulging
    flank or a missing fin on one side counts even though most of the body
    still lines up. 0 is a perfect left/right mirror. Surface sampling keeps
    an uneven triangulation of one side from looking like asymmetry.
    """
    points, _ = trimesh.sample.sample_surface(mesh, samples, seed=seed)
    points = np.asarray(points, dtype=float)
    if len(points) < 8:
        points = np.asarray(mesh.vertices, dtype=float)
    mirrored = points * np.array([1.0, 1.0, -1.0])
    forward, _ = cKDTree(points).query(mirrored)
    backward, _ = cKDTree(mirrored).query(points)
    length = float(np.ptp(points[:, 0])) or 1.0
    return float(np.percentile(np.concatenate([forward, backward]), ASYMMETRY_PERCENTILE) / length)


# ------------------------------------------------------------------- LOD


def cluster_simplify(mesh: trimesh.Trimesh, max_faces: int) -> trimesh.Trimesh:
    """Vertex-clustering decimation until the face count fits `max_faces`.

    Deterministic and dependency-free (no quadric library on the worker).
    Vertices snap to a grid, faces that collapse are dropped. Vertex colours
    are averaged per cell so the world LOD keeps the same look.
    """
    if len(mesh.faces) <= max_faces:
        return mesh.copy()
    span = float(np.ptp(mesh.vertices, axis=0).max()) or 1.0
    colours = _vertex_colours(mesh)
    grid = LOD_GRID_START
    best: trimesh.Trimesh | None = None
    while grid >= LOD_GRID_MIN:
        cell = span / grid
        keys = np.floor((mesh.vertices - mesh.bounds[0]) / cell).astype(np.int64)
        unique, inverse = np.unique(keys, axis=0, return_inverse=True)
        inverse = inverse.reshape(-1)
        counts = np.bincount(inverse, minlength=len(unique)).astype(float)
        merged = np.zeros((len(unique), 3))
        for axis in range(3):
            merged[:, axis] = np.bincount(inverse, weights=mesh.vertices[:, axis], minlength=len(unique)) / counts
        faces = inverse[mesh.faces]
        keep = (faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 0] != faces[:, 2])
        faces = faces[keep]
        if len(faces):
            _, first = np.unique(np.sort(faces, axis=1), axis=0, return_index=True)
            faces = faces[np.sort(first)]
        simplified = trimesh.Trimesh(vertices=merged, faces=faces, process=False)
        if colours is not None:
            merged_colours = np.zeros((len(unique), 4))
            for channel in range(4):
                merged_colours[:, channel] = np.bincount(
                    inverse, weights=colours[:, channel], minlength=len(unique)) / counts
            simplified.visual.vertex_colors = np.clip(merged_colours, 0, 255).astype(np.uint8)
        best = simplified
        if 0 < len(simplified.faces) <= max_faces:
            return simplified
        grid //= 2
    if best is None or len(best.faces) == 0:
        raise FishRejected("the world LOD collapsed to nothing")
    raise FishRejected(f"cannot simplify the fish under {max_faces} faces (got {len(best.faces)})")


def _refit(mesh: trimesh.Trimesh, target_length_m: float) -> trimesh.Trimesh:
    """Uniform scale to the target X length, then floor at y=0 and centre X/Z."""
    length = float(mesh.bounds[1][0] - mesh.bounds[0][0])
    if length > 0:
        mesh.apply_scale(target_length_m / length)
    low, high = mesh.bounds
    mesh.apply_translation((-(low[0] + high[0]) / 2.0, -low[1], -(low[2] + high[2]) / 2.0))
    return mesh


def _vertex_colours(mesh: trimesh.Trimesh) -> np.ndarray | None:
    visual = getattr(mesh, "visual", None)
    if visual is None or getattr(visual, "kind", None) != "vertex":
        return None
    colours = np.asarray(visual.vertex_colors, dtype=float)
    return colours if len(colours) == len(mesh.vertices) else None


def export_glb(mesh: trimesh.Trimesh, *, lod: int, species_code: str | None) -> bytes:
    """One self-contained GLB with the fish contract in the default scene's extras."""
    contract = {"contract": "fish-glb-v1", "lod": lod, "headAxis": "+X", "upAxis": "+Y"}
    if species_code:
        contract["speciesCode"] = species_code
    return bytes(export_color_glb(mesh, None, extras={"seoulislandFish": contract}))


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


# ------------------------------------------------------------- pipeline


def process_fish(
    raw: trimesh.Trimesh,
    limits: FishLimits,
    *,
    target_length_m: float = DEFAULT_FISH_LENGTH_M,
    head_hint: str | None = None,
    species_code: str | None = None,
) -> FishResult:
    """Normalise → symmetry check → detail LOD + world LOD, each under its budget."""
    mesh, info = normalize_fish(raw, target_length_m, head_hint=head_hint)
    ratio = asymmetry_ratio(mesh)
    if ratio > limits.max_asymmetry_ratio:
        raise FishRejected(
            f"fish is not left/right symmetric: asymmetry {ratio:.3f} > {limits.max_asymmetry_ratio:.3f}")

    # Clustering pulls the silhouette in a little: put each LOD back on the
    # floor, on the origin and at the exact display length.
    detail_mesh = _refit(cluster_simplify(mesh, limits.detail_max_polygons), target_length_m)
    world_mesh = _refit(cluster_simplify(mesh, limits.world_max_polygons), target_length_m)
    lods = []
    for level, (lod_mesh, max_bytes) in enumerate(
            ((detail_mesh, limits.detail_max_bytes), (world_mesh, limits.world_max_bytes))):
        glb = export_glb(lod_mesh, lod=level, species_code=species_code)
        if len(glb) > max_bytes:
            raise FishRejected(f"LOD{level} GLB is {len(glb)} bytes, limit is {max_bytes}")
        lods.append(FishLod(level, glb, int(len(lod_mesh.faces)), _sha256(glb)))

    extents = mesh.bounds[1] - mesh.bounds[0]
    return FishResult(
        mesh=detail_mesh,
        lods=tuple(lods),
        length_m=float(extents[0]),
        width_m=float(extents[2]),
        height_m=float(extents[1]),
        asymmetry_ratio=ratio,
        head_flipped=bool(info["headFlipped"]),
        scale_factor=float(info["scaleFactor"]),
    )
