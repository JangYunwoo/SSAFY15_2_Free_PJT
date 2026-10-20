"""Conventions the rest of the platform is allowed to assume."""

from __future__ import annotations

import unittest

import conftest  # noqa: F401  (puts the worker package on sys.path)
import numpy as np
import trimesh

from seoulisland_worker.normalize import (
    MeshError,
    assert_conventions,
    measure,
    normalize_vehicle,
)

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

    def test_side_profile_mesh_is_turned_so_length_lies_on_z(self):
        # A side-view drawing comes back longer along X than along Z.
        sideways = trimesh.creation.box(extents=(3.0, 1.0, 2.0))
        mesh, dimensions = normalize_vehicle(sideways, TARGET)
        width, _, length = measure(mesh)
        self.assertAlmostEqual(length, TARGET, places=9)
        self.assertAlmostEqual(width / length, 2.0 / 3.0, places=9)
        self.assertEqual(len(mesh.vertices), len(sideways.vertices))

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


if __name__ == "__main__":
    unittest.main()
