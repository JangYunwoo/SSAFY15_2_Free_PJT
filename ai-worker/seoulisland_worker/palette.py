"""Bring projected drawing colours back to the island's palette.

Photo projection blends what it samples: anti-aliased edges, the dark outline
around every shape and the white board all bleed into neighbouring vertices,
so a car drawn in the garage's clean blue comes back a muddy navy. The game
renders cars with flat toon shading, where a handful of clean colours reads
far better than a smooth gradient of muddy ones.

So the vertex colours are grouped into a few clusters, each cluster takes one
colour, and that colour is

  * **snapped** to the nearest garage/game palette colour when it is close in
    CIELAB (the player almost certainly picked that crayon), otherwise
  * **clamped** to the style profile's saturation and lightness range
    (``asset_style_profiles.palette_config_json``: ``clampSaturation``,
    ``clampLightnessMin``, ``clampLightnessMax``), so off-palette colours still
    sit in the game's soft range.

Inputs and outputs are linear RGB in ``[0, 1]`` (what the GLB stores).
"""

from __future__ import annotations

import colorsys

import numpy as np
from scipy.cluster.vq import kmeans2

#: The garage crayons (``frontend/src/components/DrawCanvas.jsx`` ``COLORS``)
#: plus the starter car's glass and seat (``frontend/src/game/car.js``).
PALETTE_HEX = (
    "#2b2b33", "#ff6b6b", "#ff8fa3", "#ffb703", "#6ad28a", "#5aa9e6", "#9b7ede", "#8b5e3c", "#ffffff",
    "#cfeaf6", "#fff3d6",
)

#: Most colours a car keeps. A drawing rarely uses more crayons than this, and
#: fewer colour bands is what makes toon shading look intentional.
MAX_COLORS = 6

#: CIELAB distance under which a cluster is taken to be a palette crayon.
SNAP_DELTA_E = 30.0

#: Used when the job's style profile carries no palette config.
DEFAULT_CONFIG = {"clampSaturation": 0.82, "clampLightnessMin": 0.18, "clampLightnessMax": 0.94}

SEED = 1234


def srgb_to_linear(c: np.ndarray) -> np.ndarray:
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(c: np.ndarray) -> np.ndarray:
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.0031308, 12.92 * c, 1.055 * c ** (1 / 2.4) - 0.055)


def linear_to_lab(linear: np.ndarray) -> np.ndarray:
    """Linear sRGB (D65) to CIELAB."""
    m = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = np.clip(linear, 0, 1) @ m.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > (6 / 29) ** 3, np.cbrt(xyz), xyz / (3 * (6 / 29) ** 2) + 4 / 29)
    return np.column_stack((116 * f[:, 1] - 16, 500 * (f[:, 0] - f[:, 1]), 200 * (f[:, 1] - f[:, 2])))


def _hex_to_srgb(code: str) -> tuple[float, float, float]:
    return tuple(int(code[i:i + 2], 16) / 255 for i in (1, 3, 5))


PALETTE_SRGB = np.array([_hex_to_srgb(code) for code in PALETTE_HEX])
PALETTE_LAB = linear_to_lab(srgb_to_linear(PALETTE_SRGB))


def clamp_hsl(srgb: tuple[float, float, float], config: dict) -> tuple[float, float, float]:
    """Cap saturation and keep lightness inside the profile's range (HSL)."""
    h, l, s = colorsys.rgb_to_hls(*srgb)
    s = min(s, float(config.get("clampSaturation", DEFAULT_CONFIG["clampSaturation"])))
    low = float(config.get("clampLightnessMin", DEFAULT_CONFIG["clampLightnessMin"]))
    high = float(config.get("clampLightnessMax", DEFAULT_CONFIG["clampLightnessMax"]))
    l = min(max(l, low), high)
    return colorsys.hls_to_rgb(h, l, s)


def stylize_colors(
    linear_colors: np.ndarray, palette_config: dict | None = None
) -> tuple[np.ndarray, dict[str, object]]:
    """Return per-vertex linear colours reduced to the island palette, plus a report."""
    config = {**DEFAULT_CONFIG, **(palette_config or {})}
    colors = np.asarray(linear_colors, dtype=np.float64)
    if colors.ndim != 2 or colors.shape[1] != 3 or len(colors) == 0:
        return np.asarray(linear_colors, dtype=np.float32), {"paletteMode": "skipped"}

    lab = linear_to_lab(colors)
    k = min(MAX_COLORS, len(np.unique(np.round(lab, 1), axis=0)))
    if k <= 1:
        centres, labels = lab[:1], np.zeros(len(lab), dtype=int)
    else:
        centres, labels = kmeans2(lab, k, minit="++", seed=SEED)

    out = np.empty_like(colors)
    swatches: list[str] = []
    snapped = 0
    for index in range(len(centres)):
        members = labels == index
        if not members.any():
            continue
        mean_linear = colors[members].mean(axis=0)
        distance = np.linalg.norm(PALETTE_LAB - linear_to_lab(mean_linear[None])[0], axis=1)
        nearest = int(distance.argmin())
        if distance[nearest] <= SNAP_DELTA_E:
            srgb = tuple(PALETTE_SRGB[nearest])
            snapped += int(members.sum())
        else:
            srgb = clamp_hsl(tuple(linear_to_srgb(mean_linear)), config)
        out[members] = srgb_to_linear(np.asarray(srgb))
        swatch = "#" + "".join(f"{round(c * 255):02x}" for c in srgb)
        if swatch not in swatches:
            swatches.append(swatch)

    return out.astype(np.float32), {
        "paletteMode": "island-palette",
        "paletteColors": swatches,
        "paletteSnappedShare": round(snapped / len(colors), 4),
    }


#: Most swatches reported for a per-vertex snap; the colours themselves are
#: never limited, only the metadata list.
MAX_REPORTED_SWATCHES = 12


def snap_colors(
    linear_colors: np.ndarray, palette_config: dict | None = None
) -> tuple[np.ndarray, dict[str, object]]:
    """Snap each colour on its own to the island palette — no clustering.

    For the template car, whose colours are already the drawing's crayons
    plus fixed part colours (glass, tyres, lights). Clustering those into
    `MAX_COLORS` groups would merge a tail light into the body or a thin
    stripe into its neighbour; snapping per colour keeps every crayon the
    player used. Anti-aliased in-between colours still land on a crayon.
    """
    config = {**DEFAULT_CONFIG, **(palette_config or {})}
    colors = np.asarray(linear_colors, dtype=np.float64)
    if colors.ndim != 2 or colors.shape[1] != 3 or len(colors) == 0:
        return np.asarray(linear_colors, dtype=np.float32), {"paletteMode": "skipped"}

    unique, inverse, counts = np.unique(
        np.round(colors, 4), axis=0, return_inverse=True, return_counts=True
    )
    inverse = np.asarray(inverse).reshape(-1)
    lab = linear_to_lab(unique)
    distance = np.linalg.norm(lab[:, None, :] - PALETTE_LAB[None, :, :], axis=2)
    nearest = distance.argmin(axis=1)
    snapped_flags = distance[np.arange(len(unique)), nearest] <= SNAP_DELTA_E
    mapped_srgb = np.empty_like(unique)
    for index in range(len(unique)):
        if snapped_flags[index]:
            mapped_srgb[index] = PALETTE_SRGB[nearest[index]]
        else:
            mapped_srgb[index] = clamp_hsl(tuple(linear_to_srgb(unique[index])), config)
    out = srgb_to_linear(mapped_srgb)[inverse]

    usage: dict[str, int] = {}
    for index in range(len(unique)):
        swatch = "#" + "".join(f"{round(c * 255):02x}" for c in mapped_srgb[index])
        usage[swatch] = usage.get(swatch, 0) + int(counts[index])
    ordered = sorted(usage, key=lambda key: (-usage[key], key))
    return out.astype(np.float32), {
        "paletteMode": "island-palette-snap",
        "paletteColors": ordered[:MAX_REPORTED_SWATCHES],
        "paletteSnappedShare": round(float(counts[snapped_flags].sum()) / len(colors), 4),
    }
