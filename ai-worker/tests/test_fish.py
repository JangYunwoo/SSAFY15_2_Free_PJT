"""FISH profile post-processing on synthetic meshes (no GPU, no model)."""

from __future__ import annotations

import io
import json
import struct
import unittest
from unittest import mock

import conftest  # noqa: F401  (puts the worker package on sys.path)
import numpy as np
import trimesh

from seoulisland_worker.fish import (
    FishLimits,
    FishRejected,
    asymmetry_ratio,
    cluster_simplify,
    head_is_negative_x,
    normalize_fish,
    process_fish,
)
from seoulisland_worker.glb_check import inspect_glb

FISH_LIMITS = {
    "geometry": {"upAxis": "Y", "headAxis": "+X", "floorToleranceM": 0.01, "originToleranceM": 0.02},
    "budget": {"maxFileSizeBytes": 1572864, "maxPolygonCount": 30000, "maxTextureDimensionPx": 1024},
    "bounds": {"widthM": {"min": 0.05, "max": 3.0}, "lengthM": {"min": 0.005, "max": 1.5},
               "heightM": {"min": 0.01, "max": 1.5}},
    "lod": {"count": 2, "worldMaxFileSizeBytes": 512000, "worldMaxPolygonCount": 3000},
    "checks": {"symmetry": {"axis": "Z", "maxAsymmetryRatio": 0.15}},
}


def synthetic_fish(head_positive_x: bool = True, subdivisions: int = 4) -> trimesh.Trimesh:
    """A fish-like body along X: a deep, thick head end tapering to a thin tail.

    Built from an icosphere stretched along X, then squeezed toward the tail
    so the cross-section shrinks the way a real fish body does.
    """
    mesh = trimesh.creation.icosphere(subdivisions=subdivisions)
    vertices = mesh.vertices.copy()
    vertices[:, 0] *= 2.0  # length 4 along X
    # t = 0 at the head end (+X), 1 at the tail end (−X)
    t = (2.0 - vertices[:, 0]) / 4.0
    taper = 1.0 - 0.75 * t
    vertices[:, 1] *= 0.8 * taper
    vertices[:, 2] *= 0.35 * taper
    if not head_positive_x:
        vertices[:, 0] *= -1.0
    return trimesh.Trimesh(vertices=vertices, faces=mesh.faces, process=False)


def rotated(mesh: trimesh.Trimesh, degrees: float, offset=(3.0, 5.0, -2.0)) -> trimesh.Trimesh:
    turned = mesh.copy()
    turned.apply_transform(trimesh.transformations.rotation_matrix(np.radians(degrees), [0, 1, 0]))
    turned.apply_translation(offset)
    return turned


class NormalizeTest(unittest.TestCase):
    def test_long_axis_goes_to_x_floor_and_origin(self) -> None:
        mesh, info = normalize_fish(rotated(synthetic_fish(), 57.0), 0.5)

        low, high = mesh.bounds
        extents = high - low
        self.assertAlmostEqual(extents[0], 0.5, places=6)
        self.assertGreater(extents[0], extents[2] * 3)  # length on X, not Z
        self.assertAlmostEqual(low[1], 0.0, places=9)
        self.assertAlmostEqual((low[0] + high[0]) / 2, 0.0, places=9)
        self.assertAlmostEqual((low[2] + high[2]) / 2, 0.0, places=9)
        self.assertGreater(info["scaleFactor"], 0)

    def test_head_ends_on_positive_x_whichever_way_it_came(self) -> None:
        for head_positive in (True, False):
            for degrees in (0.0, 33.0, 180.0, 250.0):
                with self.subTest(head_positive=head_positive, degrees=degrees):
                    mesh, _ = normalize_fish(rotated(synthetic_fish(head_positive), degrees), 0.4)
                    self.assertFalse(head_is_negative_x(np.asarray(mesh.vertices)))

    def test_head_hint_trusts_the_drawing(self) -> None:
        backwards = synthetic_fish(head_positive_x=False)
        _, info = normalize_fish(backwards, 0.4, head_hint="+X")
        self.assertFalse(info["headFlipped"])
        _, info = normalize_fish(backwards, 0.4)
        self.assertTrue(info["headFlipped"])

    def test_pca_eigenvector_sign_does_not_change_head_decision(self) -> None:
        original_eigh = np.linalg.eigh

        def opposite_main_axis(covariance: np.ndarray):
            values, vectors = original_eigh(covariance)
            vectors[:, int(np.argmax(values))] *= -1
            return values, vectors

        with mock.patch("seoulisland_worker.fish.np.linalg.eigh", side_effect=opposite_main_axis):
            _, info = normalize_fish(synthetic_fish(head_positive_x=False), 0.4)

        self.assertTrue(info["headFlipped"])

    def test_rejects_empty_and_bad_meshes(self) -> None:
        with self.assertRaises(FishRejected):
            normalize_fish(trimesh.Trimesh(), 0.4)
        bad = synthetic_fish()
        bad.vertices[0] = [np.nan, 0, 0]
        with self.assertRaises(FishRejected):
            normalize_fish(bad, 0.4)
        with self.assertRaises(FishRejected):
            normalize_fish(synthetic_fish(), 0.0)


class SymmetryTest(unittest.TestCase):
    def test_symmetric_fish_passes(self) -> None:
        mesh, _ = normalize_fish(synthetic_fish(), 0.4)
        self.assertLess(asymmetry_ratio(mesh), 0.03)

    def test_lopsided_fish_is_rejected(self) -> None:
        lopsided = synthetic_fish()
        vertices = lopsided.vertices.copy()
        side = vertices[:, 2] > 0
        vertices[side, 2] *= 6.0  # one flank bulges far out
        vertices[side, 1] += 0.6
        lopsided = trimesh.Trimesh(vertices=vertices, faces=lopsided.faces, process=False)

        with self.assertRaises(FishRejected) as raised:
            process_fish(lopsided, FishLimits.from_config(FISH_LIMITS), head_hint="+X")
        self.assertIn("symmetric", str(raised.exception))


class LodTest(unittest.TestCase):
    def test_two_lods_under_budget_with_checksums(self) -> None:
        raw = synthetic_fish(subdivisions=6)  # ~80k faces, above both budgets
        limits = FishLimits.from_config(FISH_LIMITS)

        result = process_fish(raw, limits, target_length_m=0.45, species_code="MACKEREL")

        self.assertEqual(len(result.lods), 2)
        detail, world = result.lods
        self.assertLessEqual(detail.polygon_count, limits.detail_max_polygons)
        self.assertLessEqual(world.polygon_count, limits.world_max_polygons)
        self.assertLess(world.polygon_count, detail.polygon_count)
        self.assertLessEqual(len(detail.glb), limits.detail_max_bytes)
        self.assertLessEqual(len(world.glb), limits.world_max_bytes)
        self.assertRegex(detail.sha256, r"^[0-9a-f]{64}$")
        self.assertNotEqual(detail.sha256, world.sha256)
        meta = result.as_metadata()
        self.assertEqual(meta["conventions"], "y-up;head=+x;floor=y0;units=m")
        self.assertEqual([lod["level"] for lod in meta["lods"]], [0, 1])

    def test_lods_pass_the_worker_glb_check_with_fish_limits(self) -> None:
        result = process_fish(synthetic_fish(subdivisions=5), FishLimits.from_config(FISH_LIMITS),
                              target_length_m=0.4)
        for lod in result.lods:
            report = inspect_glb(lod.glb, FISH_LIMITS)
            self.assertAlmostEqual(report.width_m, 0.4, places=3)  # X = body length
            self.assertAlmostEqual(report.min_y, 0.0, places=4)
        payload = result.dimensions_payload()
        self.assertAlmostEqual(payload["widthM"], 0.4, places=3)

    def test_scene_extras_declare_the_fish_contract(self) -> None:
        result = process_fish(synthetic_fish(), FishLimits.from_config(FISH_LIMITS), species_code="MACKEREL")
        tree = _gltf_json(result.world.glb)
        extras = tree["scenes"][tree.get("scene", 0)]["extras"]["seoulislandFish"]
        self.assertEqual(extras["headAxis"], "+X")
        self.assertEqual(extras["lod"], 1)
        self.assertEqual(extras["speciesCode"], "MACKEREL")

    def test_small_mesh_is_kept_and_impossible_budget_fails(self) -> None:
        small = synthetic_fish(subdivisions=1)
        self.assertEqual(len(cluster_simplify(small, 10_000).faces), len(small.faces))
        with self.assertRaises(FishRejected):
            cluster_simplify(synthetic_fish(subdivisions=5), 1)

    def test_vertex_colours_survive_simplification(self) -> None:
        mesh = synthetic_fish(subdivisions=5)
        mesh.visual.vertex_colors = np.tile(np.array([[200, 120, 40, 255]], dtype=np.uint8), (len(mesh.vertices), 1))
        simplified = cluster_simplify(mesh, 2000)
        colours = np.asarray(simplified.visual.vertex_colors)
        self.assertEqual(len(colours), len(simplified.vertices))
        self.assertTrue(np.all(np.abs(colours[:, :3].astype(int) - [200, 120, 40]) <= 1))


def _gltf_json(glb: bytes) -> dict:
    stream = io.BytesIO(glb)
    stream.read(12)
    length, _ = struct.unpack("<II", stream.read(8))
    return json.loads(stream.read(length))


if __name__ == "__main__":
    unittest.main()
