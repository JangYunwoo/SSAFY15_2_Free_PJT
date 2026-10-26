"""Wheel zone of a generated body: marks the wheels, finds the axles, refuses when unsure."""

import unittest

import numpy as np
import trimesh

from seoulisland_worker.wheel_mask import WHEEL_ATTRIBUTE, ground_runs, wheel_zone


def car(wheel_r=0.35, axle_z=1.4, wheels=True):
    """A box body on four cylinder wheels, in the final frame (y-up, front +z, floor y=0, metres)."""
    body = trimesh.creation.box(extents=(1.8, 1.05, 4.3))
    for _ in range(5):  # as dense as a generated body, so the wheel share is realistic
        body = body.subdivide()
    body.apply_translation((0, wheel_r + 0.525, 0))
    parts = [body]
    if wheels:
        for z in (axle_z, -axle_z):
            for x in (0.8, -0.8):
                w = trimesh.creation.cylinder(radius=wheel_r, height=0.3, sections=24)
                w.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, (0, 1, 0)))
                w.apply_translation((x, wheel_r, z))
                parts.append(w)
    mesh = trimesh.util.concatenate(parts)
    mesh.apply_translation((0, -mesh.vertices[:, 1].min(), 0))
    return mesh


class WheelZoneTest(unittest.TestCase):
    def test_marks_the_wheels_and_finds_both_axles(self):
        mesh = car()
        zone = wheel_zone(mesh)
        self.assertTrue(zone.ok, zone.reason)
        self.assertEqual(len(zone.axles), 2)
        front, rear = zone.axles
        self.assertAlmostEqual(front["z"], 1.4, delta=0.15)
        self.assertAlmostEqual(rear["z"], -1.4, delta=0.15)
        for axle in zone.axles:
            self.assertAlmostEqual(axle["r"], 0.35, delta=0.07)
            self.assertAlmostEqual(axle["y"], axle["r"], delta=0.01)
        v = np.asarray(mesh.vertices)
        # every wheel vertex is marked; the roof is not
        wheel_vertices = ((np.abs(v[:, 2]) - 1.4) ** 2 + (v[:, 1] - 0.35) ** 2 <= 0.35 ** 2 + 1e-6) & (np.abs(v[:, 0]) >= 0.64)
        self.assertTrue(zone.mask[wheel_vertices].all())
        self.assertFalse(zone.mask[v[:, 1] > 1.2].any(), 'roof')
        self.assertFalse(zone.mask[(np.abs(v[:, 2]) < 0.6) & (v[:, 1] > 0.4)].any(), 'body side between the wheels')
        self.assertGreater(zone.track_half, 0.85)

    def test_a_slab_without_separate_wheels_gets_no_mask(self):
        zone = wheel_zone(car(wheels=False))
        self.assertFalse(zone.ok)
        self.assertEqual(zone.reason, "NO_WHEEL_RUNS")
        self.assertIsNone(zone.mask)
        self.assertEqual(zone.as_extras(), {"ok": False, "runs": zone.runs, "reason": "NO_WHEEL_RUNS"})

    def test_implausible_wheels_are_refused_rather_than_guessed(self):
        self.assertFalse(wheel_zone(car(wheel_r=0.08)).ok)
        self.assertFalse(wheel_zone(trimesh.Trimesh()).ok)

    def test_extras_declare_the_attribute_and_axles(self):
        extras = wheel_zone(car()).as_extras()
        self.assertTrue(extras["ok"])
        self.assertEqual(extras["attribute"], WHEEL_ATTRIBUTE)
        self.assertEqual(len(extras["axles"]), 2)
        self.assertIn("trackHalf", extras)

    def test_ground_runs_measures_centres_and_widths(self):
        mask = np.zeros((20, 100), dtype=bool)
        mask[2:18, 5:95] = True
        mask[18:20, 10:30] = True
        mask[18:20, 70:90] = True
        mask[2:18, :] = mask[2:18, :]
        runs = ground_runs(mask, band=0.1)
        self.assertEqual(len(runs), 2)
        self.assertAlmostEqual(runs[0][0], 0.2, delta=0.01)
        self.assertAlmostEqual(runs[0][1], 0.2, delta=0.01)


class WheelMaskExportTest(unittest.TestCase):
    def test_glb_carries_the_mask_per_vertex(self):
        import json
        import struct

        from seoulisland_worker.photo_colors import export_color_glb

        mesh = car()
        zone = wheel_zone(mesh)
        glb = export_color_glb(mesh, None, extras={"seoulislandVehicle": {"wheelMask": zone.as_extras()}}, wheel_mask=zone.mask)
        json_length = struct.unpack_from("<I", glb, 12)[0]
        tree = json.loads(glb[20:20 + json_length])
        primitive = tree["meshes"][0]["primitives"][0]
        accessor = tree["accessors"][primitive["attributes"][WHEEL_ATTRIBUTE]]
        self.assertEqual(accessor["count"], tree["accessors"][primitive["attributes"]["POSITION"]]["count"])
        self.assertEqual(accessor["type"], "SCALAR")
        self.assertTrue(tree["scenes"][tree.get("scene", 0)]["extras"]["seoulislandVehicle"]["wheelMask"]["ok"])

    def test_wrong_length_never_ships(self):
        from seoulisland_worker.photo_colors import export_color_glb

        with self.assertRaises(ValueError):
            export_color_glb(car(), None, wheel_mask=np.zeros(3, dtype=bool))


if __name__ == "__main__":
    unittest.main()
