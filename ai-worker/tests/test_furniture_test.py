import base64
import io
import tempfile
import threading
import unittest
from http.server import ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
import json

import numpy as np
import trimesh
from PIL import Image

from seoulisland_worker.furniture_test import FurnitureJobs, decode_input, normalize_furniture, handler_for
from seoulisland_worker.providers import GeneratedMesh


class FurnitureTest(unittest.TestCase):
    def test_accepts_png_and_rejects_invalid_input(self):
        image = Image.new("RGBA", (32, 32), "red")
        stream = io.BytesIO(); image.save(stream, format="PNG")
        encoded = "data:image/png;base64," + base64.b64encode(stream.getvalue()).decode()
        category, decoded = decode_input({"category": "chair", "image": encoded})
        self.assertEqual(category, "chair")
        self.assertEqual(decoded.size, (32, 32))
        for value in [{"category": "vehicle", "image": encoded}, {"category": "chair", "image": "data:image/png;base64,???"}]:
            with self.assertRaises(ValueError):
                decode_input(value)

    def test_furniture_scales_horizontal_axis_and_rests_on_floor(self):
        mesh = trimesh.creation.box(extents=[4, 2, 1])
        original = mesh.vertices.copy()
        result = normalize_furniture(mesh, "chair")
        np.testing.assert_allclose(result.extents, [0.8, 0.4, 0.2])
        self.assertAlmostEqual(result.bounds[0, 1], 0)
        self.assertAlmostEqual(result.centroid[0], 0)
        self.assertAlmostEqual(result.centroid[2], 0)
        np.testing.assert_array_equal(mesh.vertices, original)

    def test_job_exports_readable_glb(self):
        class Provider:
            def generate(self, views, params):
                self.input = views["FRONT"]
                return GeneratedMesh(trimesh.creation.box(extents=[2, 1, 1]))
        with tempfile.TemporaryDirectory() as output:
            jobs = FurnitureJobs(output, Provider)
            try:
                job = jobs.submit("sofa", Image.new("RGBA", (32, 32), "red"))
                jobs.pool.shutdown(wait=True)
                result = jobs.get(job["jobId"])
                self.assertEqual(result["status"], "SUCCEEDED")
                model = trimesh.load(Path(output) / f'{job["jobId"]}.glb')
                self.assertAlmostEqual(model.extents[0], 2.2, places=5)
                self.assertEqual(result["dimensions"]["width"], 2.2)
            finally:
                jobs.pool.shutdown(wait=True)

    def test_missing_provider_is_failure_without_model(self):
        def unavailable():
            raise RuntimeError("AI 모델 설치 필요")
        with tempfile.TemporaryDirectory() as output:
            jobs = FurnitureJobs(output, unavailable)
            job = jobs.submit("chair", Image.new("RGBA", (32, 32), "red"))
            jobs.pool.shutdown(wait=True)
            result = jobs.get(job["jobId"])
            self.assertEqual(result["status"], "FAILED")
            self.assertNotIn("artifact", result)
            self.assertEqual(result["errorMessage"], "AI 모델 설치 필요")
            self.assertEqual(list(Path(output).glob("*.glb")), [])

    def test_http_rejects_cross_origin_and_invalid_model_paths(self):
        with tempfile.TemporaryDirectory() as output:
            jobs = FurnitureJobs(output)
            server = ThreadingHTTPServer(("127.0.0.1", 0), handler_for(jobs))
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            base = f"http://127.0.0.1:{server.server_port}/furniture-test"
            try:
                with urlopen(base + "/health") as response:
                    self.assertEqual(json.load(response)["scope"], "preview-only")
                req = Request(base + "/jobs", data=b"{}", headers={"Origin": "https://example.com"})
                with self.assertRaises(HTTPError) as failed:
                    urlopen(req)
                self.assertEqual(failed.exception.code, 403)
                with self.assertRaises(HTTPError) as missing:
                    urlopen(base + "/models/not-a-model.glb")
                self.assertEqual(missing.exception.code, 404)
            finally:
                server.shutdown(); server.server_close(); thread.join()
                jobs.pool.shutdown(wait=True)


if __name__ == "__main__":
    unittest.main()
