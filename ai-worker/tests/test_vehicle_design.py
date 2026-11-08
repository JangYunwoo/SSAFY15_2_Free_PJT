"""Drawing read-out, template car, quality gate, coloured thumbnail and COLOR_0 export."""

from __future__ import annotations

import io
import json
import struct
import unittest

import conftest  # noqa: F401  (puts the worker package on sys.path)
import numpy as np
import trimesh
from PIL import Image, ImageDraw

import drawing_fixtures as fx
from seoulisland_worker.drawing import EmptyDrawing, read_drawing
from seoulisland_worker.frame import left_view_silhouette
from seoulisland_worker.glb_check import RejectedOutput, inspect_glb
from seoulisland_worker.normalize import assert_conventions, normalize_vehicle
from seoulisland_worker.palette import linear_to_srgb, snap_colors, srgb_to_linear
from seoulisland_worker.photo_colors import export_color_glb
from seoulisland_worker.thumbnail import ALBEDO, SIZE, render_thumbnail
from seoulisland_worker.vehicle_quality import FLOATER_SHARE, evaluate, remove_floaters
from seoulisland_worker.vehicle_template import GLASS, build_template_car

TARGET = 4.3


def hexes(linear: np.ndarray) -> set[str]:
    srgb = np.rint(linear_to_srgb(np.asarray(linear, dtype=np.float64)) * 255).astype(int)
    return {"#" + "".join(f"{c:02x}" for c in row) for row in np.unique(srgb, axis=0)}


def split(glb: bytes) -> tuple[dict, bytes]:
    json_length = struct.unpack_from("<I", glb, 12)[0]
    tree = json.loads(glb[20:20 + json_length])
    start = 20 + json_length + 8
    return tree, glb[start:]


def colours_in(glb: bytes) -> np.ndarray:
    tree, binary = split(glb)
    accessor = tree["accessors"][tree["meshes"][0]["primitives"][0]["attributes"]["COLOR_0"]]
    view = tree["bufferViews"][accessor["bufferView"]]
    return np.frombuffer(binary, dtype="<f4", count=accessor["count"] * 3,
                         offset=view.get("byteOffset", 0)).reshape(-1, 3)


def pixels(png: bytes) -> np.ndarray:
    return np.asarray(Image.open(io.BytesIO(png)).convert("RGBA"))


def side_colours(car, sign: float) -> np.ndarray:
    """Colours of the body-side panel on +X (sign=1) or -X, ordered by (y, z)."""
    vertices = np.asarray(car.mesh.vertices)
    faces = np.asarray(car.mesh.faces)[car.face_parts == "body-side"]
    ids = np.unique(faces)
    ids = ids[np.sign(vertices[ids, 0]) == sign]
    order = np.lexsort((np.round(vertices[ids, 2], 6), np.round(vertices[ids, 1], 6)))
    return car.linear_colors[ids[order]]


class DrawingTests(unittest.TestCase):
    def test_white_board_is_background_but_enclosed_white_is_paint(self):
        drawing = read_drawing(fx.outline_white_car())
        self.assertEqual(drawing.method, "white-board-flood")
        self.assertGreater(drawing.white_paint_share, 0.5)
        self.assertEqual(drawing.as_metadata()["drawingMainColor"], "#ffffff")
        # The car, not the board: the crop is the drawn car's bounding box.
        self.assertLess(drawing.mask.shape[1], fx.W)
        self.assertGreater(drawing.mask.mean(), 0.5)

    def test_small_gap_in_the_outline_does_not_flood_the_car(self):
        image = fx.outline_white_car()
        ImageDraw.Draw(image).rectangle((380, 170, 388, 185), fill=(255, 255, 255))  # 8 px break in the roof
        self.assertGreater(read_drawing(image).white_paint_share, 0.5)

    def test_main_colour_is_the_body_crayon(self):
        self.assertEqual(read_drawing(fx.solid_red_car()).as_metadata()["drawingMainColor"], "#ff6b6b")
        self.assertEqual(read_drawing(fx.colourful_car()).as_metadata()["drawingMainColor"], "#5aa9e6")

    def test_a_right_facing_drawing_is_turned_front_left(self):
        left = read_drawing(fx.colourful_car())
        right = read_drawing(fx.right_facing(fx.colourful_car()))
        self.assertEqual(right.heading.front, "right")
        self.assertGreater((left.mask == right.mask).mean(), 0.99)

    def test_empty_or_specked_board_is_not_a_car(self):
        with self.assertRaises(EmptyDrawing):
            read_drawing(Image.new("RGB", (fx.W, fx.H), (255, 255, 255)))
        speck = Image.new("RGB", (fx.W, fx.H), (255, 255, 255))
        ImageDraw.Draw(speck).ellipse((10, 10, 14, 14), fill=fx.BLACK)
        with self.assertRaises(EmptyDrawing):
            read_drawing(speck)
        with self.assertRaises(EmptyDrawing):
            read_drawing(Image.new("RGBA", (fx.W, fx.H), (0, 0, 0, 0)))

    def test_an_alpha_cutout_is_trusted(self):
        image = Image.new("RGBA", (300, 200), (0, 0, 0, 0))
        ImageDraw.Draw(image).rectangle((50, 50, 250, 150), fill=(255, 255, 255, 255))
        drawing = read_drawing(image)
        self.assertEqual(drawing.method, "alpha")
        self.assertEqual(drawing.mask.shape, (101, 201))
        self.assertEqual(drawing.as_metadata()["drawingMainColor"], "#ffffff")


class TemplateCarTests(unittest.TestCase):
    def test_exactly_one_set_of_wheels_standing_on_the_floor(self):
        car = build_template_car(read_drawing(fx.solid_red_car()))
        self.assertEqual(car.wheel_count, 4)
        tyres = trimesh.Trimesh(car.mesh.vertices, car.mesh.faces[car.face_parts == "wheel"]).split(only_watertight=False)
        self.assertEqual(len(tyres), 4)
        centres = np.array([t.bounds.mean(axis=0) for t in tyres])
        self.assertEqual(sorted(np.sign(centres[:, 0])), [-1, -1, 1, 1])     # two per side
        self.assertEqual(len(np.unique(np.round(centres[:, 2], 4))), 2)         # two axles
        self.assertAlmostEqual(float(np.asarray(car.mesh.vertices)[:, 1].min()), 0.0, places=9)
        for part in ("body-side", "cabin-side", "roof", "windshield", "rear-window", "bumper", "headlight", "taillight"):
            self.assertIn(part, set(car.face_parts), part)

    def test_normalised_template_keeps_the_glb_conventions(self):
        car = build_template_car(read_drawing(fx.colourful_car()))
        mesh, dimensions = normalize_vehicle(car.mesh, TARGET, max_width_ratio=0.6)
        self.assertEqual(assert_conventions(mesh, target_length_m=TARGET), [])
        self.assertTrue(1.0 <= dimensions.width_m <= 2.8 and 0.6 <= dimensions.height_m <= 2.8)
        self.assertLess(len(mesh.faces), 40000)
        self.assertEqual(len(mesh.vertices), len(car.linear_colors))

    def test_drawing_design_reaches_the_sides_and_the_far_side_matches(self):
        car = build_template_car(read_drawing(fx.colourful_car()))
        colours, _ = snap_colors(car.linear_colors)
        car.linear_colors = colours
        near = hexes(side_colours(car, 1.0))
        for crayon in ("#5aa9e6", "#ffb703", "#6ad28a", "#2b2b33"):   # body, stripe, door, outline
            self.assertIn(crayon, near)
        np.testing.assert_array_equal(side_colours(car, 1.0), side_colours(car, -1.0))

    def test_unseen_faces_take_the_main_colour_not_a_smear(self):
        car = build_template_car(read_drawing(fx.colourful_car()))
        for part in ("roof", "body-top", "body-front", "body-back"):
            ids = np.unique(car.mesh.faces[car.face_parts == part])
            self.assertEqual(hexes(car.linear_colors[ids]), {"#5aa9e6"}, part)

    def test_windows_show_glass_or_the_drawn_window(self):
        car = build_template_car(read_drawing(fx.outline_white_car()))
        ids = np.unique(car.mesh.faces[car.face_parts == "cabin-side"])
        self.assertIn(GLASS, hexes(snap_colors(car.linear_colors[ids])[0]))

    def test_without_design_only_the_main_colour_and_fixed_parts(self):
        car = build_template_car(read_drawing(fx.colourful_car()), design=False)
        ids = np.unique(car.mesh.faces[car.face_parts == "body-side"])
        self.assertEqual(hexes(car.linear_colors[ids]), {"#5aa9e6"})
        self.assertIs(car.design, False)

    def test_deterministic(self):
        a = build_template_car(read_drawing(fx.colourful_car()))
        b = build_template_car(read_drawing(fx.colourful_car()))
        np.testing.assert_array_equal(a.mesh.vertices, b.mesh.vertices)
        np.testing.assert_array_equal(a.linear_colors, b.linear_colors)


def box(extents, subdivisions: int = 3) -> trimesh.Trimesh:
    mesh = trimesh.creation.box(extents=extents)
    for _ in range(subdivisions):
        mesh = mesh.subdivide()
    return mesh


class QualityGateTests(unittest.TestCase):
    def setUp(self) -> None:
        self.drawing = read_drawing(fx.colourful_car())
        self.car = build_template_car(self.drawing).mesh

    def assert_fails(self, mesh, *codes, drawing="default"):
        report = evaluate(mesh, self.drawing if drawing == "default" else drawing, side_view=True)
        self.assertFalse(report.passed)
        for code in codes:
            self.assertIn(code, report.failures, report.as_metadata())
        return report

    def test_a_car_that_matches_its_drawing_passes(self):
        report = evaluate(self.car, self.drawing, side_view=True)
        self.assertTrue(report.passed, report.as_metadata())
        metadata = report.as_metadata()
        self.assertEqual(metadata["version"], "vehicle-quality-v2")
        for key in ("silhouetteIoU", "heightRatio", "widthRatio", "meshWheelRuns", "largestComponentShare"):
            self.assertIn(key, metadata["metrics"])

    def test_a_pancake_is_too_flat(self):
        self.assert_fails(box((1.8, 0.3, 4.3)), "TOO_FLAT", "NO_WHEELS")

    def test_a_melted_blob_has_no_wheels(self):
        blob = trimesh.creation.icosphere(subdivisions=4)
        blob.apply_scale((0.9, 0.75, 2.15))
        blob.apply_translation((0, 0.75, 0))
        self.assert_fails(blob, "NO_WHEELS")

    def test_a_sliver_is_too_thin(self):
        sliver = self.car.copy()
        sliver.apply_scale((0.1, 1.0, 1.0))
        self.assert_fails(sliver, "TOO_THIN")

    def test_a_square_lump_is_too_wide(self):
        lump = self.car.copy()
        lump.apply_scale((2.5, 1.0, 1.0))
        self.assert_fails(lump, "TOO_WIDE")

    def test_pieces_floating_apart_are_fragmented(self):
        piece = self.car.copy()
        piece.apply_translation((0, 0, 9.0))
        self.assert_fails(trimesh.util.concatenate((self.car, piece)), "FRAGMENTED")

    def test_a_shape_that_is_not_the_drawing_mismatches(self):
        wedge = Image.new("RGB", (fx.W, fx.H), (255, 255, 255))
        ImageDraw.Draw(wedge).polygon([(100, 380), (700, 380), (700, 60)], fill=fx.RED)
        self.assert_fails(self.car, "SILHOUETTE_MISMATCH", drawing=read_drawing(wedge))

    def test_empty_and_non_finite_meshes(self):
        empty = trimesh.Trimesh(vertices=np.zeros((0, 3)), faces=np.zeros((0, 3), dtype=np.int64), process=False)
        self.assertEqual(evaluate(empty, None, side_view=True).failures, ["EMPTY"])
        broken = self.car.copy()
        broken.vertices[0] = np.nan
        self.assertEqual(evaluate(broken, None, side_view=True).failures, ["NON_FINITE"])

    @staticmethod
    def outdoor_photo() -> Image.Image:
        """A phone photo: no white board, so the drawing cut-out keeps the whole frame (1108 #3 현실 세트)."""
        img = Image.new("RGB", (fx.W, fx.H), (90, 160, 60))
        d = ImageDraw.Draw(img)
        d.rectangle((0, 0, fx.W, 180), fill=(140, 190, 240))
        d.rectangle((120, 220, 650, 360), fill=fx.RED)
        return img

    def test_a_photo_whose_background_was_not_cut_out_is_not_compared(self):
        photo = read_drawing(self.outdoor_photo())
        self.assertGreater(photo.ink_share, 0.97, "precondition: the whole frame counts as the car")
        report = evaluate(self.car, photo, side_view=True)
        # 화면 전체가 '그림' 이면 비교 기준이 직사각형이라 멀쩡한 차도 SILHOUETTE_MISMATCH 였다
        self.assertTrue(report.passed, report.as_metadata())
        self.assertEqual(report.metrics["drawingIgnored"], "background-not-separated")
        self.assertNotIn("silhouetteIoU", report.metrics)

    def test_a_melted_blob_from_a_photo_still_fails(self):
        blob = trimesh.creation.icosphere(subdivisions=4)
        blob.apply_scale((0.9, 0.75, 2.15))
        blob.apply_translation((0, 0.75, 0))
        self.assert_fails(blob, "NO_WHEELS", drawing=read_drawing(self.outdoor_photo()))

    def test_multi_view_jobs_run_only_frame_free_checks(self):
        report = evaluate(box((1.8, 0.3, 4.3)), None, side_view=False)
        self.assertTrue(report.passed, report.as_metadata())
        self.assertEqual(report.checks, ["components"])


class FloaterTests(unittest.TestCase):
    def test_wheels_survive_and_floaters_go(self):
        # A marching-cubes-like body (one dense component) with four coarse,
        # separately modelled wheels and one speck floating over the roof.
        body = box((1.8, 0.9, 4.3), subdivisions=5)
        body.apply_translation((0, 0.75, 0))
        parts = [body]
        for x in (-0.8, 0.8):
            for z in (-1.4, 1.4):
                wheel = trimesh.creation.cylinder(radius=0.32, height=0.25, sections=12)
                wheel.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, (0, 1, 0)))
                wheel.apply_translation((x, 0.32, z))
                parts.append(wheel)
        floater = trimesh.creation.icosphere(subdivisions=0, radius=0.05)
        floater.apply_translation((0, 2.0, 0))
        mesh = trimesh.util.concatenate(parts + [floater])
        # Each wheel is below upstream's 0.5 % rule: it would have been deleted.
        for wheel in parts[1:]:
            self.assertLess(len(wheel.faces) / len(mesh.faces), FLOATER_SHARE)

        cleaned, info = remove_floaters(mesh)
        self.assertEqual(info["floaterComponents"], 1)
        self.assertEqual(info["floaterFacesRemoved"], len(floater.faces))
        self.assertEqual(info["wheelZoneComponentsKept"], 4)
        self.assertEqual(len(cleaned.faces), len(mesh.faces) - len(floater.faces))
        self.assertLess(float(cleaned.vertices[:, 1].max()), 1.5)

    def test_nothing_to_remove_returns_the_mesh_unchanged(self):
        sphere = trimesh.creation.icosphere(subdivisions=2)
        cleaned, info = remove_floaters(sphere)
        self.assertIs(cleaned, sphere)
        self.assertEqual(info["floaterComponents"], 0)


class ThumbnailColourTests(unittest.TestCase):
    def setUp(self) -> None:
        car = build_template_car(read_drawing(fx.solid_red_car()))
        self.mesh, _ = normalize_vehicle(car.mesh, TARGET, max_width_ratio=0.6)
        self.colours, _ = snap_colors(car.linear_colors)

    def test_coloured_thumbnail_shows_the_design(self):
        image = pixels(render_thumbnail(self.mesh, vertex_colors=self.colours))
        self.assertEqual(image.shape, (SIZE, SIZE, 4))
        self.assertEqual(int(image[0, 0, 3]), 0)              # transparent background
        car = image[image[:, :, 3] == 255].astype(int)
        red = (car[:, 0] - car[:, 1] > 60) & (car[:, 0] - car[:, 2] > 60)
        self.assertGreater(red.mean(), 0.25)
        glass = (car[:, 2] > car[:, 0] + 20)
        self.assertGreater(glass.mean(), 0.02)

    def test_without_colours_it_falls_back_to_grey(self):
        image = pixels(render_thumbnail(self.mesh))
        car = image[image[:, :, 3] == 255].astype(int)
        spread = car[:, :3].max(axis=1) - car[:, :3].min(axis=1)
        self.assertLessEqual(int(spread.max()), 20)
        grey = pixels(render_thumbnail(self.mesh, vertex_colors=self.colours[:-1]))  # wrong length → grey
        np.testing.assert_array_equal(grey, image)

    def test_deterministic(self):
        self.assertEqual(render_thumbnail(self.mesh, vertex_colors=self.colours),
                         render_thumbnail(self.mesh, vertex_colors=self.colours))


class ColourGlbTests(unittest.TestCase):
    def setUp(self) -> None:
        car = build_template_car(read_drawing(fx.colourful_car()))
        self.mesh, _ = normalize_vehicle(car.mesh, TARGET, max_width_ratio=0.6)
        self.colours, _ = snap_colors(car.linear_colors)

    def test_color_0_and_the_contract_reach_the_glb(self):
        glb = export_color_glb(self.mesh, self.colours, extras={"seoulislandVehicle": {"wheels": "embedded"}})
        tree, _ = split(glb)
        primitive = tree["meshes"][0]["primitives"][0]
        self.assertIn("COLOR_0", primitive["attributes"])
        np.testing.assert_allclose(colours_in(glb), self.colours, atol=1e-6)
        self.assertEqual(tree["scenes"][tree.get("scene", 0)]["extras"]["seoulislandVehicle"]["wheels"], "embedded")
        material = tree["materials"][primitive["material"]]
        self.assertEqual(material["pbrMetallicRoughness"]["baseColorFactor"], [1, 1, 1, 1])
        report = inspect_glb(glb)
        self.assertTrue(report.vertex_colors)
        self.assertIs(report.as_metadata()["glbVertexColors"], True)

    def test_uncoloured_export_still_carries_the_contract(self):
        glb = export_color_glb(self.mesh, None, extras={"seoulislandVehicle": {"wheels": "embedded"}})
        tree, _ = split(glb)
        self.assertNotIn("COLOR_0", tree["meshes"][0]["primitives"][0]["attributes"])
        self.assertIn("extras", tree["scenes"][tree.get("scene", 0)])
        self.assertFalse(inspect_glb(glb).vertex_colors)

    def test_a_colour_array_for_other_vertices_is_refused(self):
        with self.assertRaises(ValueError):
            export_color_glb(self.mesh, self.colours[:-3])

    def test_out_of_range_colour_is_refused_by_the_glb_check(self):
        glb = bytearray(export_color_glb(self.mesh, self.colours))
        tree, _ = split(bytes(glb))
        accessor = tree["accessors"][tree["meshes"][0]["primitives"][0]["attributes"]["COLOR_0"]]
        offset = 20 + struct.unpack_from("<I", glb, 12)[0] + 8 + tree["bufferViews"][accessor["bufferView"]]["byteOffset"]
        struct.pack_into("<f", glb, offset, 7.5)
        with self.assertRaises(RejectedOutput) as caught:
            inspect_glb(bytes(glb))
        self.assertEqual(caught.exception.code, "OUTPUT_GLB_CORRUPT")

    def test_colour_space_round_trip(self):
        # COLOR_0 is linear; the crayon must come back as the same sRGB hex.
        linear = srgb_to_linear(np.array([[0x5a, 0xa9, 0xe6]]) / 255)
        self.assertEqual(hexes(linear), {"#5aa9e6"})


class SilhouetteSanityTests(unittest.TestCase):
    def test_template_side_view_stands_on_two_wheels(self):
        from seoulisland_worker.vehicle_template import wheel_columns

        mesh = build_template_car(read_drawing(fx.outline_white_car())).mesh
        self.assertEqual(len(wheel_columns(left_view_silhouette(mesh))), 2)


if __name__ == "__main__":
    unittest.main()
