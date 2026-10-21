"""A stable car body that always reads as a car, painted with the player's drawing.

Hunyuan has to invent everything a single side drawing does not show — width,
the far side, the wheels' depth — and when it guesses badly the result is a
melted mould. This module is the other half of the hybrid: a fixed car
structure (body, cabin, windows, bumpers, lights, four wheels) whose side
panels carry the drawing as vertex colour.

Structure, not style, is fixed:

  * proportions follow the drawing within clamps — its length-to-height
    ratio, where its roof starts and ends, where its wheels touch the ground;
  * the two side panels are dense grids, so the drawing's lines, windows and
    colour regions survive as vertex colour; the far side shows the same
    design, as a real car's two sides do;
  * faces no drawing can see (roof, bonnet, front, back) take the drawing's
    main colour — never a nearest-colour smear.

The mesh is built in metres, Y-up, facing +Z, standing on y = 0 and centred,
so `normalize` only rescales it. Every panel has its own vertices (built with
``process=False``): shared corners would average normals across a box edge
and blur the toon shading, and the colour array is indexed by this exact
vertex order.

It also replaces the old fake provider's box car, which is why it never
imports torch and is fully deterministic.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np
import trimesh

from .drawing import Drawing
from .heading import top_profile
from .palette import PALETTE_SRGB, srgb_to_linear

#: Version of the structure below; recorded so a thumbnail can be traced to it.
TEMPLATE_VERSION = "seoul-template-car-v1"

LENGTH_M = 4.3
WIDTH_RATIO = 0.42
#: The drawn length-to-height ratio is followed only inside this range.
ASPECT_RANGE = (2.2, 3.4)
DEFAULT_ASPECT = 2.6
WHEEL_RADIUS_RATIO = 0.24          # of total height
WHEEL_WIDTH_M = 0.30
WHEEL_PROTRUDE_M = 0.03            # outer tyre face beyond the body side
CLEARANCE_RATIO = 0.62             # body bottom, in wheel radii above ground
BELT_RATIO = 0.56                  # body top (belt line), share of total height
CABIN_WIDTH_RATIO = 0.86
#: Default cabin footprint, as drawing columns (0 = front, 1 = back).
DEFAULT_CABIN = {"base": (0.30, 0.86), "roof": (0.42, 0.78)}
DEFAULT_WHEELS_U = (0.19, 0.81)

#: Side-panel resolution. ~6 drawing pixels per column on the garage board.
BODY_GRID = (128, 32)
CABIN_GRID = (80, 20)

#: Fixed part colours (straight sRGB hex), all from the island palette.
GLASS = "#cfeaf6"
TYRE = "#2b2b33"
HUB = "#ffffff"
BUMPER = "#2b2b33"
HEADLIGHT = "#fff3d6"
TAILLIGHT = "#ff6b6b"

#: Block shares deciding what a side vertex shows.
OUTLINE_SHARE = 0.2
INSIDE_SHARE = 0.5
#: A window-zone sample this close (sRGB distance) to the main colour, or
#: this light and grey, shows glass instead.
GLASS_MAIN_DISTANCE = 0.12
GLASS_WHITE_LIGHTNESS = 0.86
GLASS_WHITE_CHROMA = 0.10


def _hex_srgb(code: str) -> np.ndarray:
    return np.array([int(code[i:i + 2], 16) / 255 for i in (1, 3, 5)], dtype=np.float64)


@dataclass
class _Builder:
    vertices: list[np.ndarray] = field(default_factory=list)
    faces: list[np.ndarray] = field(default_factory=list)
    colors: list[np.ndarray] = field(default_factory=list)
    paint: list[np.ndarray] = field(default_factory=list)
    parts: list[str] = field(default_factory=list)
    part_faces: list[int] = field(default_factory=list)
    count: int = 0

    def add(self, vertices: np.ndarray, faces: np.ndarray, colors: np.ndarray, part: str,
            paint: float | np.ndarray = 0.0) -> None:
        """`paint` is the primary-paint weight per vertex (see `appearance`); 0 for fixed parts."""
        self.vertices.append(np.asarray(vertices, dtype=np.float64))
        self.faces.append(np.asarray(faces, dtype=np.int64) + self.count)
        srgb = np.broadcast_to(np.asarray(colors, dtype=np.float64), (len(vertices), 3))
        self.colors.append(srgb)
        self.paint.append(np.broadcast_to(np.asarray(paint, dtype=np.float64), (len(vertices),)))
        self.parts.append(part)
        self.part_faces.append(len(faces))
        self.count += len(vertices)

    def build(self) -> tuple[trimesh.Trimesh, np.ndarray, np.ndarray, np.ndarray]:
        mesh = trimesh.Trimesh(
            vertices=np.vstack(self.vertices), faces=np.vstack(self.faces), process=False
        )
        srgb = np.clip(np.vstack(self.colors), 0.0, 1.0)
        labels = np.repeat(np.array(self.parts), self.part_faces)
        paint = np.clip(np.concatenate(self.paint), 0.0, 1.0)
        return mesh, srgb, labels, paint


def _quad_grid(corners: np.ndarray, nu: int, nv: int, outward: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Bilinear grid over four corners `(p00, p10, p01, p11)`; faces wound to face `outward`.

    Returns vertices, faces and the per-vertex `(s, t)` grid parameters.
    """
    p00, p10, p01, p11 = (np.asarray(c, dtype=np.float64) for c in corners)
    s, t = np.meshgrid(np.linspace(0, 1, nu + 1), np.linspace(0, 1, nv + 1))
    s, t = s.ravel(), t.ravel()
    vertices = (
        p00 * ((1 - s) * (1 - t))[:, None] + p10 * (s * (1 - t))[:, None]
        + p01 * ((1 - s) * t)[:, None] + p11 * (s * t)[:, None]
    )
    index = np.arange((nu + 1) * (nv + 1)).reshape(nv + 1, nu + 1)
    a, b = index[:-1, :-1].ravel(), index[:-1, 1:].ravel()
    c, d = index[1:, :-1].ravel(), index[1:, 1:].ravel()
    faces = np.vstack((np.column_stack((a, b, c)), np.column_stack((b, d, c))))
    normal = np.cross(p10 - p00, p01 - p00)
    if float(normal @ outward) < 0:
        faces = faces[:, ::-1]
    return vertices, faces, np.column_stack((s, t))


def _box(builder: _Builder, low, high, colour: np.ndarray, part: str, grid: int = 1) -> None:
    """Axis-aligned box as six separate panels (crisp edges under toon shading)."""
    (x0, y0, z0), (x1, y1, z1) = low, high
    panels = (
        (((x1, y0, z1), (x1, y0, z0), (x1, y1, z1), (x1, y1, z0)), (1, 0, 0)),
        (((x0, y0, z0), (x0, y0, z1), (x0, y1, z0), (x0, y1, z1)), (-1, 0, 0)),
        (((x0, y1, z1), (x1, y1, z1), (x0, y1, z0), (x1, y1, z0)), (0, 1, 0)),
        (((x0, y0, z0), (x1, y0, z0), (x0, y0, z1), (x1, y0, z1)), (0, -1, 0)),
        (((x0, y0, z1), (x1, y0, z1), (x0, y1, z1), (x1, y1, z1)), (0, 0, 1)),
        (((x1, y0, z0), (x0, y0, z0), (x1, y1, z0), (x0, y1, z0)), (0, 0, -1)),
    )
    for corners, outward in panels:
        vertices, faces, _ = _quad_grid(np.array(corners), grid, grid, np.array(outward, dtype=float))
        builder.add(vertices, faces, colour, part)


def _wheel(builder: _Builder, centre: np.ndarray, radius: float, width: float, outward_x: float) -> None:
    axle = trimesh.transformations.rotation_matrix(np.pi / 2, (0.0, 1.0, 0.0))
    tyre = trimesh.creation.cylinder(radius=radius, height=width, sections=24)
    tyre.apply_transform(axle)
    tyre.apply_translation(centre)
    builder.add(tyre.vertices, tyre.faces, _hex_srgb(TYRE), "wheel")
    hub = trimesh.creation.cylinder(radius=radius * 0.48, height=0.02, sections=16)
    hub.apply_transform(axle)
    hub.apply_translation(centre + np.array([outward_x * (width / 2 + 0.005), 0.0, 0.0]))
    builder.add(hub.vertices, hub.faces, _hex_srgb(HUB), "wheel-hub")


# --------------------------------------------------------------- proportions


@dataclass(frozen=True)
class Proportions:
    length: float
    height: float
    width: float
    wheel_radius: float
    clearance: float
    belt: float
    cabin_base: tuple[float, float]   # drawing columns, 0 = front
    cabin_roof: tuple[float, float]
    wheels_u: tuple[float, float]

    def z(self, u: float | np.ndarray) -> float | np.ndarray:
        """Drawing column (0 = front, left) to world Z (front = +Z)."""
        return self.length / 2 - np.asarray(u) * self.length

    def as_metadata(self) -> dict[str, Any]:
        return {
            "templateAspect": round(self.length / self.height, 3),
            "templateCabinBase": [round(v, 3) for v in self.cabin_base],
            "templateCabinRoof": [round(v, 3) for v in self.cabin_roof],
            "templateWheelsU": [round(v, 3) for v in self.wheels_u],
        }


def _runs(flags: np.ndarray) -> list[tuple[int, int]]:
    """Half-open `[start, end)` runs of True."""
    padded = np.concatenate(([False], flags, [False])).astype(np.int8)
    edges = np.flatnonzero(np.diff(padded))
    return list(zip(edges[::2], edges[1::2]))


def wheel_columns(mask: np.ndarray, band: float = 0.12) -> list[float]:
    """Centres (0..1 of width) of the separate ink runs touching the bottom band.

    A drawn car stands on its wheels, so the bottom of its silhouette breaks
    into separate runs — one per visible wheel — with the body's clearance in
    between. A slab or blob touches the ground as one run.
    """
    rows = np.flatnonzero(mask.any(axis=1))
    if len(rows) < 2:
        return []
    height = rows[-1] - rows[0] + 1
    bottom = mask[max(rows[-1] - max(int(round(height * band)), 1) + 1, 0):rows[-1] + 1]
    width = mask.shape[1]
    columns = bottom.any(axis=0)
    minimum = max(int(width * 0.03), 1)
    return [((a + b) / 2) / width for a, b in _runs(columns) if b - a >= minimum]


def proportions_for(drawing: Drawing | None, length: float = LENGTH_M) -> Proportions:
    aspect = DEFAULT_ASPECT if drawing is None else float(np.clip(drawing.aspect, *ASPECT_RANGE))
    height = length / aspect
    radius = WHEEL_RADIUS_RATIO * height
    base, roof = DEFAULT_CABIN["base"], DEFAULT_CABIN["roof"]
    wheels = DEFAULT_WHEELS_U
    if drawing is not None:
        profile = top_profile(drawing.mask)
        if profile is not None:
            bins = len(profile)
            body = np.flatnonzero(profile >= 0.72)
            top = np.flatnonzero(profile >= 0.93)
            if len(body) and len(top):
                b0 = float(np.clip(body[0] / bins, 0.08, 0.45))
                b1 = float(np.clip((body[-1] + 1) / bins, 0.62, 0.98))
                r0 = float(np.clip(top[0] / bins, b0 + 0.04, 0.6))
                r1 = float(np.clip((top[-1] + 1) / bins, max(r0 + 0.15, 0.6), b1 - 0.02))
                base, roof = (b0, b1), (r0, r1)
        found = wheel_columns(drawing.mask)
        front = [u for u in found if u < 0.5]
        rear = [u for u in found if u >= 0.5]
        if front and rear:
            wheels = (float(np.clip(front[0], 0.10, 0.35)), float(np.clip(rear[-1], 0.65, 0.90)))
    return Proportions(
        length=length,
        height=height,
        width=WIDTH_RATIO * length,
        wheel_radius=radius,
        clearance=CLEARANCE_RATIO * radius,
        belt=BELT_RATIO * height,
        cabin_base=base,
        cabin_roof=roof,
        wheels_u=wheels,
    )


# ---------------------------------------------------------------- painting


class _Sampler:
    """Block lookups into the drawing via summed-area tables.

    A side vertex stands for a block of drawing pixels, not one pixel, so a
    4 px line between two grid samples is still found. Paint is first mapped
    to the nearest crayon (or the drawing's own main colour), and a block
    shows its *majority* crayon: averaging would turn the edge between a
    yellow stripe and a blue body into an off-palette olive.
    """

    def __init__(self, drawing: Drawing) -> None:
        self.height, self.width = drawing.mask.shape
        self.main = np.asarray(drawing.main_srgb, dtype=np.float64)
        self.candidates = np.vstack((PALETTE_SRGB, self.main[None, :]))
        inside = drawing.mask
        outline = drawing.outline
        paint = inside & ~outline
        nearest = np.argmin(
            ((drawing.rgb[:, :, None, :] - self.candidates[None, None, :, :]) ** 2).sum(axis=3), axis=2
        )
        self._inside = self._table(inside.astype(np.float64))
        self._outline = self._table(outline.astype(np.float64))
        self._crayons = [self._table((paint & (nearest == k)).astype(np.float64)) for k in range(len(self.candidates))]
        self._outline_rgb = [self._table(drawing.rgb[:, :, k] * outline) for k in range(3)]

    @staticmethod
    def _table(values: np.ndarray) -> np.ndarray:
        table = np.zeros((values.shape[0] + 1, values.shape[1] + 1))
        table[1:, 1:] = values.cumsum(axis=0).cumsum(axis=1)
        return table

    @staticmethod
    def _block(table: np.ndarray, r0, r1, c0, c1) -> np.ndarray:
        return table[r1, c1] - table[r0, c1] - table[r1, c0] + table[r0, c0]

    def sample(self, u: np.ndarray, v: np.ndarray, du: float, dv: float) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        """Colour, inside-, outline- and main-colour flags at drawing coords `(u, v)` in [0, 1].

        The main flag marks blocks that show the drawing's main (body) colour:
        nothing drawn there, or a majority crayon equal to the main colour. A
        stripe, a drawn outline or any other crayon is a deliberate marking.
        """
        half_c = max(du * self.width / 2, 0.5)
        half_r = max(dv * self.height / 2, 0.5)
        cx, cy = u * self.width, v * self.height
        c0 = np.clip(np.floor(cx - half_c), 0, self.width - 1).astype(int)
        c1 = np.clip(np.ceil(cx + half_c), c0 + 1, self.width).astype(int)
        r0 = np.clip(np.floor(cy - half_r), 0, self.height - 1).astype(int)
        r1 = np.clip(np.ceil(cy + half_r), r0 + 1, self.height).astype(int)
        area = ((r1 - r0) * (c1 - c0)).astype(np.float64)
        inside = self._block(self._inside, r0, r1, c0, c1) / area >= INSIDE_SHARE
        outline_px = self._block(self._outline, r0, r1, c0, c1)
        votes = np.stack([self._block(table, r0, r1, c0, c1) for table in self._crayons], axis=1)
        voted = votes.sum(axis=1) > 0
        chosen = self.candidates[votes.argmax(axis=1)]
        colour = np.where(voted[:, None], chosen, self.main)
        is_outline = (outline_px / area >= OUTLINE_SHARE) & inside
        is_main = (~voted | np.all(chosen == self.main, axis=1) | ~inside) & ~is_outline
        if is_outline.any():
            dark = np.column_stack([self._block(t, r0, r1, c0, c1)[is_outline] for t in self._outline_rgb])
            colour[is_outline] = dark / outline_px[is_outline, None]
        colour[~inside] = self.main
        return colour, inside, is_outline, is_main


def _glassify(colour: np.ndarray, inside: np.ndarray, outline: np.ndarray, main: np.ndarray) -> np.ndarray:
    """Inside the window zone, show glass unless the player drew something distinct there."""
    out = colour.copy()
    lightness = (colour.max(axis=1) + colour.min(axis=1)) / 2
    chroma = colour.max(axis=1) - colour.min(axis=1)
    near_main = np.linalg.norm(colour - main, axis=1) <= GLASS_MAIN_DISTANCE
    whiteish = (lightness >= GLASS_WHITE_LIGHTNESS) & (chroma <= GLASS_WHITE_CHROMA)
    glass = (~inside | near_main | whiteish) & ~outline
    out[glass] = _hex_srgb(GLASS)
    return out


# ------------------------------------------------------------------ building


@dataclass
class TemplateCar:
    mesh: trimesh.Trimesh
    #: Linear RGB per vertex (what COLOR_0 stores).
    linear_colors: np.ndarray
    #: Part name per face.
    face_parts: np.ndarray
    #: Primary-paint weight per vertex, 0..1 (the GLB's `_SI_PAINT_0`).
    paint_weights: np.ndarray
    proportions: Proportions
    wheel_count: int
    #: True when the drawing is painted on the sides, False for main colour only.
    design: bool

    def metadata(self) -> dict[str, Any]:
        return {
            "template": TEMPLATE_VERSION,
            "templateDesign": self.design,
            "templateWheelCount": self.wheel_count,
            **self.proportions.as_metadata(),
        }


def build_template_car(drawing: Drawing | None, *, design: bool = True, shape: bool = True) -> TemplateCar:
    """Build the template car from a side-view drawing.

    `design` paints the drawing on the sides (else main colour only); `shape`
    takes proportions from it (else the default car — for a FRONT photo,
    whose outline says nothing about a side profile). The main colour always
    comes from the drawing when there is one.
    """
    p = proportions_for(drawing if shape else None)
    builder = _Builder()
    main = np.asarray(drawing.main_srgb) if drawing is not None else _hex_srgb("#d1d6e0")
    sampler = _Sampler(drawing) if (drawing is not None and design) else None

    half_w = p.width / 2
    front, back = p.length / 2, -p.length / 2

    def paint(z: np.ndarray, y: np.ndarray, du: float, dv: float,
              window: np.ndarray | None = None) -> tuple[np.ndarray, np.ndarray]:
        """Colour and primary-paint weight. Glass and deliberate markings weigh 0."""
        glass = np.zeros(len(z), dtype=bool) if window is None else window
        if sampler is None:
            colour = np.tile(main, (len(z), 1))
            colour[glass] = _hex_srgb(GLASS)
            return colour, (~glass).astype(np.float64)
        u = (front - z) / p.length
        v = 1 - y / p.height
        colour, inside, outline, is_main = sampler.sample(u, v, du, dv)
        if glass.any():
            colour[glass] = _glassify(colour[glass], inside[glass], outline[glass], sampler.main)
        return colour, (is_main & ~glass).astype(np.float64)

    # Lower body: the two long sides carry the drawing.
    nu, nv = BODY_GRID
    for sign in (1.0, -1.0):
        x = sign * half_w
        corners = np.array([(x, p.clearance, front), (x, p.clearance, back), (x, p.belt, front), (x, p.belt, back)])
        vertices, faces, _ = _quad_grid(corners, nu, nv, np.array([sign, 0.0, 0.0]))
        colour, weight = paint(vertices[:, 2], vertices[:, 1], 1 / nu, (p.belt - p.clearance) / p.height / nv)
        builder.add(vertices, faces, colour, "body-side", weight)
    # Bonnet, boot, nose, tail and floor: main colour (no drawing sees them).
    for corners, outward, part in (
        (((-half_w, p.belt, front), (half_w, p.belt, front), (-half_w, p.belt, back), (half_w, p.belt, back)), (0, 1, 0), "body-top"),
        (((-half_w, p.clearance, front), (half_w, p.clearance, front), (-half_w, p.belt, front), (half_w, p.belt, front)), (0, 0, 1), "body-front"),
        (((half_w, p.clearance, back), (-half_w, p.clearance, back), (half_w, p.belt, back), (-half_w, p.belt, back)), (0, 0, -1), "body-back"),
    ):
        vertices, faces, _ = _quad_grid(np.array(corners), 8, 8, np.array(outward, dtype=float))
        builder.add(vertices, faces, main, part, 1.0)
    vertices, faces, _ = _quad_grid(
        np.array([(-half_w, p.clearance, back), (half_w, p.clearance, back), (-half_w, p.clearance, front), (half_w, p.clearance, front)]),
        4, 4, np.array([0.0, -1.0, 0.0]),
    )
    builder.add(vertices, faces, _hex_srgb(BUMPER), "body-floor")

    # Cabin: trapezoid sides (windshield slope at the front), glass zones inset.
    cabin_w = half_w * CABIN_WIDTH_RATIO
    zb0, zb1 = p.z(p.cabin_base[0]), p.z(p.cabin_base[1])
    zr0, zr1 = p.z(p.cabin_roof[0]), p.z(p.cabin_roof[1])
    nu, nv = CABIN_GRID
    for sign in (1.0, -1.0):
        x = sign * cabin_w
        corners = np.array([(x, p.belt, zb0), (x, p.belt, zb1), (x, p.height, zr0), (x, p.height, zr1)])
        vertices, faces, st = _quad_grid(corners, nu, nv, np.array([sign, 0.0, 0.0]))
        s, t = st[:, 0], st[:, 1]
        window = (t > 0.18) & (t < 0.88) & (s > 0.10) & (s < 0.92)
        colour, weight = paint(vertices[:, 2], vertices[:, 1], abs(zb1 - zb0) / p.length / nu, (p.height - p.belt) / p.height / nv, window)
        builder.add(vertices, faces, colour, "cabin-side", weight)
    for corners, outward, part, colour, weight in (
        (((-cabin_w, p.height, zr0), (cabin_w, p.height, zr0), (-cabin_w, p.height, zr1), (cabin_w, p.height, zr1)), (0, 1, 0), "roof", main, 1.0),
        (((-cabin_w, p.belt, zb0), (cabin_w, p.belt, zb0), (-cabin_w, p.height, zr0), (cabin_w, p.height, zr0)), (0, 0.5, 1), "windshield", _hex_srgb(GLASS), 0.0),
        (((cabin_w, p.belt, zb1), (-cabin_w, p.belt, zb1), (cabin_w, p.height, zr1), (-cabin_w, p.height, zr1)), (0, 0.5, -1), "rear-window", _hex_srgb(GLASS), 0.0),
    ):
        vertices, faces, _ = _quad_grid(np.array(corners), 6, 6, np.array(outward, dtype=float))
        builder.add(vertices, faces, colour, part, weight)

    # Bumpers and lights: the cues that say "front" and "back" at a glance.
    bumper_h = 0.12 * p.height
    for z0, z1 in ((front - 0.02, front + 0.08), (back - 0.08, back + 0.02)):
        _box(builder, (-half_w * 1.01, p.clearance, z0), (half_w * 1.01, p.clearance + bumper_h, z1), _hex_srgb(BUMPER), "bumper")
    light_y0, light_y1 = p.belt - 0.30 * (p.belt - p.clearance), p.belt - 0.10 * (p.belt - p.clearance)
    for sx in (-1.0, 1.0):
        x0, x1 = sorted((sx * half_w * 0.55, sx * half_w * 0.88))
        _box(builder, (x0, light_y0, front - 0.01), (x1, light_y1, front + 0.04), _hex_srgb(HEADLIGHT), "headlight")
        _box(builder, (x0, light_y0, back - 0.04), (x1, light_y1, back + 0.01), _hex_srgb(TAILLIGHT), "taillight")

    # Exactly one set of wheels: two axles, one wheel per side.
    wheel_x = half_w - WHEEL_WIDTH_M / 2 + WHEEL_PROTRUDE_M
    wheel_count = 0
    for u in p.wheels_u:
        for sign in (1.0, -1.0):
            _wheel(builder, np.array([sign * wheel_x, p.wheel_radius, float(p.z(u))]), p.wheel_radius, WHEEL_WIDTH_M, sign)
            wheel_count += 1

    mesh, srgb, labels, paint_weights = builder.build()
    # Wheels touch the ground: the template stands exactly on y = 0.
    mesh.apply_translation((0.0, -float(mesh.vertices[:, 1].min()), 0.0))
    return TemplateCar(
        mesh=mesh,
        linear_colors=srgb_to_linear(srgb).astype(np.float32),
        face_parts=labels,
        paint_weights=paint_weights.astype(np.float32),
        proportions=p,
        wheel_count=wheel_count,
        design=sampler is not None,
    )
