import importlib.util
import math
import unittest
from pathlib import Path

import bpy
import bmesh
from mathutils import Matrix, Vector
from mathutils.geometry import intersect_ray_tri

spec = importlib.util.spec_from_file_location('blueprint_builder', Path(__file__).with_name('build_blueprint_assets.py'))
builder = importlib.util.module_from_spec(spec)
spec.loader.exec_module(builder)


class ReferenceGeometryTest(unittest.TestCase):
    def setUp(self):
        self.design = {'registration': {'originPx': [0, 0], 'unitsPerPixel': [1, 1], 'yAtOrigin': 0, 'zAtOrigin': 0}}

    def close_vector(self, actual, expected):
        self.assertLess((actual - Vector(expected)).length, 1e-6)

    def test_world_default_and_nonidentity_original_frame(self):
        document = {'nodes': [{'name': 'root', 'translation': [1, 2, 3], 'children': [1]}, {'name': 'weapon', 'rotation': [0, 0, math.sin(math.pi / 4), math.cos(math.pi / 4)]}]}
        self.assertEqual(builder.reference_frame(self.design, document), Matrix.Identity(4))
        self.design['registration']['frameNode'] = 'weapon'
        frame = builder.reference_frame(self.design, document)
        self.close_vector(frame @ Vector((1, 0, 0)), (1, 3, 3))
        self.assertEqual(document['nodes'][0]['translation'], [1, 2, 3])
        self.design['registration']['frameNode'] = 'missing'
        with self.assertRaises(StopIteration):
            builder.reference_frame(self.design, document)

    def test_rotation_keeps_pivot_and_accepts_explicit_contour_pivot(self):
        self.assertEqual(builder.part_frame(self.design, {}), Matrix.Identity(4))
        part = {'center': [3, 2], 'rotationDegrees': [0, 90, 0]}
        pivot = builder.pixel_point(self.design, part['center'])
        transform = builder.part_frame(self.design, part)
        self.close_vector(transform @ pivot, pivot)
        self.close_vector(transform @ (pivot + Vector((1, 0, 0))), pivot + Vector((0, 0, -1)))
        contour = {'rotationPivot': [3, 2], 'rotationDegrees': [0, 90, 0]}
        self.assertEqual(builder.part_frame(self.design, contour), transform)

    def test_longitudinal_ring_is_closed_with_open_center_and_solid_rim(self):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        material = bpy.data.materials.new('test')
        part = {'center': [0, 0], 'radii': [.5, .5], 'innerRadii': [.3, .3], 'depth': .1, 'rotationDegrees': [0, 90, 0]}
        obj = builder.ring(self.design, 'test-ring', part, material)
        obj.matrix_world = builder.BASIS @ builder.part_frame(self.design, part) @ builder.BASIS.inverted()
        bpy.context.view_layer.update()
        evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
        mesh = evaluated.to_mesh()
        bm = bmesh.new()
        bm.from_mesh(mesh)
        self.assertTrue(all(edge.is_manifold for edge in bm.edges))
        self.assertGreater(abs(bm.calc_volume()), 0)
        bm.free()
        mesh.calc_loop_triangles()
        vertices = [builder.BASIS.inverted() @ obj.matrix_world @ vertex.co for vertex in mesh.vertices]
        def hit(x):
            return any(intersect_ray_tri(*(vertices[i] for i in triangle.vertices), Vector((0, 0, -1)), Vector((x, 0, 2)), True) is not None for triangle in mesh.loop_triangles)
        self.assertFalse(hit(0), 'center remains a real hole')
        self.assertTrue(hit(.4), 'rim remains solid')
        self.assertLess(max(v.z for v in vertices) - min(v.z for v in vertices), .101)
        evaluated.to_mesh_clear()

    def test_tapered_tube_keeps_round_stations_and_rejects_invalid_radii(self):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        material = bpy.data.materials.new('twig-test')
        part = {'points': [[0, 0], [1, 0], [2, 0]], 'radii': [.2, .1, .01], 'segments': 16}
        obj = builder.tube(self.design, 'twig', part, material)
        positions = [builder.BASIS.inverted() @ vertex.co for vertex in obj.data.vertices]
        for index, radius in enumerate(part['radii']):
            center = builder.pixel_point(self.design, part['points'][index])
            for vertex in positions[index * 16:(index + 1) * 16]:
                self.assertAlmostEqual((vertex - center).length, radius, places=6)
        bm = bmesh.new(); bm.from_mesh(obj.data)
        self.assertTrue(all(edge.is_manifold for edge in bm.edges))
        self.assertGreater(abs(bm.calc_volume()), 0)
        bm.free()
        scalar = builder.tube(self.design, 'scalar', {'points': [[0, 0], [1, 0]], 'radius': .1}, material)
        self.assertGreater(len(scalar.data.polygons), 0)
        for radii in [[.1], [.1, -.2, .1], [.1, float('nan'), .1]]:
            with self.assertRaises(ValueError):
                builder.tube(self.design, 'invalid', {**part, 'radii': radii}, material)


result = unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(ReferenceGeometryTest))
if not result.wasSuccessful():
    raise RuntimeError('reference geometry regression failed')
