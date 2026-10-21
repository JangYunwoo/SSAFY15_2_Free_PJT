"""sRGB ↔ CIELAB (D65) helpers for photo analysis.

The forward transform is `palette.linear_to_lab` — the same matrix the GLB
colour path uses — so a colour measured here and a colour snapped there are
in one space. The inverse uses the exact inverse of that matrix, so
``lab_to_srgb8(srgb8_to_lab(c))`` round-trips to within one 8-bit step.

Hex output follows the Customization v1 rule: upper-case ``#RRGGBB``.
Rounding is ``floor(v + 0.5)`` (not banker's rounding), clamped to 0..255.
"""

from __future__ import annotations

import math

import numpy as np

from ..palette import linear_to_lab, linear_to_srgb, srgb_to_linear

_M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
_M_INV = np.linalg.inv(_M)
_WHITE = np.array([0.95047, 1.0, 1.08883])
_EPS = 6 / 29


def srgb8_to_lab(rgb: np.ndarray) -> np.ndarray:
    """``(..., 3)`` uint8/float 0..255 sRGB → ``(..., 3)`` CIELAB float64."""
    array = np.asarray(rgb, dtype=np.float64)
    shape = array.shape
    flat = array.reshape(-1, 3) / 255.0
    return linear_to_lab(srgb_to_linear(flat)).reshape(shape)


def lab_to_linear(lab: np.ndarray) -> np.ndarray:
    """CIELAB → linear sRGB, *unclamped* (out-of-gamut values leave 0..1)."""
    lab = np.asarray(lab, dtype=np.float64).reshape(-1, 3)
    fy = (lab[:, 0] + 16) / 116
    fx = fy + lab[:, 1] / 500
    fz = fy - lab[:, 2] / 200

    def inverse(f: np.ndarray) -> np.ndarray:
        return np.where(f > _EPS, f ** 3, 3 * _EPS ** 2 * (f - 4 / 29))

    xyz = np.column_stack((inverse(fx), inverse(fy), inverse(fz))) * _WHITE
    return xyz @ _M_INV.T


def in_gamut(lab: np.ndarray, tolerance: float = 1e-6) -> bool:
    linear = lab_to_linear(lab)
    return bool(np.all(linear >= -tolerance) and np.all(linear <= 1 + tolerance))


def lab_to_srgb8(lab: np.ndarray) -> tuple[int, int, int]:
    """One CIELAB colour → clamped 8-bit sRGB, ``floor(v·255 + 0.5)``."""
    srgb = linear_to_srgb(np.clip(lab_to_linear(lab)[0], 0.0, 1.0))
    return tuple(int(min(255, max(0, math.floor(channel * 255 + 0.5)))) for channel in srgb)  # type: ignore[return-value]


def to_hex(rgb: tuple[int, int, int]) -> str:
    return "#" + "".join(f"{int(channel):02X}" for channel in rgb)


def hex_to_srgb8(code: str) -> tuple[int, int, int]:
    return tuple(int(code[index:index + 2], 16) for index in (1, 3, 5))  # type: ignore[return-value]


def hex_to_lab(code: str) -> np.ndarray:
    return srgb8_to_lab(np.array(hex_to_srgb8(code), dtype=np.float64))


def lab_hex(lab: np.ndarray) -> str:
    return to_hex(lab_to_srgb8(lab))


def delta_e(left: np.ndarray, right: np.ndarray) -> float:
    """CIE ΔE76 — the metric `photo-cases.v1.json` states its tolerances in."""
    return float(np.linalg.norm(np.asarray(left, dtype=np.float64) - np.asarray(right, dtype=np.float64)))


def chroma(lab: np.ndarray) -> np.ndarray:
    lab = np.asarray(lab, dtype=np.float64)
    return np.hypot(lab[..., 1], lab[..., 2])


def with_lch(lab: np.ndarray, *, lightness: float | None = None, chroma_value: float | None = None,
             hue_deg: float | None = None) -> np.ndarray:
    """Replace any of L, C, h; then pull chroma in until the colour is in gamut.

    Chroma is reduced in fixed 0.5 steps (deterministic, no solver), keeping
    lightness and hue — the perceptual intent of "more vivid" or "simpler".
    """
    lab = np.asarray(lab, dtype=np.float64).reshape(3)
    current_c = float(math.hypot(lab[1], lab[2]))
    current_h = math.degrees(math.atan2(lab[2], lab[1])) % 360.0
    l_value = float(lab[0] if lightness is None else lightness)
    c_value = float(current_c if chroma_value is None else chroma_value)
    h_value = float(current_h if hue_deg is None else hue_deg)
    l_value = min(100.0, max(0.0, l_value))
    c_value = max(0.0, c_value)
    radians = math.radians(h_value)
    while True:
        candidate = np.array([l_value, c_value * math.cos(radians), c_value * math.sin(radians)])
        if c_value <= 0.0 or in_gamut(candidate):
            return candidate
        c_value = max(0.0, c_value - 0.5)
