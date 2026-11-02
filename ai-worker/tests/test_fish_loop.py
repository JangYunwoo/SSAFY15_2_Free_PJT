"""FISH profile jobs through the real worker loop (stub backend, fake fish provider, no GPU)."""

from __future__ import annotations

import io
import json
import struct
import unittest

import conftest  # noqa: F401  (puts the worker package on sys.path)
import trimesh

from seoulisland_worker.providers import GeneratedMesh
from test_fish import synthetic_fish
from test_loop_contract import SIGNATURE, LoopContractCase

FISH_LIMITS = {
    "geometry": {"upAxis": "Y", "headAxis": "+X", "floorToleranceM": 0.01, "originToleranceM": 0.02},
    "budget": {"maxFileSizeBytes": 1572864, "maxPolygonCount": 30000, "maxTextureDimensionPx": 1024},
    "bounds": {"widthM": {"min": 0.05, "max": 3.0}, "lengthM": {"min": 0.005, "max": 1.5},
               "heightM": {"min": 0.01, "max": 1.5}},
    "lod": {"count": 2, "worldMaxFileSizeBytes": 512000, "worldMaxPolygonCount": 3000},
    "checks": {"symmetry": {"axis": "Z", "maxAsymmetryRatio": 0.08}},
}


class FishProvider:
    """Stands in for any 3D model: returns a fish-shaped mesh lying the wrong way round."""

    name = "fake-fish"

    def __init__(self, mesh: trimesh.Trimesh) -> None:
        self._mesh = mesh

    def load(self) -> None:
        pass

    def generate(self, views, params) -> GeneratedMesh:
        turned = self._mesh.copy()
        turned.apply_transform(trimesh.transformations.rotation_matrix(1.1, [0, 1, 0]))
        return GeneratedMesh(mesh=turned, metadata={"provider": "fake-fish", "modelVersion": "test"})


class FishLoopTests(LoopContractCase):
    def fish_job(self) -> dict:
        job = self.job_payload()
        job["jobType"] = "IMAGE_TO_FISH"
        job["vehicleTemplate"] = None
        job["profile"] = {"code": "FISH", "kind": "FISH", "outputKind": "GLB", "limitConfig": FISH_LIMITS}
        job["content"] = {"contentKey": "MACKEREL", "displayLengthM": 0.35, "promptVersion": "fish-2d-v1"}
        job["upload"]["lod"] = {
            "fileId": "00000000-0000-0000-0000-000000000003",
            "url": f"{self.state.origin}/objects/models/lod.glb?{SIGNATURE}",
            "method": "PUT",
            "requiredHeaders": {"content-type": "model/gltf-binary"},
        }
        return job

    def test_fish_job_uploads_two_lods_and_reports_fish_metadata(self) -> None:
        self.state.jobs.append(self.fish_job())

        self.run_worker(provider=FishProvider(synthetic_fish(subdivisions=5)))

        self.assertEqual(self.failures(), [])
        [complete] = self.completes()
        body = complete.body
        self.assertEqual(body["lodFileId"], "00000000-0000-0000-0000-000000000003")
        self.assertLessEqual(body["lodPolygonCount"], 3000)
        self.assertLess(body["lodFileSizeBytes"], body["fileSizeBytes"] + 1)
        self.assertAlmostEqual(body["widthM"], 0.35, places=3)  # X = body length
        meta = body["metadata"]
        self.assertEqual(meta["profile"], "FISH")
        self.assertEqual(meta["conventions"], "y-up;head=+x;floor=y0;units=m")
        self.assertEqual(meta["content"], {"contentKey": "MACKEREL", "promptVersion": "fish-2d-v1"})
        self.assertEqual(len(meta["lods"]), 2)
        self.assertNotIn("wheelMask", json.dumps(meta))

        uploads = {call.path.split("?")[0]: call.body for call in self.puts()}
        self.assertIn("/objects/models/lod.glb", uploads)
        tree = _gltf_json(uploads["/objects/models/model.glb"])
        self.assertEqual(tree["scenes"][0]["extras"]["seoulislandFish"]["speciesCode"], "MACKEREL")

    def test_lopsided_fish_fails_without_retry(self) -> None:
        lopsided = synthetic_fish()
        vertices = lopsided.vertices.copy()
        side = vertices[:, 2] > 0
        vertices[side, 2] *= 6.0
        vertices[side, 1] += 0.6
        self.state.jobs.append(self.fish_job())

        self.run_worker(provider=FishProvider(trimesh.Trimesh(vertices, lopsided.faces, process=False)))

        self.assertEqual(self.completes(), [])
        [failure] = self.failures()
        self.assertFalse(failure.body["retryable"])
        self.assertIn("symmetric", failure.body["errorMessage"])


def _gltf_json(glb: bytes) -> dict:
    stream = io.BytesIO(glb)
    stream.read(12)
    length, _ = struct.unpack("<II", stream.read(8))
    return json.loads(stream.read(length))


if __name__ == "__main__":
    unittest.main()
