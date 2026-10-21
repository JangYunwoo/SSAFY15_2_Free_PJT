"""Primary-paint contract: exact `_SI_PAINT_0` weights from template part labels, and their validation."""

from __future__ import annotations

import struct
import unittest

import conftest  # noqa: F401  (puts the worker package on sys.path)
import numpy as np

import drawing_fixtures as fx
from seoulisland_worker.appearance import PAINT_ATTRIBUTE, PAINTABLE_PARTS, appearance_extras
from seoulisland_worker.drawing import read_drawing
from seoulisland_worker.glb_check import RejectedOutput, inspect_glb
from seoulisland_worker.normalize import normalize_vehicle
from seoulisland_worker.palette import srgb_to_linear
from seoulisland_worker.photo_colors import export_color_glb
from seoulisland_worker.vehicle_template import GLASS, _hex_srgb, build_template_car
from test_glb_check import car_mesh, join, split

TARGET = 4.3
FIXED_PARTS = {"windshield", "rear-window", "wheel", "wheel-hub", "bumper", "headlight", "taillight", "body-floor"}


def vertex_parts(car) -> np.ndarray:
    """Part label per vertex. Every template panel owns its vertices, so this is exact."""
    parts = np.empty(len(car.mesh.vertices), dtype=object)
    for face, part in zip(np.asarray(car.mesh.faces), car.face_parts):
        parts[face] = part
    return parts


def extras(primary_paint=None) -> dict:
    vehicle = {"contract": "seoulisland-vehicle-v3", "wheels": "embedded", "appearance": appearance_extras()}
    if primary_paint is not None:
        vehicle["appearance"]["primaryPaint"] = primary_paint
    return {"seoulislandVehicle": vehicle}


def paint_accessor(tree: dict) -> dict:
    return tree["accessors"][tree["meshes"][0]["primitives"][0]["attributes"][PAINT_ATTRIBUTE]]


def paint_values(glb: bytes) -> np.ndarray:
    tree, binary = split(glb)
    accessor = paint_accessor(tree)
    view = tree["bufferViews"][accessor["bufferView"]]
    return np.frombuffer(binary, dtype="<f4", count=accessor["count"], offset=view["byteOffset"])


class TemplateWeightTests(unittest.TestCase):
    def setUp(self) -> None:
        self.drawing = read_drawing(fx.colourful_car())
        self.car = build_template_car(self.drawing)
        self.parts = vertex_parts(self.car)

    def test_one_finite_weight_per_vertex_in_unit_range(self):
        weights = self.car.paint_weights
        self.assertEqual(weights.shape, (len(self.car.mesh.vertices),))
        self.assertEqual(weights.dtype, np.float32)
        self.assertTrue(np.isfinite(weights).all())
        self.assertGreaterEqual(float(weights.min()), 0.0)
        self.assertLessEqual(float(weights.max()), 1.0)

    def test_known_paint_panels_weigh_one(self):
        for part in ("body-top", "body-front", "body-back", "roof"):
            self.assertTrue((self.car.paint_weights[self.parts == part] == 1.0).all(), part)

    def test_glass_tyres_hubs_bumpers_lights_and_floor_weigh_zero(self):
        for part in FIXED_PARTS:
            selected = self.parts == part
            self.assertTrue(selected.any(), part)
            self.assertTrue((self.car.paint_weights[selected] == 0.0).all(), part)
        self.assertTrue(set(np.unique(self.parts)) <= PAINTABLE_PARTS | FIXED_PARTS)

    def test_drawn_markings_and_outline_keep_their_colour(self):
        # Side panels: main-colour blocks are paint, the stripe / door / outline are not.
        main = srgb_to_linear(np.asarray(self.drawing.main_srgb, dtype=np.float64)).astype(np.float32)
        sides = np.isin(self.parts, ["body-side", "cabin-side"])
        is_main = np.all(np.isclose(self.car.linear_colors, main, atol=1e-6), axis=1)
        weights = self.car.paint_weights
        self.assertTrue((weights[sides & ~is_main] == 0.0).all(), "a non-main side colour must never be recoloured")
        self.assertTrue((weights[sides & is_main] == 1.0).any())
        self.assertTrue((weights[sides] == 0.0).any(), "the stripe and outline exist and are protected")

    def test_cabin_windows_are_never_paint(self):
        glass = srgb_to_linear(_hex_srgb(GLASS)).astype(np.float32)
        is_glass = np.all(np.isclose(self.car.linear_colors, glass, atol=1e-6), axis=1)
        self.assertTrue((is_glass & (self.parts == "cabin-side")).any())
        self.assertTrue((self.car.paint_weights[is_glass] == 0.0).all())

    def test_main_colour_only_body_is_fully_paint_except_glass(self):
        car = build_template_car(self.drawing, design=False)
        parts = vertex_parts(car)
        self.assertTrue((car.paint_weights[parts == "body-side"] == 1.0).all())
        self.assertTrue((car.paint_weights[np.isin(parts, list(FIXED_PARTS))] == 0.0).all())

    def test_deterministic(self):
        again = build_template_car(read_drawing(fx.colourful_car()))
        np.testing.assert_array_equal(again.paint_weights, self.car.paint_weights)


class PaintExportTests(unittest.TestCase):
    def setUp(self) -> None:
        car = build_template_car(read_drawing(fx.colourful_car()))
        self.mesh, _ = normalize_vehicle(car.mesh, TARGET, max_width_ratio=0.6)
        self.colours = car.linear_colors
        self.weights = car.paint_weights

    def glb(self, weights=None, primary_paint=None) -> bytes:
        return export_color_glb(self.mesh, self.colours, extras=extras(primary_paint),
                                paint_weights=self.weights if weights is None else weights)

    def test_attribute_and_metadata_reach_the_glb(self):
        glb = self.glb()
        tree, _ = split(glb)
        accessor = paint_accessor(tree)
        positions = tree["accessors"][tree["meshes"][0]["primitives"][0]["attributes"]["POSITION"]]["count"]
        self.assertEqual((accessor["type"], accessor["componentType"], accessor["count"]), ("SCALAR", 5126, positions))
        self.assertGreaterEqual(accessor["min"][0], 0.0)
        self.assertLessEqual(accessor["max"][0], 1.0)
        np.testing.assert_array_equal(paint_values(glb), self.weights)
        declared = tree["scenes"][tree.get("scene", 0)]["extras"]["seoulislandVehicle"]
        self.assertEqual(declared["contract"], "seoulisland-vehicle-v3")
        self.assertEqual(declared["appearance"], {"version": 1, "primaryPaint": {"kind": "vertex-weight-v1", "attribute": "_SI_PAINT_0"}})
        report = inspect_glb(glb)
        self.assertEqual(report.primary_paint, "vertex-weight-v1")
        self.assertEqual(report.as_metadata()["glbPrimaryPaint"], "vertex-weight-v1")

    def test_export_refuses_a_mask_for_other_vertices_or_out_of_range(self):
        with self.assertRaises(ValueError):
            self.glb(weights=self.weights[:-1])
        bad = self.weights.copy()
        bad[0] = 1.5
        with self.assertRaises(ValueError):
            self.glb(weights=bad)
        bad[0] = np.nan
        with self.assertRaises(ValueError):
            self.glb(weights=bad)

    def test_validator_rejects_out_of_range_and_nan_in_the_bytes(self):
        for value in (1.5, -0.25, float("nan")):
            glb = bytearray(self.glb())
            tree, _ = split(bytes(glb))
            view = tree["bufferViews"][paint_accessor(tree)["bufferView"]]
            offset = 20 + struct.unpack_from("<I", glb, 12)[0] + 8 + view["byteOffset"]
            struct.pack_into("<f", glb, offset, value)
            with self.assertRaises(RejectedOutput, msg=str(value)) as caught:
                inspect_glb(bytes(glb))
            self.assertEqual(caught.exception.code, "OUTPUT_GLB_CORRUPT")

    def test_validator_rejects_declared_but_missing_or_mistyped_mask(self):
        tree, binary = split(self.glb())
        missing = {**tree, "meshes": [{"primitives": [dict(tree["meshes"][0]["primitives"][0])]}]}
        missing["meshes"][0]["primitives"][0]["attributes"] = {
            k: v for k, v in tree["meshes"][0]["primitives"][0]["attributes"].items() if k != PAINT_ATTRIBUTE}
        with self.assertRaises(RejectedOutput):
            inspect_glb(join(missing, binary))

        tree, binary = split(self.glb())
        paint_accessor(tree)["type"] = "VEC2"
        with self.assertRaises(RejectedOutput):
            inspect_glb(join(tree, binary))

        tree, binary = split(self.glb())
        paint_accessor(tree)["count"] -= 1
        with self.assertRaises(RejectedOutput):
            inspect_glb(join(tree, binary))

    def test_validator_rejects_an_unknown_declared_kind(self):
        with self.assertRaises(RejectedOutput):
            inspect_glb(self.glb(primary_paint={"kind": "vertex-weight-v9", "attribute": PAINT_ATTRIBUTE}))
        with self.assertRaises(RejectedOutput):
            inspect_glb(self.glb(primary_paint={"kind": "vertex-weight-v1", "attribute": "_OTHER"}))


class UnsupportedTests(unittest.TestCase):
    def test_raw_and_legacy_glbs_are_unsupported(self):
        legacy = car_mesh().export(file_type="glb")
        self.assertEqual(inspect_glb(legacy).primary_paint, "unsupported")
        v2 = export_color_glb(car_mesh(), None, extras={"seoulislandVehicle": {"contract": "seoulisland-vehicle-v2", "wheels": "embedded"}})
        self.assertEqual(inspect_glb(v2).primary_paint, "unsupported")

    def test_an_undeclared_attribute_does_not_grant_the_capability(self):
        mesh = car_mesh()
        glb = export_color_glb(mesh, None, extras={"seoulislandVehicle": {"contract": "seoulisland-vehicle-v3"}},
                               paint_weights=np.ones(len(mesh.vertices)))
        self.assertEqual(inspect_glb(glb).primary_paint, "unsupported")


if __name__ == "__main__":
    unittest.main()
