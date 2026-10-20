"""Reducing projected drawing colours to the island palette."""

from __future__ import annotations

import colorsys
import unittest

import conftest  # noqa: F401  (puts the package on sys.path)
import numpy as np

from seoulisland_worker.palette import (
    MAX_COLORS,
    linear_to_srgb,
    srgb_to_linear,
    stylize_colors,
)


def linear(hex_code: str) -> np.ndarray:
    return srgb_to_linear(np.array([int(hex_code[i:i + 2], 16) / 255 for i in (1, 3, 5)]))


def as_hex(linear_rgb: np.ndarray) -> str:
    return "#" + "".join(f"{round(c * 255):02x}" for c in linear_to_srgb(np.asarray(linear_rgb, dtype=float)))


def muddy(hex_code: str, count: int, rng: np.random.Generator, toward_black: float = 0.35) -> np.ndarray:
    """A crayon colour after projection: darkened by outline bleed, with noise."""
    base = linear(hex_code) * (1 - toward_black)
    return np.clip(base + rng.normal(0, 0.01, (count, 3)), 0, 1)


class StylizeColorsTest(unittest.TestCase):
    def setUp(self):
        self.rng = np.random.default_rng(7)

    def test_muddy_crayon_colours_snap_back_to_the_crayons(self):
        colors = np.vstack([
            muddy("#5aa9e6", 600, self.rng),   # body
            muddy("#cfeaf6", 200, self.rng, toward_black=0.1),   # glass
            muddy("#2b2b33", 300, self.rng, toward_black=0.0),   # wheels
        ])
        out, info = stylize_colors(colors)
        self.assertEqual(as_hex(out[0]), "#5aa9e6")
        self.assertEqual(as_hex(out[700]), "#cfeaf6")
        self.assertEqual(as_hex(out[900]), "#2b2b33")
        self.assertEqual(info["paletteSnappedShare"], 1.0)
        self.assertEqual(sorted(info["paletteColors"]), ["#2b2b33", "#5aa9e6", "#cfeaf6"])

    def test_off_palette_colour_is_clamped_into_the_soft_range(self):
        neon = np.tile(linear("#00ff00"), (100, 1))
        out, info = stylize_colors(neon, {"clampSaturation": 0.82, "clampLightnessMin": 0.18,
                                          "clampLightnessMax": 0.94})
        r, g, b = linear_to_srgb(out[0].astype(float))
        _, lightness, saturation = colorsys.rgb_to_hls(r, g, b)
        self.assertLessEqual(saturation, 0.82 + 1e-3)
        self.assertTrue(0.18 - 1e-3 <= lightness <= 0.94 + 1e-3)
        self.assertEqual(info["paletteSnappedShare"], 0.0)

    def test_profile_limits_are_honoured(self):
        neon = np.tile(linear("#00ff00"), (10, 1))
        out, _ = stylize_colors(neon, {"clampSaturation": 0.4})
        _, _, saturation = colorsys.rgb_to_hls(*linear_to_srgb(out[0].astype(float)))
        self.assertLessEqual(saturation, 0.4 + 1e-3)

    def test_never_more_than_max_colours_and_one_colour_per_cluster(self):
        colors = self.rng.random((2000, 3))
        out, info = stylize_colors(colors)
        self.assertLessEqual(len(np.unique(np.round(out, 6), axis=0)), MAX_COLORS)
        self.assertLessEqual(len(info["paletteColors"]), MAX_COLORS)
        self.assertEqual(out.shape, colors.shape)
        self.assertEqual(out.dtype, np.float32)

    def test_deterministic(self):
        colors = self.rng.random((500, 3))
        first, _ = stylize_colors(colors)
        second, _ = stylize_colors(colors)
        np.testing.assert_array_equal(first, second)

    def test_single_colour_and_empty_input(self):
        out, info = stylize_colors(np.tile(linear("#ff8fa3"), (5, 1)))
        self.assertEqual(info["paletteColors"], ["#ff8fa3"])
        _, info = stylize_colors(np.zeros((0, 3)))
        self.assertEqual(info["paletteMode"], "skipped")


if __name__ == "__main__":
    unittest.main()
