"""Front + side photo consistency, stable build ids and the symmetry gate (work order area 4)."""
from __future__ import annotations

import unittest

import numpy as np
import trimesh
from PIL import Image, ImageDraw

from seoulisland_worker.vehicle_views import (
    MAX_ASYMMETRY,
    ViewMismatch,
    build_id,
    check_views,
    require_consistent,
    symmetry_error,
)


def car(width: int, height: int, box: tuple[int, int, int, int], colour=(200, 40, 40), wheels: bool = False) -> Image.Image:
    """A car-like blob on a white background (box = x0, y0, x1, y1)."""
    img = Image.new("RGB", (width, height), (245, 245, 245))
    d = ImageDraw.Draw(img)
    d.rectangle(box, fill=colour)
    if wheels:
        x0, y0, x1, y1 = box
        r = (y1 - y0) // 4
        for cx in (x0 + (x1 - x0) // 5, x1 - (x1 - x0) // 5):
            d.ellipse((cx - r, y1 - r, cx + r, y1 + r), fill=(20, 20, 20))
    return img


class ViewConsistencyTests(unittest.TestCase):
    def test_same_car_front_and_side_passes(self):
        front = car(800, 600, (200, 200, 600, 440))        # 400 x 240 -> 1.67
        side = car(1000, 600, (100, 230, 900, 440), wheels=True)  # 800 x 210 -> 3.8
        report = check_views({"FRONT": front, "RIGHT": side})
        self.assertTrue(report.passed, report.failures)
        self.assertGreater(report.metrics["lengthToWidth"], 1.0)

    def test_single_view_and_unreadable_views_are_not_blocked(self):
        self.assertTrue(check_views({"FRONT": car(400, 300, (100, 100, 300, 200))}).passed)
        flat = Image.new("RGB", (400, 300), (200, 40, 40))
        self.assertTrue(check_views({"FRONT": flat, "LEFT": flat}).passed, "no outline -> cannot judge -> not blocked")

    def test_different_cars_or_cropped_photos_are_rejected_with_reasons(self):
        front = car(800, 600, (200, 200, 600, 440), colour=(200, 40, 40))
        blue_side = car(1000, 600, (100, 230, 900, 440), colour=(30, 60, 220))
        report = check_views({"FRONT": front, "RIGHT": blue_side})
        self.assertFalse(report.passed)
        self.assertIn("COLOR_MISMATCH", report.failures)

        cropped_side = car(1000, 600, (0, 0, 1000, 440))  # touches top, left and right edges
        self.assertIn("SIDE_CROPPED", check_views({"FRONT": front, "LEFT": cropped_side}).failures)

        tall_side = car(1000, 600, (400, 50, 600, 550))  # 200 x 500: not a side view
        self.assertIn("SIDE_ASPECT", check_views({"FRONT": front, "RIGHT": tall_side}).failures)

        with self.assertRaises(ViewMismatch) as caught:
            require_consistent({"FRONT": front, "RIGHT": blue_side})
        self.assertEqual(caught.exception.code, "INPUT_VIEW_MISMATCH")
        self.assertFalse(caught.exception.retryable)
        self.assertIn("다시 올려", str(caught.exception))


class BuildIdTests(unittest.TestCase):
    def test_same_inputs_and_settings_give_the_same_id_and_seed(self):
        settings = {"steps": 5, "octreeResolution": 256}
        a = build_id(["sha-front", "sha-side"], "seoul-car", settings, "views-1")
        b = build_id(["sha-side", "sha-front"], "seoul-car", dict(settings), "views-1")
        self.assertEqual(a, b, "input order does not matter")
        self.assertNotEqual(a, build_id(["sha-front", "sha-other"], "seoul-car", settings, "views-1"))
        self.assertNotEqual(a, build_id(["sha-front", "sha-side"], "seoul-car", {"steps": 6, "octreeResolution": 256}, "views-1"))
        self.assertTrue(0 <= a[1] < 2**31)


class SymmetryTests(unittest.TestCase):
    def test_symmetric_body_passes_and_one_sided_body_fails(self):
        body = trimesh.creation.box(extents=(1.8, 1.4, 4.2))
        self.assertLess(symmetry_error(body), 0.03)  # 표본 점 사이 간격만큼의 오차 (상한 0.06 보다 한참 아래)
        lopsided = trimesh.creation.box(extents=(1.8, 1.4, 4.2))
        lopsided.apply_translation((1.5, 0, 0))  # whole body on one side of the centre line
        self.assertGreater(symmetry_error(lopsided), MAX_ASYMMETRY)
        self.assertEqual(symmetry_error(trimesh.Trimesh()), 1.0)


if __name__ == "__main__":
    unittest.main()
