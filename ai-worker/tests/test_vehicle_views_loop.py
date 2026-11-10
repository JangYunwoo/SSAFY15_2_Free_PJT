"""Front + side checks, build id/seed and the symmetry gate through the whole worker loop (1108 #3 회귀).

`test_vehicle_views` pins the functions; these pin what the backend and the player actually
receive: the failure code, its retry class, the message head, and the seed handed to the provider.
"""
from __future__ import annotations

import hashlib
import io
import unittest
from unittest import mock

import conftest  # noqa: F401  (puts the worker package on sys.path)
import trimesh
from PIL import Image, ImageDraw

from seoulisland_worker.failures import CATALOG
from seoulisland_worker.providers import GeneratedMesh
from test_loop_contract import CountingProvider, LoopContractCase

INTERNAL_HEAD = CATALOG["WORKER_INTERNAL_ERROR"].user_message


def car_png(width: int, height: int, box: tuple[int, int, int, int], colour=(200, 40, 40)) -> bytes:
    img = Image.new("RGB", (width, height), (245, 245, 245))
    ImageDraw.Draw(img).rectangle(box, fill=colour)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


class SeedRecordingProvider(CountingProvider):
    def __init__(self, config) -> None:
        super().__init__(config)
        self.seeds: list[int] = []

    def generate(self, views, params) -> GeneratedMesh:
        self.seeds.append(params.seed)
        return super().generate(views, params)


class OneSidedProvider(CountingProvider):
    """A body that passes the shape gate but stands taller on +X: a broken multi-view guess."""

    def generate(self, views, params) -> GeneratedMesh:
        self.calls += 1
        low = trimesh.creation.box(extents=(1.8, 0.2, 4.2))
        low.apply_translation((0.0, 0.1, 0.0))
        tower = trimesh.creation.box(extents=(0.5, 1.4, 4.0))
        tower.apply_translation((0.65, 0.9, 0.0))
        mesh = trimesh.util.concatenate([low, tower])
        for _ in range(4):
            mesh = mesh.subdivide()
        return GeneratedMesh(mesh=mesh, metadata={"provider": "one-sided"})


class TallShortProvider(CountingProvider):
    """A short, tall city car (h/l 0.67, inside the gate's 0.80): at 4.3 m long it is 2.89 m high."""

    def generate(self, views, params) -> GeneratedMesh:
        self.calls += 1
        body = trimesh.creation.box(extents=(1.6, 1.45, 2.6))
        body.apply_translation((0.0, 1.025, 0.0))
        meshes = [body]
        for z in (-0.85, 0.85):
            for x in (-0.65, 0.65):
                wheel = trimesh.creation.cylinder(radius=0.3, height=0.25, sections=24)
                wheel.apply_transform(trimesh.transformations.rotation_matrix(1.5707963, (0, 1, 0)))
                wheel.apply_translation((x, 0.3, z))
                meshes.append(wheel)
        mesh = trimesh.util.concatenate(meshes)
        for _ in range(3):
            mesh = mesh.subdivide()
        return GeneratedMesh(mesh=mesh, metadata={"provider": "tall-short"})


class TwoViewCase(LoopContractCase):
    def use_views(self, front: bytes, side: bytes) -> dict:
        self.front, self.side = front, side
        self.state.inputs["/objects/inputs/front.png"] = front
        self.state.inputs["/objects/inputs/left.png"] = side
        job = self.job_payload()
        for item, data in zip(job["inputs"], (front, side)):
            item["sizeBytes"] = len(data)
            item["checksum"] = hashlib.sha256(data).hexdigest()
        return job


class ViewMismatchThroughLoopTests(TwoViewCase):
    def test_mismatched_front_and_side_fail_before_the_gpu_with_the_view_message(self):
        front = car_png(800, 600, (200, 200, 600, 440), colour=(200, 40, 40))
        blue_side = car_png(1000, 600, (100, 230, 900, 440), colour=(30, 60, 220))
        self.state.jobs.append(self.use_views(front, blue_side))
        provider = CountingProvider(self.config())
        self.run_worker(provider=provider)

        failure = self.failures()[0].body
        self.assertEqual(failure["errorCode"], "INPUT_VIEW_MISMATCH")
        self.assertIs(failure["retryable"], False)
        # 사용자 문구는 '알 수 없는 문제 · 자동 재시도' 가 아니라 다시 찍어 달라는 말이어야 한다
        self.assertFalse(failure["errorMessage"].startswith(INTERNAL_HEAD), failure["errorMessage"])
        self.assertTrue(failure["errorMessage"].startswith(CATALOG["INPUT_VIEW_MISMATCH"].user_message))
        self.assertIn("COLOR_MISMATCH", failure["errorMessage"])
        self.assertEqual(provider.calls, 0)
        self.assertEqual(self.puts(), [])

    def test_matching_front_and_side_reach_the_provider_and_record_the_view_check(self):
        front = car_png(800, 600, (200, 200, 600, 440))
        side = car_png(1000, 600, (100, 230, 900, 440))
        self.state.jobs.append(self.use_views(front, side))
        self.run_worker(provider=CountingProvider(self.config()))
        self.assertEqual(self.failures(), [], self.failures() and self.failures()[0].body)
        view = self.completes()[0].body["metadata"]["viewCheck"]
        self.assertIs(view["passed"], True)
        self.assertEqual(view["failures"], [])


class SegmenterThroughLoopTests(TwoViewCase):
    def test_outdoor_photo_pair_is_cut_out_by_the_segmenter_and_judged(self):
        def outdoor(width, box):
            img = Image.new("RGB", (width, 600), (90, 160, 60))
            ImageDraw.Draw(img).rectangle(box, fill=(200, 40, 40))
            buf = io.BytesIO()
            img.save(buf, format="PNG")
            return buf.getvalue()

        boxes = {800: (200, 200, 600, 440), 1000: (100, 230, 900, 440)}

        def saliency(rgb):
            import numpy as np
            mask = np.zeros(rgb.shape[:2], dtype=np.float32)
            x0, y0, x1, y1 = boxes[rgb.shape[1]]
            mask[y0:y1, x0:x1] = 1.0
            return mask

        loads = []
        self.state.jobs.append(self.use_views(outdoor(800, boxes[800]), outdoor(1000, boxes[1000])))
        with mock.patch("seoulisland_worker.loop.make_saliency", side_effect=lambda mode: loads.append(mode) or saliency):
            config = self.config(photo_segmenter="auto")
            self.run_worker(provider=CountingProvider(config), config=config)
        self.assertEqual(loads, ["auto"])
        self.assertEqual(self.failures(), [], self.failures() and self.failures()[0].body)
        view = self.completes()[0].body["metadata"]["viewCheck"]
        self.assertEqual(view["segmenter"], "saliency")
        self.assertNotIn("skipped", view)

    def test_a_single_image_job_never_loads_the_segmenter(self):
        job = self.job_payload()
        job["inputs"] = job["inputs"][:1]
        self.state.jobs.append(job)
        with mock.patch("seoulisland_worker.loop.make_saliency") as loader:
            self.run_worker(provider=CountingProvider(self.config()))
        loader.assert_not_called()


class BuildIdThroughLoopTests(TwoViewCase):
    def test_same_inputs_twice_give_the_same_build_id_and_the_provider_gets_that_seed(self):
        front = car_png(800, 600, (200, 200, 600, 440))
        side = car_png(1000, 600, (100, 230, 900, 440))
        provider = SeedRecordingProvider(self.config())
        self.state.jobs.append(self.use_views(front, side))
        self.state.jobs.append(self.use_views(front, side))
        self.run_worker(provider=provider, max_jobs=2)
        first, second = (call.body["metadata"] for call in self.completes())
        self.assertEqual(first["buildId"], second["buildId"])
        self.assertEqual(first["seed"], second["seed"])
        self.assertEqual(provider.seeds, [first["seed"], first["seed"]])

        other = car_png(800, 600, (210, 200, 610, 440))
        self.state.jobs.append(self.use_views(other, side))
        self.run_worker(provider=provider)
        third = self.completes()[2].body["metadata"]
        self.assertNotEqual(third["buildId"], first["buildId"])


class SymmetryThroughLoopTests(TwoViewCase):
    def test_a_one_sided_model_body_is_a_quality_failure_and_falls_back_to_the_template(self):
        front = car_png(800, 600, (200, 200, 600, 440))
        side = car_png(1000, 600, (100, 230, 900, 440))
        self.state.jobs.append(self.use_views(front, side))
        self.run_worker(provider=OneSidedProvider(self.config()))
        # 비대칭은 '바닥에 맞추지 못했어요'(MESH_CONVENTION_VIOLATION) 실패가 아니라 모델 품질 실패: 템플릿 차로 대체
        self.assertEqual(self.failures(), [], self.failures() and self.failures()[0].body)
        metadata = self.completes()[0].body["metadata"]
        self.assertEqual(metadata["bodySource"], "template")
        self.assertIs(metadata["fallbackUsed"], True)
        self.assertEqual(metadata["fallbackReason"], "MODEL_QUALITY")
        self.assertIn("ASYMMETRIC", metadata["qualityGate"]["failures"])
        self.assertGreater(metadata["qualityGate"]["metrics"]["symmetryError"], 0.06)
        self.assertLessEqual(metadata["symmetryError"], 0.06, "the shipped (template) body is symmetric")


class BoundsThroughLoopTests(TwoViewCase):
    def test_a_model_body_too_tall_for_the_template_bounds_falls_back_instead_of_failing(self):
        # 1108 #3 현실 세트 c07(스마트 포투): heightM=2.828 > 2.8 로 OUTPUT_BOUNDS_INVALID 작업 실패였다
        front = car_png(800, 600, (200, 200, 600, 440))
        side = car_png(1000, 600, (100, 230, 900, 440))
        self.state.jobs.append(self.use_views(front, side))
        self.run_worker(provider=TallShortProvider(self.config()))
        self.assertEqual(self.failures(), [], self.failures() and self.failures()[0].body)
        metadata = self.completes()[0].body["metadata"]
        self.assertEqual(metadata["bodySource"], "template")
        self.assertIn("OUT_OF_BOUNDS", metadata["qualityGate"]["failures"])
        self.assertGreater(metadata["qualityGate"]["metrics"]["heightM"], 2.8)
        self.assertLessEqual(self.completes()[0].body["heightM"], 2.8)


if __name__ == "__main__":
    unittest.main()
