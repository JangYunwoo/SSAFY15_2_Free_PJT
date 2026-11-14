"""Deterministic software render of the finished mesh.

`trimesh.Scene.save_image()` needs an OpenGL context (pyglet/EGL). A worker box
is routinely headless and its one GPU is already busy holding the diffusion
model, so we rasterise in numpy instead. Same recipe as the reference
renderer `3-design/src/render/ortho.ts`: 512 px, orthographic, 6 % margin,
ambient 0.35, head-on light — only the camera differs (three-quarter instead
of the six canonical views) because this is a preview thumbnail, not a
technical drawing.

Colour: when the job produced vertex colours (linear, what COLOR_0 stores),
each face is drawn in the mean of its three vertex colours, softened the way
the game softens them (`frontend/src/game/toon.js` ``soft``) so the list
thumbnail, the 3D preview and the island show the same car. Only a mesh
without colours falls back to the light grey albedo.

Fully deterministic: same mesh in, byte-identical PNG out.
"""

from __future__ import annotations

import colorsys
import io
import math

import numpy as np
import trimesh
from PIL import Image

from .palette import linear_to_srgb, srgb_to_linear

SIZE = 512
MARGIN = 0.06
AMBIENT = 0.35
ALBEDO = (0.82, 0.84, 0.88)

#: Three-quarter view: yaw 35° around Y from the front (+Z), pitch 20° above
#: the horizon. Both wheels on one side and the bonnet stay visible, which is
#: what makes a car thumbnail readable at list size.
YAW_DEGREES = 35.0
PITCH_DEGREES = 20.0

#: Depth is packed alongside the winning face index in one int64 so a single
#: `np.maximum.at` resolves the z-buffer *and* the face it came from.
_DEPTH_LEVELS = 1 << 30
_FACE_SPAN = 1 << 24


def camera_basis(
    yaw_degrees: float = YAW_DEGREES, pitch_degrees: float = PITCH_DEGREES
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """`(right, up, forward)`; `forward` points from the subject to the camera."""
    yaw = math.radians(yaw_degrees)
    pitch = math.radians(pitch_degrees)
    forward = np.array(
        [math.sin(yaw) * math.cos(pitch), math.sin(pitch), math.cos(yaw) * math.cos(pitch)],
        dtype=np.float64,
    )
    forward /= np.linalg.norm(forward)
    world_up = np.array([0.0, 1.0, 0.0])
    right = np.cross(world_up, forward)
    right /= np.linalg.norm(right)
    up = np.cross(forward, right)
    return right, up, forward


def _blank() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0)).save(buffer, format="PNG")
    return buffer.getvalue()


def _rasterize(
    points: np.ndarray, depths: np.ndarray, faces: np.ndarray, size: int
) -> np.ndarray:
    """Z-buffer returning the winning face index per pixel (-1 where empty).

    Triangles are grouped by bounding-box size class and processed in batches,
    so one pathologically large triangle cannot force the whole mesh through a
    huge per-triangle grid. Lifted from the reference's `depth_buffer`
    (`3-design/tools/hunyuan-local/photo_colors.py:26-57`), extended to carry
    the face identity through the maximum reduction.
    """
    face_count = len(faces)
    if face_count >= _FACE_SPAN:
        raise ValueError(f"mesh has {face_count} faces, renderer supports < {_FACE_SPAN}")

    triangles = points[faces].astype(np.float32)
    z = depths[faces].astype(np.float32)
    low = float(depths.min())
    high = float(depths.max())
    inverse_span = 1.0 / (high - low) if high > low else 0.0

    lo = np.maximum(np.floor(triangles.min(axis=1)).astype(int), 0)
    hi = np.minimum(np.ceil(triangles.max(axis=1)).astype(int), size - 1)
    dimensions = np.maximum(hi - lo + 1, 1)
    buckets = np.ceil(np.log2(dimensions)).astype(int)
    keys = buckets[:, 0] * 16 + buckets[:, 1]
    packed = np.zeros(size * size, dtype=np.int64)  # 0 == nothing drawn here

    for key in np.unique(keys):
        ids = np.flatnonzero(keys == key)
        width = int(dimensions[ids, 0].max())
        height = int(dimensions[ids, 1].max())
        offsets_x, offsets_y = np.meshgrid(np.arange(width), np.arange(height))
        step = max(1, 262144 // (width * height))
        for start in range(0, len(ids), step):
            batch = ids[start : start + step]
            x = lo[batch, 0, None] + offsets_x.ravel()
            y = lo[batch, 1, None] + offsets_y.ravel()
            a, b, c = (triangles[batch, i] for i in range(3))
            denominator = (b[:, 1] - c[:, 1]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (
                a[:, 1] - c[:, 1]
            )
            safe = np.where(np.abs(denominator) > 1e-9, denominator, 1)
            u = (
                (b[:, 1] - c[:, 1])[:, None] * (x - c[:, 0, None])
                + (c[:, 0] - b[:, 0])[:, None] * (y - c[:, 1, None])
            ) / safe[:, None]
            v = (
                (c[:, 1] - a[:, 1])[:, None] * (x - c[:, 0, None])
                + (a[:, 0] - c[:, 0])[:, None] * (y - c[:, 1, None])
            ) / safe[:, None]
            w = 1 - u - v
            valid = (
                (u >= -1e-5)
                & (v >= -1e-5)
                & (w >= -1e-5)
                & (x <= hi[batch, 0, None])
                & (y <= hi[batch, 1, None])
                & (np.abs(denominator)[:, None] > 1e-9)
            )
            if not valid.any():
                continue
            interpolated = u * z[batch, 0, None] + v * z[batch, 1, None] + w * z[batch, 2, None]
            quantized = np.clip(
                ((interpolated - low) * inverse_span) * (_DEPTH_LEVELS - 1), 0, _DEPTH_LEVELS - 1
            ).astype(np.int64)
            # +1 keeps every drawn pixel strictly above the "empty" sentinel.
            codes = (quantized + 1) * _FACE_SPAN + batch[:, None]
            np.maximum.at(packed, (y * size + x)[valid], codes[valid])

    winner = np.where(packed > 0, packed % _FACE_SPAN, -1)
    return winner.reshape(size, size)


def soften(srgb: tuple[float, float, float]) -> tuple[float, float, float]:
    """Port of the game's `soft()` (toon.js): pastel, with warm darks."""
    h, l, s = colorsys.rgb_to_hls(*srgb)
    if l < 0.2:
        s = min(s, 0.4)
        l = 0.07 + l * 0.75
        if s < 0.12:
            h, s = 0.07, 0.3
    else:
        s = min(1.0, s * 1.1 + (0.03 if s > 0.08 else 0.0))
        if s > 0.2:
            l = min(l, 0.88)
    return colorsys.hls_to_rgb(h, l, s)


def face_albedo(faces: np.ndarray, vertex_count: int, vertex_colors: np.ndarray | None, *, stylize: bool = True) -> np.ndarray | None:
    """Per-face linear albedo from per-vertex linear colour, or None when unusable."""
    if vertex_colors is None:
        return None
    colors = np.asarray(vertex_colors, dtype=np.float64)
    if colors.ndim != 2 or colors.shape[1] < 3 or len(colors) != vertex_count:
        return None
    colors = colors[:, :3]
    if not np.isfinite(colors).all():
        return None
    per_face = np.clip(colors[faces].mean(axis=1), 0.0, 1.0)
    if not stylize:
        return per_face
    # Soften each distinct colour once (a palette-reduced car has a handful).
    unique, inverse = np.unique(np.round(per_face, 4), axis=0, return_inverse=True)
    softened = np.array([soften(tuple(linear_to_srgb(c))) for c in unique])
    return srgb_to_linear(softened)[np.asarray(inverse).reshape(-1)]


def render_thumbnail(
    mesh: trimesh.Trimesh,
    size: int = SIZE,
    *,
    vertex_colors: np.ndarray | None = None,
    yaw_degrees: float = YAW_DEGREES,
    pitch_degrees: float = PITCH_DEGREES,
    stylize: bool = True,
) -> bytes:
    """Render `mesh` to a transparent-background PNG and return its bytes.

    `vertex_colors` is linear RGB per vertex (the GLB's COLOR_0). Without it,
    or when it does not fit the mesh, the car is drawn in the grey albedo.
    """
    vertices = np.asarray(mesh.vertices, dtype=np.float64)
    faces = np.asarray(mesh.faces, dtype=np.int64)
    if len(vertices) == 0 or len(faces) == 0 or not np.isfinite(vertices).all():
        return _blank()
    albedo = face_albedo(faces, len(vertices), vertex_colors, stylize=stylize)

    right, up, forward = camera_basis(yaw_degrees, pitch_degrees)
    screen_u = vertices @ right
    screen_v = vertices @ up
    depth = vertices @ forward  # larger = nearer the camera

    span_u = float(screen_u.max() - screen_u.min())
    span_v = float(screen_v.max() - screen_v.min())
    usable = size * (1.0 - 2.0 * MARGIN)
    scale = usable / max(span_u, span_v) if max(span_u, span_v) > 0 else 1.0

    centre_u = (screen_u.max() + screen_u.min()) / 2.0
    centre_v = (screen_v.max() + screen_v.min()) / 2.0
    # Image rows grow downward, so the vertical axis is negated here.
    points = np.column_stack(
        (
            (screen_u - centre_u) * scale + size / 2.0,
            -(screen_v - centre_v) * scale + size / 2.0,
        )
    )

    winner = _rasterize(points, depth, faces, size)
    covered = winner >= 0

    image = np.zeros((size, size, 4), dtype=np.uint8)
    if covered.any():
        edges_a = vertices[faces[:, 1]] - vertices[faces[:, 0]]
        edges_b = vertices[faces[:, 2]] - vertices[faces[:, 0]]
        normals = np.cross(edges_a, edges_b)
        lengths = np.linalg.norm(normals, axis=1)
        normals = normals / np.maximum(lengths, 1e-12)[:, None]
        # Generated meshes have inconsistent winding; flip back-facing normals
        # so shading reads as a solid body instead of black patches.
        facing = normals @ forward
        normals = np.where(facing[:, None] < 0, -normals, normals)

        # Head-on light: shading improves readability without altering the
        # silhouette, matching the reference renderer's `lambert`.
        intensity = AMBIENT + (1.0 - AMBIENT) * np.clip(normals @ forward, 0.0, 1.0)
        shade = intensity[winner[covered]]
        if albedo is None:
            colour = np.clip(np.array(ALBEDO)[None, :] * shade[:, None], 0.0, 1.0)
        else:
            # Light in linear space, encode to sRGB for the PNG.
            colour = linear_to_srgb(albedo[winner[covered]] * shade[:, None])
        image[covered, :3] = np.rint(colour * 255).astype(np.uint8)
        image[covered, 3] = 255

    buffer = io.BytesIO()
    Image.fromarray(image, mode="RGBA").save(buffer, format="PNG")
    return buffer.getvalue()
