"""Conventions the rest of the platform is allowed to assume."""

from __future__ import annotations

import io
import unittest

import conftest  # noqa: F401  (puts the worker package on sys.path)
import numpy as np
import trimesh

from seoulisland_worker.normalize import (
    DEFAULT_CAR_WIDTH_RATIO,
    MAX_VEHICLE_WIDTH_M,
    MeshError,
    assert_conventions,
    measure,
    normalize_vehicle,
)
from seoulisland_worker.photo_colors import export_color_glb

TARGET = 4.3


def car_like() -> trimesh.Trimesh:
    """A 2:1:3 box parked far from the origin and well above the floor."""
    mesh = trimesh.creation.box(extents=(2.0, 1.0, 3.0))
    mesh.apply_translation((7.5, 12.0, -4.25))
    return mesh


class NormalizeTests(unittest.TestCase):
    def test_floor_contact_and_plan_centering(self):
        mesh, _ = normalize_vehicle(car_like(), TARGET)
        vertices = np.asarray(mesh.vertices)
        self.assertAlmostEqual(float(vertices[:, 1].min()), 0.0, places=9)
        self.assertAlmostEqual(float(vertices[:, 0].min() + vertices[:, 0].max()), 0.0, places=9)
        self.assertAlmostEqual(float(vertices[:, 2].min() + vertices[:, 2].max()), 0.0, places=9)

    def test_scale_is_uniform_and_lands_the_requested_length(self):
        mesh, dimensions = normalize_vehicle(car_like(), TARGET)
        width, height, length = measure(mesh)
        self.assertAlmostEqual(length, TARGET, places=9)
        # Source box is 2.0 x 1.0 x 3.0; a uniform factor must preserve those
        # ratios exactly. A per-axis fit would distort the vehicle.
        self.assertAlmostEqual(width / length, 2.0 / 3.0, places=9)
        self.assertAlmostEqual(height / length, 1.0 / 3.0, places=9)
        self.assertAlmostEqual(dimensions.scale_factor, TARGET / 3.0, places=9)

    def test_reported_dimensions_match_the_transformed_mesh(self):
        mesh, dimensions = normalize_vehicle(car_like(), TARGET)
        width, height, length = measure(mesh)
        self.assertAlmostEqual(dimensions.width_m, width, places=9)
        self.assertAlmostEqual(dimensions.height_m, height, places=9)
        self.assertAlmostEqual(dimensions.length_m, length, places=9)
        self.assertEqual(
            dimensions.as_payload(),
            {"widthM": round(width, 4), "heightM": round(height, 4), "lengthM": round(length, 4)},
        )

    def test_mesh_deeper_than_long_is_never_turned_only_narrowed(self):
        # Hunyuan often invents a depth (X) longer than the drawn profile (Z).
        # `frame` has already put the profile on Z; turning here would undo it.
        deep = trimesh.creation.box(extents=(3.0, 1.0, 2.0))
        mesh, dimensions = normalize_vehicle(deep, TARGET, max_width_ratio=0.6)
        width, height, length = measure(mesh)
        self.assertAlmostEqual(length, TARGET, places=9)
        self.assertAlmostEqual(height / length, 1.0 / 2.0, places=9)
        self.assertAlmostEqual(width, 0.6 * TARGET, places=9)
        self.assertEqual(len(mesh.vertices), len(deep.vertices))

    def test_too_wide_mesh_is_narrowed_to_the_cap_only(self):
        fat = trimesh.creation.box(extents=(2.0, 1.0, 3.0))
        mesh, dimensions = normalize_vehicle(fat, TARGET, max_width_ratio=0.5)
        width, height, length = measure(mesh)
        self.assertAlmostEqual(width, 0.5 * TARGET, places=9)
        self.assertAlmostEqual(height / length, 1.0 / 3.0, places=9)
        self.assertAlmostEqual(dimensions.width_m, width, places=9)
        self.assertAlmostEqual(float(np.asarray(mesh.vertices)[:, 0].min() + width / 2), 0.0, places=9)

    def test_normalizing_twice_changes_nothing(self):
        once, first = normalize_vehicle(car_like(), TARGET)
        twice, second = normalize_vehicle(once, TARGET)
        np.testing.assert_allclose(np.asarray(twice.vertices), np.asarray(once.vertices), atol=1e-12)
        self.assertAlmostEqual(second.scale_factor, 1.0, places=12)
        self.assertAlmostEqual(first.length_m, second.length_m, places=12)

    def test_source_mesh_is_not_mutated(self):
        source = car_like()
        before = np.asarray(source.vertices).copy()
        normalize_vehicle(source, TARGET)
        np.testing.assert_array_equal(np.asarray(source.vertices), before)

    def test_vertex_order_and_count_survive_so_colours_stay_valid(self):
        source = trimesh.creation.icosphere(subdivisions=2)
        normalized, dimensions = normalize_vehicle(source, TARGET)
        self.assertEqual(len(normalized.vertices), len(source.vertices))
        np.testing.assert_array_equal(np.asarray(normalized.faces), np.asarray(source.faces))
        # Each vertex is the same point, only translated and scaled.
        expected = np.asarray(source.vertices) * dimensions.scale_factor
        offset = np.asarray(normalized.vertices) - expected
        np.testing.assert_allclose(offset, np.tile(offset[0], (len(offset), 1)), atol=1e-9)

    def test_non_finite_vertices_are_rejected(self):
        broken = trimesh.creation.box(extents=(1, 1, 1))
        vertices = np.asarray(broken.vertices).copy()
        vertices[0, 1] = np.nan
        broken.vertices = vertices
        with self.assertRaisesRegex(MeshError, "non-finite"):
            normalize_vehicle(broken, TARGET)

    def test_flat_mesh_has_no_length_to_scale(self):
        flat = trimesh.Trimesh(
            vertices=np.array([[0.0, 0, 0], [1.0, 0, 0], [0.0, 1, 0]]),
            faces=np.array([[0, 1, 2]]),
            process=False,
        )
        with self.assertRaisesRegex(MeshError, "zero extent along X or Z"):
            normalize_vehicle(flat, TARGET)

    def test_non_positive_target_length_is_rejected(self):
        with self.assertRaises(MeshError):
            normalize_vehicle(car_like(), 0.0)


def thin_car(width_m: float) -> trimesh.Trimesh:
    """A car-length box whose width came out as `width_m` once at 4.3 m long."""
    mesh = trimesh.creation.box(extents=(width_m, 1.4, TARGET))
    mesh.apply_translation((3.0, 5.0, -2.0))
    return mesh


class ThinWidthTests(unittest.TestCase):
    """A single side drawing hides the width; a sliver must be widened back."""

    EXPECTED_WIDTH = DEFAULT_CAR_WIDTH_RATIO * TARGET  # 1.70 / 2.68 x 4.3 = ~2.73 m

    def assert_widened(self, source_width: float) -> None:
        source = thin_car(source_width)
        mesh, dimensions = normalize_vehicle(source, TARGET, max_width_ratio=0.6)
        width, height, length = measure(mesh)
        vertices = np.asarray(mesh.vertices)

        self.assertAlmostEqual(width, self.EXPECTED_WIDTH, places=9)
        self.assertAlmostEqual(width, 2.73, places=2)
        self.assertLessEqual(width, MAX_VEHICLE_WIDTH_M)
        self.assertAlmostEqual(length, TARGET, places=9)
        self.assertAlmostEqual(height, 1.4, places=9)  # scale factor is 1.0 here
        self.assertAlmostEqual(float(vertices[:, 0].min() + vertices[:, 0].max()), 0.0, places=9)
        self.assertAlmostEqual(float(vertices[:, 2].min() + vertices[:, 2].max()), 0.0, places=9)
        self.assertAlmostEqual(float(vertices[:, 1].min()), 0.0, places=9)
        self.assertEqual(assert_conventions(mesh), [])
        self.assertEqual(
            (dimensions.width_m, dimensions.height_m, dimensions.length_m), (width, height, length)
        )
        self.assertEqual(len(mesh.vertices), len(source.vertices))
        np.testing.assert_array_equal(np.asarray(mesh.faces), np.asarray(source.faces))

    def test_sliver_from_the_bug_report_is_widened(self):
        self.assert_widened(0.112)

    def test_just_under_the_minimum_is_widened(self):
        self.assert_widened(0.9)

    def test_normal_width_is_left_alone(self):
        source = thin_car(1.8)
        mesh, _ = normalize_vehicle(source, TARGET, max_width_ratio=0.6)
        width, height, length = measure(mesh)
        self.assertAlmostEqual(width, 1.8, places=9)
        self.assertAlmostEqual(height, 1.4, places=9)
        self.assertAlmostEqual(length, TARGET, places=9)

    def test_widened_width_never_exceeds_the_backend_maximum(self):
        # A longer target would push the starter-car ratio past 2.8 m.
        mesh, _ = normalize_vehicle(thin_car(0.1), 6.0)
        self.assertAlmostEqual(measure(mesh)[0], MAX_VEHICLE_WIDTH_M, places=9)

    def test_reported_dimensions_match_the_exported_glb(self):
        mesh, dimensions = normalize_vehicle(thin_car(0.112), TARGET, max_width_ratio=0.6)
        colours = np.tile(np.array([[0.8, 0.1, 0.1]], dtype=np.float32), (len(mesh.vertices), 1))
        glb = export_color_glb(mesh, colours)
        loaded = trimesh.load(io.BytesIO(glb), file_type="glb", force="mesh")
        low, high = loaded.bounds
        span = high - low
        self.assertEqual(
            dimensions.as_payload(),
            {"widthM": round(float(span[0]), 4), "heightM": round(float(span[1]), 4),
             "lengthM": round(float(span[2]), 4)},
        )
        self.assertAlmostEqual(float(low[1]), 0.0, places=6)


class ConventionTests(unittest.TestCase):
    def test_normalized_mesh_passes(self):
        mesh, _ = normalize_vehicle(car_like(), TARGET)
        self.assertEqual(assert_conventions(mesh), [])

    def test_mesh_floating_above_the_floor_is_reported(self):
        mesh, _ = normalize_vehicle(car_like(), TARGET)
        mesh.apply_translation((0.0, 0.05, 0.0))
        violations = assert_conventions(mesh)
        self.assertEqual(len(violations), 1)
        self.assertIn("floor contact broken", violations[0])

    def test_tiny_float_error_stays_within_tolerance(self):
        mesh, _ = normalize_vehicle(car_like(), TARGET)
        mesh.apply_translation((0.0, 1e-9, 0.0))
        self.assertEqual(assert_conventions(mesh), [])

    def test_non_finite_vertices_are_reported_without_measuring(self):
        mesh, _ = normalize_vehicle(car_like(), TARGET)
        vertices = np.asarray(mesh.vertices).copy()
        vertices[2] = np.inf
        mesh.vertices = vertices
        violations = assert_conventions(mesh)
        self.assertEqual(len(violations), 1)
        self.assertIn("non-finite", violations[0])

    def test_empty_mesh_is_reported(self):
        empty = trimesh.Trimesh(
            vertices=np.zeros((0, 3)), faces=np.zeros((0, 3), dtype=np.int64), process=False
        )
        violations = assert_conventions(empty)
        self.assertTrue(any("no vertices" in item for item in violations), violations)

    def test_off_centre_mesh_is_reported(self):
        mesh, _ = normalize_vehicle(car_like(), TARGET)
        mesh.apply_translation((0.0, 0.0, 0.2))
        violations = assert_conventions(mesh)
        self.assertEqual(len(violations), 1)
        self.assertIn("origin broken", violations[0])

    def test_wrong_length_is_reported_when_a_target_is_given(self):
        mesh, _ = normalize_vehicle(car_like(), TARGET)
        self.assertEqual(assert_conventions(mesh, target_length_m=TARGET), [])
        violations = assert_conventions(mesh, target_length_m=TARGET + 0.5)
        self.assertEqual(len(violations), 1)
        self.assertIn("length (Z)", violations[0])


class RawScaleTests(unittest.TestCase):
    def test_speck_is_refused_rather_than_blown_up_to_a_car(self):
        speck = trimesh.creation.box(extents=(1e-8, 1e-8, 1e-8))
        with self.assertRaises(MeshError):
            normalize_vehicle(speck, TARGET)

    def test_absurdly_large_raw_mesh_is_refused(self):
        giant = trimesh.creation.box(extents=(1e7, 1e7, 1e7))
        with self.assertRaises(MeshError):
            normalize_vehicle(giant, TARGET)


if __name__ == "__main__":
    unittest.main()
