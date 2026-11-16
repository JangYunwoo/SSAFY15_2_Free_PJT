"""FRONT + one side: mirror the missing side, paint the rear from the sides' rear edge (1116 기능 4).

Vehicle frame: front +Z, up +Y, left/right on X. Hunyuan keys are subject-side
names: role LEFT → key "right" (camera on -X), role RIGHT → key "left" (+X).
"""
import unittest

import conftest  # noqa: F401  (puts the worker package on sys.path)
import numpy as np
import trimesh
from PIL import Image, ImageOps

from seoulisland_worker.photo_colors import project_colors, srgb_to_linear
from seoulisland_worker.providers.hunyuan import HunyuanProvider
from seoulisland_worker.side_mirror import back_from_sides, complete_sides

RED, GREEN, BLUE, YELLOW = (255, 0, 0, 255), (0, 255, 0, 255), (0, 0, 255, 255), (255, 255, 0, 255)


def panel(color, size=(96, 64)):
    return Image.new("RGBA", size, color)


def side_with_marker(size=(160, 64)):
    """A side photo: green body, a red marker on image-left (asymmetric so mirroring is visible)."""
    image = Image.new("RGBA", size, GREEN)
    image.paste(RED, (0, 0, 24, size[1]))
    return image


def cutout(color, size=(96, 64)):
    """Opaque subject on a transparent border (an already cut-out input; no rembg needed)."""
    image = Image.new("RGBA", size, (0, 0, 0, 0))
    image.paste(color, (8, 8, size[0] - 8, size[1] - 8))
    return image


def same(a, b):
    return np.array_equal(np.asarray(a), np.asarray(b))


class CompleteSidesTest(unittest.TestCase):
    def test_left_side_role_gets_a_mirrored_right(self):
        side = side_with_marker()
        images, made = complete_sides({"front": panel(RED), "right": side})
        self.assertEqual(made, ["left"])
        self.assertEqual(list(images), ["front", "left", "right"])
        self.assertTrue(same(images["left"], ImageOps.mirror(side)))
        self.assertIs(images["right"], side)

    def test_right_side_role_gets_a_mirrored_left(self):
        side = side_with_marker()
        images, made = complete_sides({"front": panel(RED), "left": side})
        self.assertEqual(made, ["right"])
        self.assertTrue(same(images["right"], ImageOps.mirror(side)))

    def test_two_real_sides_are_kept(self):
        a, b = side_with_marker(), panel(BLUE, (160, 64))
        images, made = complete_sides({"front": panel(RED), "left": a, "right": b})
        self.assertEqual(made, [])
        self.assertIs(images["left"], a)
        self.assertIs(images["right"], b)

    def test_back_photo_is_kept_and_side_still_mirrored(self):
        back = panel(YELLOW)
        images, made = complete_sides({"front": panel(RED), "right": side_with_marker(), "back": back})
        self.assertEqual(made, ["left"])
        self.assertEqual(list(images), ["front", "left", "back", "right"])
        self.assertIs(images["back"], back)

    def test_no_side_or_no_front_is_unchanged(self):
        for views in ({"front": panel(RED)}, {"front": panel(RED), "back": panel(BLUE)}, {"left": panel(GREEN)}):
            images, made = complete_sides(views)
            self.assertEqual(made, [])
            self.assertEqual(list(images), list(views))

    def test_back_from_sides_only_without_back_photo(self):
        self.assertTrue(back_from_sides({"front": 1, "right": 1, "left": 1}))
        self.assertFalse(back_from_sides({"front": 1, "right": 1, "back": 1}))
        self.assertFalse(back_from_sides({"front": 1}))
        self.assertFalse(back_from_sides({"left": 1, "right": 1}))  # lone garage drawing (mirrored) path


class DecodeViewsTest(unittest.TestCase):
    """The provider routes roles to Hunyuan keys, then fills the missing side, in every mode."""

    def provider(self):
        provider = HunyuanProvider(config=None)  # decode_views never touches config
        provider._remove_background = lambda image: image.convert("RGBA")
        return provider

    def test_all_modes_mirror_the_missing_side(self):
        for mode in ("LEGACY", "GAME_DESIGN", "REALISTIC_PHOTO"):
            with self.subTest(mode=mode):
                provider = self.provider()
                left_role = cutout(GREEN, (160, 64))
                left_role.paste(RED, (8, 8, 30, 56))
                images = provider.decode_views({"FRONT": cutout(RED), "LEFT": left_role}, generation_mode=mode)
                self.assertEqual(list(images), ["front", "left", "right"])
                self.assertEqual(provider._mirrored, ["left"])
                self.assertTrue(same(images["left"], ImageOps.mirror(images["right"])))

    def test_right_role_only_mirrors_into_left_role(self):
        provider = self.provider()
        images = provider.decode_views({"FRONT": cutout(RED), "RIGHT": cutout(GREEN, (160, 64))})
        self.assertEqual(provider._mirrored, ["right"])
        self.assertTrue(same(images["right"], ImageOps.mirror(images["left"])))

    def test_player_right_and_back_photos_win(self):
        provider = self.provider()
        right_role = cutout(BLUE, (160, 64))
        back = cutout(YELLOW)
        images = provider.decode_views({"FRONT": cutout(RED), "LEFT": cutout(GREEN, (160, 64)),
                                        "RIGHT": right_role, "BACK": back})
        self.assertEqual(provider._mirrored, [])
        self.assertTrue(same(images["left"], right_role))
        self.assertTrue(same(images["back"], back))

    def test_lone_garage_drawing_is_not_mirrored_here(self):
        provider = self.provider()
        images = provider.decode_views({"FRONT": cutout(RED, (160, 64))}, generation_mode="GAME_DESIGN")
        self.assertEqual(list(images), ["left"])
        self.assertEqual(provider._mirrored, [])


def short_box():
    """A short, wide body: the rear face is closer to the front face than to the sides."""
    mesh = trimesh.creation.box(extents=(2.0, 1.0, 0.6))
    for _ in range(4):
        mesh = mesh.subdivide()
    return mesh


def side_photo():
    """Side seen from -X (key "right"): image-right is the front (+Z). Rear quarter blue, rest green."""
    image = Image.new("RGBA", (300, 150), GREEN)
    image.paste(BLUE, (0, 0, 60, 150))
    return image


class RearColourTest(unittest.TestCase):
    def colours(self, images, **kwargs):
        mesh = short_box()
        colors, info = project_colors(mesh, images, **kwargs)
        return np.asarray(mesh.vertices), colors, info

    def test_without_rule_the_front_design_reaches_the_rear(self):
        vertices, colors, _ = self.colours({"front": panel(RED, (200, 100)), "right": side_photo()})
        rear_centre = np.argmin(np.linalg.norm(vertices - (0, 0, -0.3), axis=1))
        np.testing.assert_allclose(colors[rear_centre], (1, 0, 0), atol=0.02)  # the bug being fixed

    def test_rear_continues_the_sides_rear_edge_not_the_front(self):
        images, _ = complete_sides({"front": panel(RED, (200, 100)), "right": side_photo()})
        vertices, colors, info = self.colours(images, back_from_sides=back_from_sides(images))
        rear = vertices[:, 2] < -0.29
        self.assertTrue(rear.any())
        blue = srgb_to_linear(np.array([0, 0, 1.0]))
        np.testing.assert_allclose(colors[rear], np.tile(blue, (rear.sum(), 1)), atol=0.02)
        self.assertEqual(info["backFill"], "side-rear-edge")
        self.assertGreater(info["backFilledShare"], 0)

    def test_mirrored_side_paints_the_far_side_like_the_given_side(self):
        images, _ = complete_sides({"front": panel(RED, (200, 100)), "right": side_photo()})
        vertices, colors, _ = self.colours(images, back_from_sides=True)
        for z, expected in ((-0.25, (0, 0, 1)), (0.1, (0, 1, 0))):
            given = np.argmin(np.linalg.norm(vertices - (-1.0, 0, z), axis=1))   # camera -X sees it
            mirrored = np.argmin(np.linalg.norm(vertices - (1.0, 0, z), axis=1))  # only the mirror sees it
            np.testing.assert_allclose(colors[given], expected, atol=0.02)
            np.testing.assert_allclose(colors[mirrored], expected, atol=0.02)

    def test_back_photo_wins_over_the_rule(self):
        images, _ = complete_sides({"front": panel(RED, (200, 100)), "right": side_photo(), "back": panel(YELLOW, (200, 100))})
        vertices, colors, info = self.colours(images, back_from_sides=back_from_sides(images))
        rear_centre = np.argmin(np.linalg.norm(vertices - (0, 0, -0.3), axis=1))
        np.testing.assert_allclose(colors[rear_centre], (1, 1, 0), atol=0.02)
        self.assertNotIn("backFill", info)


if __name__ == "__main__":
    unittest.main()
