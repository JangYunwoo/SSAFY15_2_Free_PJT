"""Which end of a side-view drawing is the front, and mirroring it to the left."""

from __future__ import annotations

import unittest

import conftest  # noqa: F401  (puts the package on sys.path)
import numpy as np
from PIL import Image, ImageDraw, ImageOps

from seoulisland_worker.heading import detect_front, orient_drawing
from seoulisland_worker.providers.hunyuan import HunyuanProvider

W, H = 768, 512

# Every outline faces LEFT (front on image-left), in garage board pixels.
SEDAN = [(112, 338), (112, 296), (130, 268), (152, 262), (250, 250), (318, 192), (340, 178),
         (522, 177), (548, 180), (564, 194), (616, 250), (646, 256), (666, 275), (666, 338)]
HATCHBACK = [(110, 338), (110, 290), (140, 262), (240, 250), (330, 180), (600, 178), (625, 190), (640, 338)]
PICKUP = [(100, 338), (100, 280), (130, 262), (220, 255), (270, 180), (380, 178), (385, 260),
          (660, 262), (660, 338)]
VAN = [(100, 338), (100, 270), (180, 175), (650, 170), (655, 338)]
BUS = [(100, 338), (100, 170), (660, 170), (660, 338)]
SYMMETRIC = [(120, 338), (120, 260), (260, 260), (310, 190), (460, 190), (510, 260), (650, 260), (650, 338)]


def silhouette(outline, *, mirror=False, line=False) -> np.ndarray:
    image = Image.new("L", (W, H), 0)
    draw = ImageDraw.Draw(image)
    if line:
        draw.line(outline + [outline[0]], fill=255, width=8)
    else:
        draw.polygon(outline, fill=255)
    xs = [x for x, _ in outline]
    for cx in (min(xs) + 100, max(xs) - 100):
        box = (cx - 40, 300, cx + 40, 380)
        draw.ellipse(box, outline=255, width=8) if line else draw.ellipse(box, fill=255)
    if mirror:
        image = ImageOps.mirror(image)
    return np.asarray(image) > 127


def cutout(outline, *, mirror=False) -> Image.Image:
    alpha = Image.fromarray(silhouette(outline, mirror=mirror).astype(np.uint8) * 255)
    rgba = Image.new("RGBA", (W, H), (255, 80, 80, 0))
    rgba.putalpha(alpha)
    return rgba


class DetectFrontTest(unittest.TestCase):
    CARS = {"sedan": SEDAN, "hatchback": HATCHBACK, "pickup": PICKUP, "van": VAN}

    def test_left_facing_cars_stay_left(self):
        for name, outline in self.CARS.items():
            for line in (False, True):
                with self.subTest(name=name, line=line):
                    self.assertEqual(detect_front(silhouette(outline, line=line)).front, "left")

    def test_right_facing_cars_are_detected(self):
        for name, outline in self.CARS.items():
            for line in (False, True):
                with self.subTest(name=name, line=line):
                    heading = detect_front(silhouette(outline, mirror=True, line=line))
                    self.assertEqual(heading.front, "right")
                    self.assertTrue(heading.decided)

    def test_symmetric_shapes_keep_the_default_without_deciding(self):
        # No evidence either way: never flip, because the garage asks for front-left.
        for name, outline in {"bus": BUS, "symmetric": SYMMETRIC}.items():
            for mirror in (False, True):
                with self.subTest(name=name, mirror=mirror):
                    heading = detect_front(silhouette(outline, mirror=mirror))
                    self.assertEqual(heading.front, "left")
                    self.assertFalse(heading.decided)

    def test_empty_or_tiny_drawing_keeps_the_default(self):
        self.assertEqual(detect_front(np.zeros((H, W), dtype=bool)).front, "left")
        dot = np.zeros((H, W), dtype=bool)
        dot[200:210, 300:310] = True
        self.assertFalse(detect_front(dot).decided)

    def test_metadata_reports_the_decision(self):
        meta = detect_front(silhouette(VAN, mirror=True)).as_metadata()
        self.assertEqual(meta["drawingFront"], "right")
        self.assertTrue(meta["drawingFrontDecided"])
        self.assertLess(meta["drawingFrontScore"], 0)


class OrientDrawingTest(unittest.TestCase):
    def test_right_facing_drawing_is_mirrored_to_face_left(self):
        image, heading = orient_drawing(cutout(HATCHBACK, mirror=True))
        self.assertEqual(heading.front, "right")
        np.testing.assert_array_equal(np.asarray(image.getchannel("A")) > 127, silhouette(HATCHBACK))

    def test_left_facing_drawing_is_passed_through_untouched(self):
        original = cutout(HATCHBACK)
        image, heading = orient_drawing(original)
        self.assertEqual(heading.front, "left")
        self.assertIs(image, original)

    def test_lone_garage_drawing_reaches_hunyuan_front_left(self):
        provider = HunyuanProvider(config=None)  # decode_views never touches config
        images = provider.decode_views({"FRONT": cutout(VAN, mirror=True)})
        self.assertEqual(list(images), ["left"])
        np.testing.assert_array_equal(np.asarray(images["left"].getchannel("A")) > 127, silhouette(VAN))
        self.assertEqual(provider._heading.front, "right")

    def test_multi_view_jobs_are_not_reoriented(self):
        provider = HunyuanProvider(config=None)
        front = cutout(VAN, mirror=True)
        images = provider.decode_views({"FRONT": front, "BACK": cutout(VAN)})
        np.testing.assert_array_equal(np.asarray(images["front"]), np.asarray(front))
        self.assertIsNone(provider._heading)


if __name__ == "__main__":
    unittest.main()
