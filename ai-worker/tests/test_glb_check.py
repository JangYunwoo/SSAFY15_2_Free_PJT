"""Byte-level GLB checks: container, scene/mesh/vertex presence, finiteness, bounds, budget."""

from __future__ import annotations

import json
import struct
import unittest

import conftest  # noqa: F401  (puts the worker package on sys.path)
import numpy as np
import trimesh

from seoulisland_worker.glb_check import DEFAULT_LIMITS, RejectedOutput, inspect_glb, resolve_limits
from seoulisland_worker.normalize import normalize_vehicle
from seoulisland_worker.photo_colors import export_color_glb
from seoulisland_worker.providers.fake import _build_car

TARGET = 4.3


def car_mesh(length: float = TARGET) -> trimesh.Trimesh:
    mesh, _ = normalize_vehicle(_build_car(width=1.0, length=2.4), length, max_width_ratio=0.6)
    return mesh


def car_glb(length: float = TARGET) -> bytes:
    return car_mesh(length).export(file_type="glb")


def split(glb: bytes) -> tuple[dict, bytes]:
    json_length = struct.unpack_from("<I", glb, 12)[0]
    tree = json.loads(glb[20:20 + json_length])
    bin_length = struct.unpack_from("<I", glb, 20 + json_length)[0]
    start = 20 + json_length + 8
    return tree, glb[start:start + bin_length]


def join(tree: dict, binary: bytes) -> bytes:
    encoded = json.dumps(tree, separators=(",", ":")).encode()
    encoded += b" " * (-len(encoded) % 4)
    binary += b"\0" * (-len(binary) % 4)
    return (struct.pack("<III", 0x46546C67, 2, 28 + len(encoded) + len(binary))
            + struct.pack("<II", len(encoded), 0x4E4F534A) + encoded
            + struct.pack("<II", len(binary), 0x004E4942) + binary)


def position_accessor(tree: dict) -> dict:
    return tree["accessors"][tree["meshes"][0]["primitives"][0]["attributes"]["POSITION"]]


class PassingGlbTests(unittest.TestCase):
    def test_normalized_car_passes_and_is_measured(self):
        report = inspect_glb(car_glb())
        self.assertAlmostEqual(report.length_m, TARGET, places=4)
        self.assertAlmostEqual(report.min_y, 0.0, places=5)
        self.assertGreater(report.triangle_count, 0)
        self.assertGreater(report.vertex_count, 0)
        self.assertEqual(report.mesh_count, 1)

    def test_hand_written_colour_glb_passes(self):
        mesh = car_mesh()
        colours = np.full((len(mesh.vertices), 3), 0.5, dtype=np.float32)
        report = inspect_glb(export_color_glb(mesh, colours))
        self.assertAlmostEqual(report.length_m, TARGET, places=4)

    def test_rebuilt_container_is_byte_compatible(self):
        tree, binary = split(car_glb())
        inspect_glb(join(tree, binary))  # the helpers used below do not break a good file


class GlbCase(unittest.TestCase):
    """Helpers only; no tests of its own, so subclasses do not re-run anything."""

    def assert_code(self, code: str, data: bytes | None, limits=None) -> RejectedOutput:
        with self.assertRaises(RejectedOutput) as caught:
            inspect_glb(data, limits)
        self.assertEqual(caught.exception.code, code, str(caught.exception))
        return caught.exception

    def mutate(self, edit) -> bytes:
        tree, binary = split(car_glb())
        result = edit(tree, binary)
        return join(tree, binary if result is None else result)


class ContainerTests(GlbCase):
    def test_missing_or_empty_file(self):
        self.assert_code("OUTPUT_GLB_EMPTY", None)
        self.assert_code("OUTPUT_GLB_EMPTY", b"")
        self.assert_code("OUTPUT_GLB_EMPTY", b"glTF\x02\x00\x00\x00")

    def test_wrong_magic(self):
        glb = bytearray(car_glb())
        glb[0:4] = b"gLTF"
        self.assert_code("OUTPUT_GLB_CORRUPT", bytes(glb))

    def test_wrong_version(self):
        glb = bytearray(car_glb())
        struct.pack_into("<I", glb, 4, 1)
        self.assert_code("OUTPUT_GLB_CORRUPT", bytes(glb))

    def test_declared_length_disagrees_with_the_file(self):
        self.assert_code("OUTPUT_GLB_CORRUPT", car_glb()[:-4])

    def test_chunk_running_past_the_end(self):
        glb = bytearray(car_glb())
        struct.pack_into("<I", glb, 12, len(glb))  # JSON chunk claims the whole file
        self.assert_code("OUTPUT_GLB_CORRUPT", bytes(glb))

    def test_json_chunk_that_does_not_parse(self):
        glb = bytearray(car_glb())
        glb[20] = ord("[") - 1  # break the opening brace
        self.assert_code("OUTPUT_GLB_CORRUPT", bytes(glb))


class StructureTests(GlbCase):
    def test_no_scene(self):
        def edit(tree, _):
            del tree["scenes"]
        self.assert_code("OUTPUT_MESH_MISSING", self.mutate(edit))

    def test_scene_without_a_mesh(self):
        def edit(tree, _):
            tree["nodes"][0].pop("mesh")
        self.assert_code("OUTPUT_MESH_MISSING", self.mutate(edit))

    def test_mesh_without_primitives(self):
        def edit(tree, _):
            tree["meshes"][0]["primitives"] = []
        self.assert_code("OUTPUT_MESH_MISSING", self.mutate(edit))

    def test_primitive_without_positions(self):
        def edit(tree, _):
            tree["meshes"][0]["primitives"][0]["attributes"].pop("POSITION")
        self.assert_code("OUTPUT_MESH_MISSING", self.mutate(edit))

    def test_zero_vertices(self):
        def edit(tree, _):
            position_accessor(tree)["count"] = 0
        self.assert_code("OUTPUT_MESH_MISSING", self.mutate(edit))

    def test_accessor_reading_past_its_buffer(self):
        def edit(tree, _):
            position_accessor(tree)["count"] *= 10
        self.assert_code("OUTPUT_GLB_CORRUPT", self.mutate(edit))

    def test_index_past_the_vertex_list(self):
        def edit(tree, binary):
            indices = tree["accessors"][tree["meshes"][0]["primitives"][0]["indices"]]
            view = tree["bufferViews"][indices["bufferView"]]
            patched = bytearray(binary)
            struct.pack_into("<I", patched, view.get("byteOffset", 0), 10_000_000)
            return bytes(patched)
        self.assert_code("OUTPUT_GLB_CORRUPT", self.mutate(edit))

    def test_node_transform_is_refused(self):
        def edit(tree, _):
            tree["nodes"][0]["translation"] = [0.0, 3.0, 0.0]
        self.assert_code("OUTPUT_BOUNDS_INVALID", self.mutate(edit))


class NumericTests(GlbCase):
    def test_nan_hidden_in_the_binary_chunk(self):
        # JSON min/max stay finite, so only reading the data catches it.
        def edit(tree, binary):
            view = tree["bufferViews"][position_accessor(tree)["bufferView"]]
            patched = bytearray(binary)
            struct.pack_into("<f", patched, view.get("byteOffset", 0), float("nan"))
            return bytes(patched)
        self.assert_code("OUTPUT_NON_FINITE", self.mutate(edit))

    def test_infinite_vertex(self):
        def edit(tree, binary):
            view = tree["bufferViews"][position_accessor(tree)["bufferView"]]
            patched = bytearray(binary)
            struct.pack_into("<f", patched, view.get("byteOffset", 0) + 4, float("inf"))
            return bytes(patched)
        self.assert_code("OUTPUT_NON_FINITE", self.mutate(edit))

    def test_declared_bounds_that_lie(self):
        # The backend measures the car from min/max alone, so a lie there is fatal.
        def edit(tree, _):
            position_accessor(tree)["max"][2] += 1.0
        self.assert_code("OUTPUT_BOUNDS_INVALID", self.mutate(edit))

    def test_missing_declared_bounds(self):
        def edit(tree, _):
            position_accessor(tree).pop("min")
        self.assert_code("OUTPUT_GLB_CORRUPT", self.mutate(edit))


class BoundsTests(GlbCase):
    def test_car_floating_above_the_floor(self):
        mesh = car_mesh()
        mesh.apply_translation((0.0, 0.5, 0.0))
        self.assert_code("OUTPUT_BOUNDS_INVALID", mesh.export(file_type="glb"))

    def test_car_off_its_origin(self):
        mesh = car_mesh()
        mesh.apply_translation((0.4, 0.0, 0.0))
        error = self.assert_code("OUTPUT_BOUNDS_INVALID", mesh.export(file_type="glb"))
        self.assertIn("centre", str(error))

    def test_car_too_long(self):
        error = self.assert_code("OUTPUT_BOUNDS_INVALID", car_glb(length=9.0))
        self.assertIn("lengthM", str(error))

    def test_car_too_small(self):
        tiny = car_mesh()
        tiny.apply_scale(0.1)
        self.assert_code("OUTPUT_BOUNDS_INVALID", tiny.export(file_type="glb"))

    def test_car_too_tall(self):
        tower = trimesh.creation.box(extents=(1.0, 10.0, 1.0))
        mesh, _ = normalize_vehicle(tower, TARGET)
        error = self.assert_code("OUTPUT_BOUNDS_INVALID", mesh.export(file_type="glb"))
        self.assertIn("heightM", str(error))

    def test_template_limits_override_the_defaults(self):
        strict = {"bounds": {"lengthM": {"min": 5.0, "max": 6.0}}}
        self.assert_code("OUTPUT_BOUNDS_INVALID", car_glb(), strict)
        # Sections the template leaves out keep their defaults.
        self.assertEqual(resolve_limits(strict)["budget"], DEFAULT_LIMITS["budget"])

    def test_polygon_budget(self):
        self.assert_code("OUTPUT_TOO_LARGE", car_glb(), {"budget": {"maxPolygonCount": 10}})

    def test_file_size_budget(self):
        self.assert_code("OUTPUT_TOO_LARGE", car_glb(), {"budget": {"maxFileSizeBytes": 100}})


if __name__ == "__main__":
    unittest.main()
