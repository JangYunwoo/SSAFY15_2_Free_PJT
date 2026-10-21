"""Open the exact GLB bytes about to be uploaded and prove they are a usable car.

`assert_conventions` checks the in-memory mesh; this checks what the export
turned it into. They can differ — `export_color_glb` rewrites the container by
hand — and the backend, the viewer and the physics engine only ever see the
bytes. Anything that fails here is never uploaded, so it can never be saved,
driven or listed on the market.

The checks deliberately mirror the backend's `GlbValidator` and read their
thresholds from the same `limitConfig` the job's vehicle template carries.
Agreeing with the backend is the point: a GLB the worker passes and the backend
rejects costs a full upload and leaves the player with a vaguer error.

Two things the backend cannot do and this does:

  * read the POSITION data itself, so a NaN hidden in the binary chunk — not
    just in the JSON `min`/`max` — is caught;
  * confirm that `min`/`max` match the data, because the backend measures the
    car from those two arrays alone.
"""

from __future__ import annotations

import json
import math
import struct
from dataclasses import dataclass
from typing import Any

import numpy as np

from .appearance import PAINT_ATTRIBUTE, PRIMARY_PAINT_KIND, declared_primary_paint

GLB_MAGIC = 0x46546C67  # "glTF"
CHUNK_JSON = 0x4E4F534A
CHUNK_BIN = 0x004E4942

#: 12-byte header + one 8-byte chunk header + the smallest JSON object.
MIN_GLB_BYTES = 12 + 8 + 2

FLOAT = 5126
COMPONENT_SIZES = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
INDEX_DTYPES = {5121: "<u1", 5123: "<u2", 5125: "<u4"}
#: COLOR_0 encodings glTF allows: float, or normalised unsigned byte/short.
COLOUR_DTYPES = {5126: "<f4", 5121: "<u1", 5123: "<u2"}
TYPE_WIDTHS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
MODE_TRIANGLES = 4

#: Fallbacks equal to the seeded `seoul-car` template (`V7__seed_mvp3.sql`).
DEFAULT_LIMITS: dict[str, Any] = {
    "geometry": {"floorToleranceM": 0.02, "originToleranceM": 0.05},
    "bounds": {
        "lengthM": {"min": 2.0, "max": 6.5},
        "widthM": {"min": 1.0, "max": 2.8},
        "heightM": {"min": 0.6, "max": 2.8},
    },
    "budget": {"maxPolygonCount": 80000, "maxFileSizeBytes": 20 * 1024 * 1024},
}

#: `min`/`max` may be rounded by the exporter; anything beyond this is a lie.
BOUNDS_AGREEMENT_M = 1e-3


class RejectedOutput(Exception):
    """The produced GLB must not be uploaded. Never retryable."""

    def __init__(self, code: str, detail: str) -> None:
        super().__init__(detail)
        self.code = code


@dataclass(frozen=True)
class GlbReport:
    """What the bytes actually contain, in metres."""

    size_bytes: int
    mesh_count: int
    vertex_count: int
    triangle_count: int
    width_m: float
    height_m: float
    length_m: float
    min_y: float
    centre_x: float
    centre_z: float
    #: Every primitive carries a valid COLOR_0 (the player's design).
    vertex_colors: bool = False
    #: "vertex-weight-v1" when the declared `_SI_PAINT_0` mask is valid, else "unsupported".
    primary_paint: str = "unsupported"

    def as_metadata(self) -> dict[str, Any]:
        return {
            "glbCheck": "passed",
            "glbVertexCount": self.vertex_count,
            "glbTriangleCount": self.triangle_count,
            "glbVertexColors": self.vertex_colors,
            "glbPrimaryPaint": self.primary_paint,
        }


def resolve_limits(limit_config: dict[str, Any] | None) -> dict[str, Any]:
    """Template values win; any section or key it leaves out falls back."""
    merged: dict[str, Any] = {}
    config = limit_config if isinstance(limit_config, dict) else {}
    for section, defaults in DEFAULT_LIMITS.items():
        given = config.get(section)
        merged[section] = {**defaults, **(given if isinstance(given, dict) else {})}
    return merged


def inspect_glb(data: bytes | None, limit_config: dict[str, Any] | None = None) -> GlbReport:
    """Parse and measure `data`; raise `RejectedOutput` on the first fatal finding."""
    limits = resolve_limits(limit_config)
    if not data or len(data) < MIN_GLB_BYTES:
        raise RejectedOutput("OUTPUT_GLB_EMPTY", f"GLB is {len(data or b'')} bytes, below the {MIN_GLB_BYTES}-byte minimum")
    max_bytes = int(limits["budget"].get("maxFileSizeBytes") or 0)
    if max_bytes > 0 and len(data) > max_bytes:
        raise RejectedOutput("OUTPUT_TOO_LARGE", f"GLB is {len(data)} bytes, limit is {max_bytes}")

    tree, binary = _read_container(data)
    positions, triangles, mesh_count, coloured = _read_geometry(tree, binary, limits)

    low = positions.min(axis=0)
    high = positions.max(axis=0)
    span = high - low
    report = GlbReport(
        size_bytes=len(data),
        mesh_count=mesh_count,
        vertex_count=int(len(positions)),
        triangle_count=triangles,
        width_m=float(span[0]),
        height_m=float(span[1]),
        length_m=float(span[2]),
        min_y=float(low[1]),
        centre_x=float((low[0] + high[0]) / 2.0),
        centre_z=float((low[2] + high[2]) / 2.0),
        vertex_colors=coloured,
        primary_paint=_check_paint(tree, binary),
    )
    _check_bounds(report, limits)
    return report


# --------------------------------------------------------------- container


def _read_container(data: bytes) -> tuple[dict[str, Any], bytes]:
    magic, version, declared = struct.unpack_from("<III", data, 0)
    if magic != GLB_MAGIC:
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", "missing glTF magic")
    if version != 2:
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", f"glTF container version {version}, expected 2")
    if declared != len(data):
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", f"header declares {declared} bytes, file has {len(data)}")

    chunks: list[tuple[int, bytes]] = []
    offset = 12
    while offset < len(data):
        if offset + 8 > len(data):
            raise RejectedOutput("OUTPUT_GLB_CORRUPT", "truncated chunk header")
        length, kind = struct.unpack_from("<II", data, offset)
        start, end = offset + 8, offset + 8 + length
        if end > len(data):
            raise RejectedOutput("OUTPUT_GLB_CORRUPT", "chunk runs past the end of the file")
        chunks.append((kind, data[start:end]))
        offset = end
    if not chunks or chunks[0][0] != CHUNK_JSON:
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", "first chunk is not JSON")

    try:
        tree = json.loads(chunks[0][1].decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", f"JSON chunk does not parse: {error}") from error
    if not isinstance(tree, dict):
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", "JSON chunk is not an object")
    binary = next((payload for kind, payload in chunks[1:] if kind == CHUNK_BIN), b"")
    return tree, binary


# ---------------------------------------------------------------- geometry


def _list(tree: dict[str, Any], key: str) -> list[Any]:
    value = tree.get(key)
    return value if isinstance(value, list) else []


def _scene_meshes(tree: dict[str, Any]) -> list[int]:
    """Mesh indices reachable from the default scene, with node transforms checked."""
    scenes = _list(tree, "scenes")
    if not scenes:
        raise RejectedOutput("OUTPUT_MESH_MISSING", "GLB has no scene")
    scene_index = tree.get("scene", 0)
    if not isinstance(scene_index, int) or not 0 <= scene_index < len(scenes):
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", f"default scene {scene_index!r} does not exist")
    nodes = _list(tree, "nodes")
    pending = list((scenes[scene_index] or {}).get("nodes") or [])
    seen: set[int] = set()
    meshes: list[int] = []
    while pending:
        index = pending.pop()
        if not isinstance(index, int) or not 0 <= index < len(nodes) or index in seen:
            raise RejectedOutput("OUTPUT_GLB_CORRUPT", f"scene references invalid node {index!r}")
        seen.add(index)
        node = nodes[index] or {}
        # The backend measures the car from raw POSITION bounds, so a node
        # transform would make its measurement — and our own — wrong.
        if not _is_identity(node):
            raise RejectedOutput("OUTPUT_BOUNDS_INVALID", f"node {index} carries a transform; positions must already be in metres")
        if isinstance(node.get("mesh"), int):
            meshes.append(node["mesh"])
        pending.extend(node.get("children") or [])
    if not meshes:
        raise RejectedOutput("OUTPUT_MESH_MISSING", "scene contains no mesh")
    return meshes


def _is_identity(node: dict[str, Any]) -> bool:
    matrix = node.get("matrix")
    if matrix is not None and not np.allclose(np.asarray(matrix, dtype=np.float64), np.eye(4).T.ravel()):
        return False
    if node.get("translation") is not None and not np.allclose(node["translation"], 0.0):
        return False
    if node.get("rotation") is not None and not np.allclose(node["rotation"], [0.0, 0.0, 0.0, 1.0]):
        return False
    if node.get("scale") is not None and not np.allclose(node["scale"], 1.0):
        return False
    return True


def _accessor(tree: dict[str, Any], index: Any) -> dict[str, Any]:
    accessors = _list(tree, "accessors")
    if not isinstance(index, int) or not 0 <= index < len(accessors):
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", f"accessor {index!r} does not exist")
    return accessors[index] or {}


def _accessor_array(tree: dict[str, Any], binary: bytes, index: Any, dtype: str, width: int) -> tuple[dict, np.ndarray]:
    accessor = _accessor(tree, index)
    count = accessor.get("count")
    if not isinstance(count, int) or count <= 0:
        raise RejectedOutput("OUTPUT_MESH_MISSING", f"accessor {index} has no elements")
    if TYPE_WIDTHS.get(accessor.get("type")) != width:
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", f"accessor {index} has type {accessor.get('type')!r}")
    views = _list(tree, "bufferViews")
    view_index = accessor.get("bufferView")
    if not isinstance(view_index, int) or not 0 <= view_index < len(views):
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", f"accessor {index} has no buffer view")
    view = views[view_index] or {}
    item = np.dtype(dtype).itemsize * width
    stride = int(view.get("byteStride") or item)
    start = int(view.get("byteOffset", 0)) + int(accessor.get("byteOffset", 0))
    view_end = int(view.get("byteOffset", 0)) + int(view.get("byteLength", 0))
    needed = start + stride * (count - 1) + item
    if stride < item or needed > view_end or view_end > len(binary):
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", f"accessor {index} reads past its buffer")
    raw = np.frombuffer(binary, dtype=np.uint8, count=needed - start, offset=start)
    if stride == item:
        values = raw.view(dtype).reshape(count, width)
    else:
        rows = np.lib.stride_tricks.as_strided(raw, shape=(count, item), strides=(stride, 1))
        values = np.ascontiguousarray(rows).view(dtype).reshape(count, width)
    return accessor, values


def _read_geometry(tree: dict[str, Any], binary: bytes, limits: dict[str, Any]) -> tuple[np.ndarray, int, int, bool]:
    meshes = _list(tree, "meshes")
    mesh_indices = _scene_meshes(tree)
    all_positions: list[np.ndarray] = []
    triangles = 0
    primitive_count = coloured = 0
    for mesh_index in mesh_indices:
        if not 0 <= mesh_index < len(meshes):
            raise RejectedOutput("OUTPUT_GLB_CORRUPT", f"node references missing mesh {mesh_index}")
        primitives = (meshes[mesh_index] or {}).get("primitives") or []
        if not primitives:
            raise RejectedOutput("OUTPUT_MESH_MISSING", f"mesh {mesh_index} has no primitives")
        for primitive in primitives:
            if primitive.get("mode", MODE_TRIANGLES) != MODE_TRIANGLES:
                raise RejectedOutput("OUTPUT_GLB_CORRUPT", "only triangle primitives are allowed")
            position_index = (primitive.get("attributes") or {}).get("POSITION")
            if position_index is None:
                raise RejectedOutput("OUTPUT_MESH_MISSING", f"mesh {mesh_index} has a primitive without POSITION")
            accessor, positions = _accessor_array(tree, binary, position_index, "<f4", 3)
            if accessor.get("componentType") != FLOAT:
                raise RejectedOutput("OUTPUT_GLB_CORRUPT", "POSITION must be 32-bit float")
            positions = positions.astype(np.float64)
            if not np.isfinite(positions).all():
                bad = int((~np.isfinite(positions)).any(axis=1).sum())
                raise RejectedOutput("OUTPUT_NON_FINITE", f"{bad} vertices are NaN or infinite")
            _check_declared_bounds(accessor, positions)
            primitive_count += 1
            colour_index = (primitive.get("attributes") or {}).get("COLOR_0")
            if colour_index is not None:
                _check_colours(tree, binary, colour_index, len(positions))
                coloured += 1

            index_ref = primitive.get("indices")
            if index_ref is None:
                if len(positions) % 3:
                    raise RejectedOutput("OUTPUT_GLB_CORRUPT", "non-indexed vertex count is not a multiple of 3")
                triangles += len(positions) // 3
            else:
                dtype = INDEX_DTYPES.get(_accessor(tree, index_ref).get("componentType"))
                if dtype is None:
                    raise RejectedOutput("OUTPUT_GLB_CORRUPT", "indices use an unsupported component type")
                _, indices = _accessor_array(tree, binary, index_ref, dtype, 1)
                if len(indices) % 3:
                    raise RejectedOutput("OUTPUT_GLB_CORRUPT", "index count is not a multiple of 3")
                if int(indices.max()) >= len(positions):
                    raise RejectedOutput("OUTPUT_GLB_CORRUPT", "an index points past the vertex list")
                triangles += len(indices) // 3
            all_positions.append(positions)

    if triangles <= 0:
        raise RejectedOutput("OUTPUT_MESH_MISSING", "GLB has no triangles")
    max_polygons = int(limits["budget"].get("maxPolygonCount") or 0)
    if max_polygons > 0 and triangles > max_polygons:
        raise RejectedOutput("OUTPUT_TOO_LARGE", f"{triangles} triangles, limit is {max_polygons}")
    return np.concatenate(all_positions), triangles, len(mesh_indices), coloured == primitive_count > 0



def _check_colours(tree: dict[str, Any], binary: bytes, index: Any, vertex_count: int) -> None:
    """A COLOR_0 that viewers would misread is as broken as a bad POSITION."""
    accessor = _accessor(tree, index)
    dtype = COLOUR_DTYPES.get(accessor.get("componentType"))
    width = TYPE_WIDTHS.get(accessor.get("type"))
    if dtype is None or width not in (3, 4):
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", "COLOR_0 must be a float or normalised VEC3/VEC4")
    if dtype != "<f4" and not accessor.get("normalized"):
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", "integer COLOR_0 must be normalised")
    _, values = _accessor_array(tree, binary, index, dtype, width)
    if len(values) != vertex_count:
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", f"COLOR_0 has {len(values)} entries for {vertex_count} vertices")
    if dtype == "<f4" and not (np.isfinite(values).all() and values.min() >= 0.0 and values.max() <= 1.0):
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", "COLOR_0 values must be finite and in [0, 1]")


def _check_paint(tree: dict[str, Any], binary: bytes) -> str:
    """Validate a declared primary-paint mask; a GLB that declares none is simply unsupported.

    Declared but malformed — wrong kind or attribute, missing on a primitive,
    not SCALAR FLOAT, wrong count, NaN or outside [0, 1] — is rejected: the game
    would otherwise recolour vertices the mask never described.
    """
    declared = declared_primary_paint(tree)
    if declared is None:
        return "unsupported"
    if declared.get("kind") != PRIMARY_PAINT_KIND or declared.get("attribute") != PAINT_ATTRIBUTE:
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", f"unknown primary paint contract {declared!r}")
    meshes = _list(tree, "meshes")
    for mesh_index in _scene_meshes(tree):
        for primitive in (meshes[mesh_index] or {}).get("primitives") or []:
            attributes = primitive.get("attributes") or {}
            index = attributes.get(PAINT_ATTRIBUTE)
            if index is None:
                raise RejectedOutput("OUTPUT_GLB_CORRUPT", f"declared {PAINT_ATTRIBUTE} is missing on mesh {mesh_index}")
            accessor = _accessor(tree, index)
            if accessor.get("componentType") != FLOAT or accessor.get("type") != "SCALAR" or accessor.get("normalized"):
                raise RejectedOutput("OUTPUT_GLB_CORRUPT", f"{PAINT_ATTRIBUTE} must be a SCALAR FLOAT")
            vertex_count = _accessor(tree, attributes.get("POSITION")).get("count")
            if accessor.get("count") != vertex_count:
                raise RejectedOutput("OUTPUT_GLB_CORRUPT",
                                     f"{PAINT_ATTRIBUTE} has {accessor.get('count')} entries for {vertex_count} vertices")
            _, values = _accessor_array(tree, binary, index, "<f4", 1)
            if not (np.isfinite(values).all() and values.min() >= 0.0 and values.max() <= 1.0):
                raise RejectedOutput("OUTPUT_GLB_CORRUPT", f"{PAINT_ATTRIBUTE} values must be finite and in [0, 1]")
    return PRIMARY_PAINT_KIND


def _check_declared_bounds(accessor: dict[str, Any], positions: np.ndarray) -> None:
    declared_min, declared_max = accessor.get("min"), accessor.get("max")
    if declared_min is None or declared_max is None:
        # glTF requires them on POSITION, and the backend measures from them.
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", "POSITION accessor lacks min/max")
    try:
        low = np.asarray(declared_min, dtype=np.float64)
        high = np.asarray(declared_max, dtype=np.float64)
    except (TypeError, ValueError) as error:
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", "POSITION min/max are not numbers") from error
    if low.shape != (3,) or high.shape != (3,):
        raise RejectedOutput("OUTPUT_GLB_CORRUPT", "POSITION min/max are not 3-vectors")
    if not (np.isfinite(low).all() and np.isfinite(high).all()):
        raise RejectedOutput("OUTPUT_NON_FINITE", "POSITION min/max are NaN or infinite")
    if (np.abs(low - positions.min(axis=0)) > BOUNDS_AGREEMENT_M).any() or (
        np.abs(high - positions.max(axis=0)) > BOUNDS_AGREEMENT_M
    ).any():
        raise RejectedOutput("OUTPUT_BOUNDS_INVALID", "POSITION min/max disagree with the vertex data")


# ------------------------------------------------------------------ bounds


def _check_bounds(report: GlbReport, limits: dict[str, Any]) -> None:
    geometry = limits["geometry"]
    floor_tolerance = float(geometry.get("floorToleranceM", 0.02))
    origin_tolerance = float(geometry.get("originToleranceM", 0.05))
    problems: list[str] = []
    if abs(report.min_y) > floor_tolerance:
        problems.append(f"floor at y={report.min_y:.4f}m (tolerance {floor_tolerance}m)")
    if abs(report.centre_x) > origin_tolerance or abs(report.centre_z) > origin_tolerance:
        problems.append(
            f"centre at x={report.centre_x:.4f}m z={report.centre_z:.4f}m (tolerance {origin_tolerance}m)"
        )
    for label, value in (("lengthM", report.length_m), ("widthM", report.width_m), ("heightM", report.height_m)):
        bound = limits["bounds"].get(label) or {}
        low = float(bound.get("min", -math.inf))
        high = float(bound.get("max", math.inf))
        if not low <= value <= high:
            problems.append(f"{label}={value:.3f} outside [{low}, {high}]")
    if problems:
        raise RejectedOutput("OUTPUT_BOUNDS_INVALID", "; ".join(problems))
