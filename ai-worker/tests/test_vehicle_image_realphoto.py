"""Real-photo behaviour: saliency segmentation, lit paint, hue-guarded palette snap.

The golden fixtures are clean synthetic side views; real photos (measured on
eight Wikimedia Commons cars, see README "Photo analysis") fail differently:
white/black/grey cars against a white wall or a grey road, a shaded side that
outweighs the sunlit one, a dark red snapped to brown. These cases pin each
fix with small synthetic images and a fake saliency mask, so no model or
network is needed.
"""
from __future__ import annotations

import unittest

import conftest  # noqa: F401
import numpy as np
from PIL import Image, ImageDraw
from vehicle_image_fixtures import TARGET, contract, encode

from seoulisland_worker.vehicle_image.candidates import _island_hex
from seoulisland_worker.vehicle_image.color import delta_e, hex_to_lab
from seoulisland_worker.vehicle_image.errors import AnalysisFailure
from seoulisland_worker.vehicle_image.pipeline import analyze
from seoulisland_worker.vehicle_image.saliency import SaliencyUnavailable, make_saliency

W, H = 512, 340
CAR = (96, 120, 416, 270)  # x0, y0, x1, y1 of the body box


def car_photo(top: tuple[int, int, int], bottom: tuple[int, int, int], *, background=(236, 236, 232),
              split: float = 0.35) -> bytes:
    """A boxy car: upper `split` of the body in `top`, the rest in `bottom`, dark wheels, a plain backdrop."""
    image = Image.new("RGB", (W, H), background)
    draw = ImageDraw.Draw(image)
    x0, y0, x1, y1 = CAR
    cut = int(y0 + (y1 - y0) * split)
    draw.rectangle([x0, y0, x1, cut], fill=top)
    draw.rectangle([x0, cut, x1, y1], fill=bottom)
    for cx in (x0 + 70, x1 - 70):
        draw.ellipse([cx - 34, y1 - 30, cx + 34, y1 + 38], fill=(24, 24, 28))
    rng = np.random.default_rng(7)
    pixels = np.asarray(image, dtype=np.int16) + rng.integers(-3, 4, size=(H, W, 3))
    return encode(Image.fromarray(np.clip(pixels, 0, 255).astype(np.uint8)), "PNG")


def box_saliency(rgb: np.ndarray) -> np.ndarray:
    """Fake U2Net: 1 inside the car box and wheels, 0 outside."""
    mask = np.zeros(rgb.shape[:2], dtype=np.float32)
    height, width = mask.shape
    sx, sy = width / W, height / H
    x0, y0, x1, y1 = CAR
    mask[int(y0 * sy):int((y1 + 38) * sy), int(x0 * sx):int(x1 * sx)] = 1.0
    return mask


def comb_saliency(rgb: np.ndarray) -> np.ndarray:
    """Fake U2Net on a non-car: a comb (low convex-hull solidity)."""
    mask = np.zeros(rgb.shape[:2], dtype=np.float32)
    height, width = mask.shape
    mask[int(height * 0.6):int(height * 0.7), int(width * 0.1):int(width * 0.9)] = 1.0
    for index in range(6):
        x = int(width * (0.12 + index * 0.14))
        mask[int(height * 0.15):int(height * 0.6), x:x + int(width * 0.04)] = 1.0
    return mask


def run(data: bytes, saliency=None):
    return analyze(data, "image/png", TARGET, contract(), saliency=saliency)


def body(result) -> str:
    return result.candidates[0]["customization"]["bodyColor"]


class SaliencySegmentationTests(unittest.TestCase):
    def test_white_car_on_a_white_wall_needs_the_saliency_mask(self):
        photo = car_photo((246, 246, 244), (226, 226, 224), background=(240, 240, 238))
        with self.assertRaises(AnalysisFailure):
            run(photo)  # the border colour model sees no car
        result = run(photo, box_saliency)
        self.assertEqual(result.analysis["foreground"]["method"], "saliency")
        self.assertLess(delta_e(hex_to_lab(body(result)), hex_to_lab("#F6F6F4")), 8.0, body(result))

    def test_a_salient_object_that_is_not_car_shaped_is_refused(self):
        photo = car_photo((40, 90, 200), (40, 90, 200))
        with self.assertRaises(AnalysisFailure) as caught:
            run(photo, comb_saliency)
        self.assertEqual((caught.exception.code, caught.exception.reason), ("NO_VEHICLE_FOUND", "not-vehicle"))

    def test_same_bytes_and_mask_give_the_same_result(self):
        photo = car_photo((200, 40, 50), (150, 30, 38))
        first, second = run(photo, box_saliency), run(photo, box_saliency)
        self.assertEqual(first.candidates, second.candidates)
        self.assertEqual(first.analysis, second.analysis)


class LitPaintTests(unittest.TestCase):
    def test_a_red_car_is_its_sunlit_red_even_when_the_shade_is_larger(self):
        # 35 % sunlit red, 65 % shaded red: the shade is the bigger cluster
        result = run(car_photo((205, 38, 48), (120, 24, 30), background=(120, 150, 190)))
        self.assertLess(delta_e(hex_to_lab(body(result)), hex_to_lab("#CD2630")), 12.0, body(result))
        # the sunlit red is the body, so it must not come back as the "second colour"
        secondary = result.candidates[0]["customization"]["secondaryColor"]
        self.assertGreater(delta_e(hex_to_lab(secondary), hex_to_lab("#CD2630")), 20.0, secondary)

    def test_a_white_car_in_partial_shade_is_white_not_grey(self):
        result = run(car_photo((244, 244, 242), (168, 168, 166), background=(70, 110, 60)))
        self.assertGreater(hex_to_lab(body(result))[0], 85.0, body(result))

    def test_a_black_car_stays_black(self):
        result = run(car_photo((70, 70, 74), (22, 22, 26), background=(200, 205, 210), split=0.25))
        self.assertLess(hex_to_lab(body(result))[0], 30.0, body(result))


class PaletteSnapTests(unittest.TestCase):
    def test_dark_red_is_never_snapped_to_brown(self):
        code, distance = _island_hex(np.array(hex_to_lab("#842B28")))
        self.assertNotEqual(code, "#8B5E3C")
        hue = np.degrees(np.arctan2(*hex_to_lab(code)[2:0:-1])) % 360
        self.assertLess(min(abs(hue - 30), 360 - abs(hue - 30)), 35, (code, distance))

    def test_close_colours_still_snap_to_the_palette(self):
        code, distance = _island_hex(np.array(hex_to_lab("#FF6E6A")))
        self.assertEqual(code, "#FF6B6B")
        self.assertIsNotNone(distance)

    def test_far_colours_are_clamped_not_snapped(self):
        code, distance = _island_hex(np.array(hex_to_lab("#00FF00")))
        self.assertIsNone(distance)
        self.assertNotEqual(code, "#6AD28A")


class SegmenterChoiceTests(unittest.TestCase):
    def test_border_mode_never_loads_a_model(self):
        def loader():
            raise AssertionError("must not load")
        self.assertIsNone(make_saliency("border", loader=loader))

    def test_auto_falls_back_to_the_border_model(self):
        def loader():
            raise ImportError("no rembg")
        self.assertIsNone(make_saliency("auto", loader=loader))

    def test_u2net_mode_refuses_to_start_without_the_model(self):
        def loader():
            raise ImportError("no rembg")
        with self.assertRaises(SaliencyUnavailable):
            make_saliency("u2net", loader=loader)

    def test_auto_uses_the_model_when_it_loads(self):
        self.assertIs(make_saliency("auto", loader=lambda: box_saliency), box_saliency)

    def test_unknown_mode_is_a_config_error(self):
        with self.assertRaises(SaliencyUnavailable):
            make_saliency("magic")


if __name__ == "__main__":
    unittest.main()
