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


    def test_front_photo_in_both_slots_is_rejected(self):
        # 1108 #3 세트 C: 같은 정면 사진을 옆면 칸에도 넣으면 길이/폭 = 1.0 이라 통과했다
        front = car(800, 600, (200, 200, 600, 440))
        report = check_views({"FRONT": front, "RIGHT": front})
        self.assertFalse(report.passed)
        self.assertIn("PROPORTION_MISMATCH", report.failures)

    def test_side_too_short_for_the_front_is_a_different_car(self):
        # 넓은 차 정면(2.0) + 짧은 차 옆면(2.36) = 길이/폭 1.18: 그런 차는 없다 (초소형차도 1.4 안팎)
        wide_front = car(800, 600, (150, 220, 650, 470))   # 500 x 250 -> 2.0
        short_side = car(1000, 600, (200, 200, 790, 450))  # 590 x 250 -> 2.36
        self.assertIn("PROPORTION_MISMATCH", check_views({"FRONT": wide_front, "RIGHT": short_side}).failures)

    def test_a_tiny_city_car_still_passes(self):
        # 2인승 초소형차 사진: 정면(거울 포함) 1.2 · 옆면 1.75 -> 길이/폭 1.46
        front = car(800, 600, (220, 150, 580, 450))        # 360 x 300 -> 1.2
        side = car(1000, 600, (240, 150, 765, 450))  # 525 x 300 -> 1.75
        report = check_views({"FRONT": front, "RIGHT": side})
        self.assertTrue(report.passed, report.failures)


    def test_photo_whose_background_is_not_separated_is_not_judged(self):
        # 1108 #3 실사진 쌍: 잔디 · 하늘 배경이면 테두리 색 모델이 화면 전체를 차로 본다 (네 가장자리 모두 닿음)
        # -> 실제 같은 차 사진 4쌍이 전부 FRONT_CROPPED · SIDE_CROPPED 로 거절됐다. 판단할 수 없으면 막지 않는다
        def outdoor(box, colour):
            img = Image.new("RGB", (800, 600), (90, 160, 60))           # grass
            d = ImageDraw.Draw(img)
            d.rectangle((0, 0, 800, 220), fill=(140, 190, 240))         # sky
            d.rectangle((0, 0, 260, 600), fill=(40, 90, 40))            # trees on the left edge
            d.rectangle(box, fill=colour)
            return img
        front = outdoor((300, 250, 560, 420), (200, 40, 40))
        side = outdoor((150, 280, 700, 420), (200, 40, 40))
        report = check_views({"FRONT": front, "RIGHT": side})
        self.assertTrue(report.passed, report.failures)
        self.assertEqual(report.metrics["skipped"], "background-not-separated")

    def test_a_car_cut_on_three_edges_is_still_cropped(self):
        front = car(800, 600, (200, 200, 600, 440))
        cut_side = car(1000, 600, (0, 0, 800, 600))  # left, top, bottom
        self.assertIn("SIDE_CROPPED", check_views({"FRONT": front, "RIGHT": cut_side}).failures)


class SegmenterViewTests(unittest.TestCase):
    """With a salient-object segmenter (U2Net on the GPU box) the views are cut out properly (1108 #3)."""

    @staticmethod
    def segmenter(box_by_size):
        def saliency(rgb):
            mask = np.zeros(rgb.shape[:2], dtype=np.float32)
            x0, y0, x1, y1 = box_by_size[rgb.shape[1]]
            mask[y0:y1, x0:x1] = 1.0
            return mask
        return saliency

    def test_outdoor_photos_of_the_same_car_are_judged_and_pass(self):
        front = Image.new("RGB", (800, 600), (90, 160, 60))
        side = Image.new("RGB", (1000, 600), (90, 160, 60))
        saliency = self.segmenter({800: (200, 200, 600, 440), 1000: (100, 230, 900, 440)})
        report = check_views({"FRONT": front, "RIGHT": side}, saliency=saliency)
        self.assertTrue(report.passed, report.failures)
        self.assertNotIn("skipped", report.metrics)
        self.assertEqual(report.metrics["segmenter"], "saliency")

    def test_a_car_filling_the_frame_is_cropped_not_skipped(self):
        # 경계 색 모델은 화면을 꽉 채운 차와 배경 섞인 사진을 구분 못 해 판단을 보류했다. 분할기가 있으면 잘림으로 잡는다
        front = car(800, 600, (200, 200, 600, 440))
        side = Image.new("RGB", (1000, 240), (200, 40, 40))
        saliency = self.segmenter({800: (200, 200, 600, 440), 1000: (0, 0, 1000, 240)})
        report = check_views({"FRONT": front, "RIGHT": side}, saliency=saliency)
        self.assertIn("SIDE_CROPPED", report.failures)

    def test_an_empty_segmenter_mask_falls_back_to_the_border_model(self):
        front = car(800, 600, (200, 200, 600, 440))
        side = car(1000, 600, (100, 230, 900, 440))
        report = check_views({"FRONT": front, "RIGHT": side}, saliency=lambda rgb: np.zeros(rgb.shape[:2], dtype=np.float32))
        self.assertTrue(report.passed, report.failures)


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
