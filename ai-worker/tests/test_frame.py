"""Turning Hunyuan's mesh so the drawing faces the "left" camera, front at +Z."""

from __future__ import annotations

import unittest

import conftest  # noqa: F401  (puts the package on sys.path)
import numpy as np
import trimesh
from PIL import Image, ImageDraw

from seoulisland_worker.frame import align_to_drawing

# A hatchback-ish profile as two boxes: a long low hood/body and a tall cabin
# over the rear. Profile coordinates are (along, up); "along" runs front → back.
BODY = ((0.0, 4.0), (0.0, 0.8))
CABIN = ((1.5, 4.0), (0.8, 1.6))


def drawing_mask() -> np.ndarray:
    """The drawing: front on image-left, as the garage asks."""
    image = Image.new("L", (400, 200), 0)
    draw = ImageDraw.Draw(image)
    to_px = lambda a, u: (20 + a * 90, 180 - u * 100)  # noqa: E731
    for (a0, a1), (u0, u1) in (BODY, CABIN):
        draw.rectangle((*to_px(a0, u1), *to_px(a1, u0)), fill=255)
    return np.asarray(image) > 127


def hunyuan_like(front_axis: str, depth: float = 6.0) -> trimesh.Trimesh:
    """The profile as Hunyuan returns it, with the invented depth on the other axis.

    ``front_axis`` names where the drawing's front (image-left) ends up:
    ``"-x"`` is what a real Hunyuan3D-2mv run produced; ``"+z"`` is the
    convention the worker wants.
    """
    parts = []
    for (a0, a1), (u0, u1) in (BODY, CABIN):
        size = (a1 - a0, u1 - u0, depth)
        centre = ((a0 + a1) / 2 - 2.0, (u0 + u1) / 2, 0.0)
        box = trimesh.creation.box(extents=size)
        box.apply_translation(centre)
        parts.append(box)
    mesh = trimesh.util.concatenate(parts)  # profile along +X, front at -X
    turn = {"-x": 0, "+z": 90, "+x": 180, "-z": 270}[front_axis]
    if turn:
        mesh.apply_transform(trimesh.transformations.rotation_matrix(np.radians(turn), [0, 1, 0]))
    return mesh


def front_is_low_end(mesh: trimesh.Trimesh) -> bool:
    """The hood (low) is at +Z and the cabin (tall) at -Z, along a Z-long profile."""
    v = np.asarray(mesh.vertices)
    z = v[:, 2]
    front = v[z > z.max() - 0.5, 1].max()
    back = v[z < z.min() + 0.5, 1].max()
    return front < back - 0.5


class AlignToDrawingTest(unittest.TestCase):
    def test_real_hunyuan_frame_is_turned_so_front_is_plus_z(self):
        mesh, info = align_to_drawing(hunyuan_like("-x"), drawing_mask())
        self.assertEqual(info["frameTurnDeg"], 90)
        self.assertTrue(front_is_low_end(mesh))

    def test_every_starting_frame_ends_front_plus_z(self):
        for axis in ("-x", "+x", "+z", "-z"):
            with self.subTest(front_axis=axis):
                mesh, _ = align_to_drawing(hunyuan_like(axis), drawing_mask())
                self.assertTrue(front_is_low_end(mesh))

    def test_already_aligned_mesh_is_left_alone(self):
        mesh, info = align_to_drawing(hunyuan_like("+z"), drawing_mask())
        self.assertEqual(info["frameTurnDeg"], 0)

    def test_vertex_order_and_count_survive(self):
        source = hunyuan_like("-x")
        mesh, _ = align_to_drawing(source, drawing_mask())
        self.assertEqual(len(mesh.vertices), len(source.vertices))
        np.testing.assert_allclose(mesh.vertices[:, 1], source.vertices[:, 1])

    def test_empty_drawing_changes_nothing(self):
        source = hunyuan_like("-x")
        mesh, info = align_to_drawing(source, np.zeros((10, 10), dtype=bool))
        self.assertFalse(info["frameMatched"])
        np.testing.assert_allclose(mesh.vertices, source.vertices)


if __name__ == "__main__":
    unittest.main()
