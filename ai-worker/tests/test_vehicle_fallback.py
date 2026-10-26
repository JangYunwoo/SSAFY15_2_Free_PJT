"""Whole-loop contract for the hybrid car: quality gate, template fallback, colour, GLB contract."""

from __future__ import annotations

import hashlib
import io
import json
import struct
from unittest import mock

import conftest  # noqa: F401  (puts the worker package on sys.path)
import numpy as np
import trimesh
from PIL import Image

import drawing_fixtures as fx
from seoulisland_worker.drawing import read_drawing
from seoulisland_worker.glb_check import inspect_glb
from seoulisland_worker.palette import linear_to_srgb
from seoulisland_worker.providers import GeneratedMesh
from seoulisland_worker.vehicle_template import build_template_car
from test_loop_contract import TARGET_LENGTH, CountingProvider, LoopContractCase, ShapeProvider


def png(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def glb_parts(glb: bytes) -> tuple[dict, bytes]:
    json_length = struct.unpack_from("<I", glb, 12)[0]
    return json.loads(glb[20:20 + json_length]), glb[20 + json_length + 8:]


def glb_colours(glb: bytes) -> np.ndarray | None:
    tree, binary = glb_parts(glb)
    index = tree["meshes"][0]["primitives"][0]["attributes"].get("COLOR_0")
    if index is None:
        return None
    accessor = tree["accessors"][index]
    view = tree["bufferViews"][accessor["bufferView"]]
    return np.frombuffer(binary, dtype="<f4", count=accessor["count"] * 3,
                         offset=view.get("byteOffset", 0)).reshape(-1, 3)


def hexes(linear: np.ndarray) -> set[str]:
    srgb = np.rint(linear_to_srgb(np.asarray(linear, dtype=np.float64)) * 255).astype(int)
    return {"#" + "".join(f"{c:02x}" for c in row) for row in np.unique(srgb, axis=0)}


class HybridCase(LoopContractCase):
    """A garage job: one FRONT drawing, colour on (the production default)."""

    def setUp(self) -> None:
        super().setUp()
        self.use_drawing(fx.solid_red_car())

    def use_drawing(self, image: Image.Image) -> None:
        self.front = png(image)
        self.state.inputs["/objects/inputs/front.png"] = self.front

    def config(self, **overrides):
        return super().config(**{"include_color": True, **overrides})

    def single_view_job(self) -> dict:
        job = self.job_payload()
        job["inputs"] = job["inputs"][:1]
        job["inputs"][0]["sizeBytes"] = len(self.front)
        job["inputs"][0]["checksum"] = hashlib.sha256(self.front).hexdigest()
        return job

    def run_single(self, provider=None, **config) -> dict:
        self.state.jobs.append(self.single_view_job())
        self.run_worker(provider=provider, config=self.config(**config))
        self.assertEqual(self.failures(), [], self.failures() and self.failures()[0].body)
        return self.completes()[0].body["metadata"]

    @property
    def glb(self) -> bytes:
        return self.state.uploads["/objects/models/model.glb"]

    @property
    def thumbnail(self) -> np.ndarray:
        return np.asarray(Image.open(io.BytesIO(self.state.uploads["/objects/thumbs/thumb.png"])).convert("RGBA"))

    def assert_contract(self, body: str) -> None:
        tree, _ = glb_parts(self.glb)
        extras = tree["scenes"][tree.get("scene", 0)]["extras"]["seoulislandVehicle"]
        expected = {"contract": "seoulisland-vehicle-v3", "wheels": "embedded", "body": body}
        # Only the template car knows its parts, so only it declares a paint mask.
        if body == "template":
            expected["appearance"] = {"version": 1, "primaryPaint": {"kind": "vertex-weight-v1", "attribute": "_SI_PAINT_0"}}
        # A model body's wheels are fused into it, so it declares where they are (template bodies carry default wheels).
        mask = extras.pop("wheelMask", None)
        self.assertEqual(extras, expected)
        attributes = tree["meshes"][0]["primitives"][0]["attributes"]
        if body == "model":
            self.assertIsNotNone(mask)
            self.assertEqual("_SI_WHEEL_0" in attributes, mask["ok"])
            if mask["ok"]:
                self.assertEqual(len(mask["axles"]), 2)
                self.assertGreater(mask["axles"][0]["z"], 0, "front axle first (+z is the front)")
        else:
            self.assertIsNone(mask)
            self.assertNotIn("_SI_WHEEL_0", attributes)
        self.assertEqual(inspect_glb(self.glb).primary_paint, "vertex-weight-v1" if body == "template" else "unsupported")
        self.assertEqual("_SI_PAINT_0" in tree["meshes"][0]["primitives"][0]["attributes"], body == "template")

    def red_share(self) -> float:
        image = self.thumbnail
        car = image[image[:, :, 3] == 255].astype(int)
        return float(((car[:, 0] - car[:, 1] > 60) & (car[:, 0] - car[:, 2] > 60)).mean())


class BlobProvider:
    """A free-form "model" result that melted into a blob (no wheels, no profile)."""

    name = "blob"

    def load(self) -> None:
        pass

    def generate(self, views, params) -> GeneratedMesh:
        blob = trimesh.creation.icosphere(subdivisions=4)
        blob.apply_scale((0.9, 0.75, 2.15))
        grey = np.full((len(blob.vertices), 3), 0.5, dtype=np.float32)
        return GeneratedMesh(mesh=blob, metadata={"provider": self.name, "colorMode": "photo-projection",
                                                  "colorCoverage": 0.4}, vertex_colors=grey)


class TemplateDesignTests(HybridCase):
    def test_fake_provider_ships_the_drawing_on_a_template_car(self):
        metadata = self.run_single()
        self.assertEqual(metadata["provider"], "fake")
        self.assertEqual(metadata["bodySource"], "template")
        self.assertIs(metadata["fallbackUsed"], False)
        self.assertEqual(metadata["colorMode"], "template-design")
        self.assertEqual(metadata["drawingMainColor"], "#ff6b6b")
        self.assertIn("#ff6b6b", metadata["paletteColors"])
        self.assertIs(metadata["glbVertexColors"], True)
        self.assertEqual(metadata["templateWheelCount"], 4)
        colours = glb_colours(self.glb)
        self.assertIsNotNone(colours)
        self.assertIn("#ff6b6b", hexes(colours))
        self.assert_contract("template")
        self.assertGreater(self.red_share(), 0.25)   # the thumbnail is the red car, not a grey mould

    def test_white_outline_drawing_keeps_its_white_body(self):
        self.use_drawing(fx.outline_white_car())
        metadata = self.run_single()
        self.assertEqual(metadata["drawingMainColor"], "#ffffff")
        self.assertEqual(metadata["paletteColors"][0], "#ffffff")
        self.assertIn("#2b2b33", metadata["paletteColors"])   # the outline survives

    def test_colour_off_is_the_only_grey_path_and_says_so(self):
        metadata = self.run_single(include_color=False)
        self.assertEqual(metadata["colorMode"], "disabled")
        self.assertIsNone(glb_colours(self.glb))
        self.assertIs(metadata["glbVertexColors"], False)
        self.assert_contract("template")
        self.assertEqual(self.red_share(), 0.0)

    def test_glb_conventions_hold(self):
        self.run_single()
        body = self.completes()[0].body
        self.assertAlmostEqual(body["lengthM"], TARGET_LENGTH, places=4)
        tree, _ = glb_parts(self.glb)
        position = tree["accessors"][tree["meshes"][0]["primitives"][0]["attributes"]["POSITION"]]
        self.assertAlmostEqual(position["min"][1], 0.0, places=4)
        self.assertAlmostEqual(position["min"][0] + position["max"][0], 0.0, places=3)
        self.assertAlmostEqual(position["min"][2] + position["max"][2], 0.0, places=3)


class QualityFallbackTests(HybridCase):
    def test_a_melted_model_falls_back_to_the_template_in_the_drawings_design(self):
        metadata = self.run_single(provider=BlobProvider())
        self.assertEqual(metadata["provider"], "blob")
        self.assertIs(metadata["fallbackUsed"], True)
        self.assertEqual(metadata["fallbackReason"], "MODEL_QUALITY")
        self.assertEqual(metadata["fallbackDesign"], "drawing")
        self.assertEqual(metadata["bodySource"], "template")
        self.assertIs(metadata["qualityGate"]["passed"], False)
        self.assertIn("NO_WHEELS", metadata["qualityGate"]["failures"])
        self.assertEqual(metadata["colorMode"], "template-design")
        self.assertNotIn("colorCoverage", metadata)     # belongs to the rejected mesh
        self.assertIn("#ff6b6b", metadata["paletteColors"])
        self.assert_contract("template")
        self.assertGreater(self.red_share(), 0.25)

    def test_a_good_model_is_kept_and_painted_its_main_colour_when_it_has_none(self):
        car = build_template_car(read_drawing(fx.solid_red_car()), design=False).mesh
        with self.assertLogs("seoulisland_worker", level="WARNING") as logs:
            metadata = self.run_single(provider=ShapeProvider(car))
        self.assertEqual(metadata["bodySource"], "model")
        self.assertIs(metadata["fallbackUsed"], False)
        self.assertIs(metadata["qualityGate"]["passed"], True)
        self.assertEqual(metadata["colorMode"], "main-color")
        self.assertEqual(metadata["colorFallbackReason"], "provider returned no colours")
        self.assertEqual(hexes(glb_colours(self.glb)), {"#ff6b6b"})
        self.assertTrue(any("painting the main colour" in line for line in logs.output))
        self.assert_contract("model")

    def test_non_finite_or_empty_model_output_falls_back(self):
        broken = trimesh.creation.icosphere(subdivisions=3)
        broken.vertices[0] = np.nan
        empty = trimesh.Trimesh(vertices=np.zeros((0, 3)), faces=np.zeros((0, 3), dtype=np.int64), process=False)
        for mesh, code in ((broken, "NON_FINITE"), (empty, "EMPTY")):
            with self.subTest(code=code):
                self.state.calls.clear()
                self.state.uploads.clear()
                metadata = self.run_single(provider=ShapeProvider(mesh))
                self.assertEqual(metadata["qualityGate"]["failures"], [code])
                self.assertIs(metadata["fallbackUsed"], True)

    def test_the_gate_compares_in_the_providers_orientation(self):
        # Hunyuan decided the drawing faces right and built the mesh mirrored;
        # the gate must mirror the drawing too instead of rejecting a good car.
        car = build_template_car(read_drawing(fx.solid_red_car()), design=False).mesh
        mirrored = car.copy()
        mirrored.apply_transform(np.diag([1.0, 1.0, -1.0, 1.0]))
        mirrored.invert()

        class Right(ShapeProvider):
            def generate(self, views, params):
                generated = super().generate(views, params)
                generated.metadata["drawingFront"] = "left"
                return generated

        # The loop mirrors the right-facing drawing; the provider said it did
        # not ("left"), so its mesh faces the other way and the gate follows it.
        self.use_drawing(fx.right_facing(fx.solid_red_car()))
        metadata = self.run_single(provider=Right(mirrored))
        self.assertIs(metadata["qualityGate"]["passed"], True, metadata["qualityGate"])
        self.assertGreater(metadata["qualityGate"]["metrics"]["silhouetteIoU"], 0.8)

    def test_template_that_cannot_be_built_fails_with_its_own_code(self):
        self.state.jobs.append(self.single_view_job())
        with mock.patch("seoulisland_worker.loop.build_template_car", side_effect=RuntimeError("boom")):
            self.run_worker(provider=BlobProvider(), config=self.config())
        failure = self.failures()[0].body
        self.assertEqual(failure["errorCode"], "VEHICLE_TEMPLATE_FAILED")
        self.assertIs(failure["retryable"], False)
        self.assertTrue(failure["errorMessage"].startswith("기본 차 모양에 그림을 입히지 못했어요"))
        self.assertEqual(self.puts(), [])


class DrawingInputTests(HybridCase):
    def test_an_empty_board_fails_before_the_gpu_with_a_player_message(self):
        self.use_drawing(Image.new("RGB", (fx.W, fx.H), (255, 255, 255)))
        self.state.jobs.append(self.single_view_job())
        provider = CountingProvider(self.config())
        self.run_worker(provider=provider)
        failure = self.failures()[0].body
        self.assertEqual(failure["errorCode"], "INPUT_DRAWING_EMPTY")
        self.assertIs(failure["retryable"], False)
        self.assertTrue(failure["errorMessage"].startswith("그림에서 자동차를 찾지 못했어요"))
        self.assertEqual(provider.calls, 0)
        self.assertEqual(self.puts(), [])

    def test_no_pixels_or_urls_in_the_metadata(self):
        metadata = self.run_single()
        text = json.dumps(metadata)
        self.assertNotIn("X-Amz-Signature", text)
        self.assertLess(len(text), 20000)
        for key in ("drawingCutout", "drawingInkShare", "drawingMainColor", "drawingFront"):
            self.assertIn(key, metadata)
