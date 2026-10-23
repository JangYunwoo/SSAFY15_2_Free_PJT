"""Stage 10: photo → Seoul Island designs (chassis hint, sticker fit, fallback)."""

from __future__ import annotations

import json
import unittest
from unittest import mock

import conftest  # noqa: F401
import numpy as np
from vehicle_image_fixtures import TARGET, contract, photo_bytes

from seoulisland_worker.vehicle_image import candidates as candidates_module
from seoulisland_worker.vehicle_image import design
from seoulisland_worker.vehicle_image.contract import shared_dir
from seoulisland_worker.vehicle_image.pipeline import analyze


def run(data: bytes, mime: str = "image/jpeg"):
    return analyze(data, mime, TARGET, contract())


def side_mask(length: int, height: int, *, roof: float = 0.8, frame=(400, 900)) -> np.ndarray:
    """A side-view silhouette: lower box + a cabin `roof` share of the length."""
    mask = np.zeros(frame, dtype=bool)
    top, left = 100, 50
    cabin = int(height * 0.4)
    mask[top + cabin:top + height, left:left + length] = True
    c0 = left + int(length * (1 - roof) / 2)
    mask[top:top + cabin, c0:c0 + int(length * roof)] = True
    return mask


class FitParityTests(unittest.TestCase):
    def test_same_answers_as_the_editor_and_the_server(self):
        """The 210 cases the frontend generated (fixtures/chassis-fit-cases.v1.json)."""
        cases = json.loads((shared_dir() / "fixtures" / "chassis-fit-cases.v1.json").read_text(encoding="utf-8"))["cases"]
        stock = contract().stock_decals
        checked = 0
        for case in cases:
            decal = case["decal"]
            item = stock[decal["ref"]["stockId"]]
            for cls, want in case["expect"].items():
                regions = design._sides()["classes"][cls]["regions"]  # v1 = 차종 박스 영역
                ratio = design._visible(decal, (int(item["width"]), int(item["height"])), regions)
                self.assertEqual(ratio, want["ratio"], (cls, decal))
                checked += 1
        self.assertEqual(checked, 210)

    def test_same_answers_on_every_real_car_model(self):
        """The real car model cases (fixtures/chassis-fit-cases.v2.json, 'runs' regions from the body GLBs)."""
        cases = json.loads((shared_dir() / "fixtures" / "chassis-fit-cases.v2.json").read_text(encoding="utf-8"))["cases"]
        stock, models = contract().stock_decals, design._sides()["models"]
        checked = 0
        for case in cases:
            decal = case["decal"]
            item = stock[decal["ref"]["stockId"]]
            for model, want in case["expect"].items():
                ratio = design._visible(decal, (int(item["width"]), int(item["height"])), models[model]["regions"])
                self.assertEqual(ratio, want["ratio"], (model, decal))
                checked += 1
        self.assertEqual(checked, 42 * len(models))


class ChassisHintTests(unittest.TestCase):
    def test_proportions_pick_a_chassis(self):
        self.assertEqual(design.chassis_hint(side_mask(330, 200)).guess, "KEI")      # 1.65
        self.assertEqual(design.chassis_hint(side_mask(430, 200, roof=0.8)).guess, "SUV")   # 2.15, long roof
        self.assertEqual(design.chassis_hint(side_mask(540, 200, roof=0.4)).guess, "SEDAN")  # 2.7
        self.assertEqual(design.chassis_hint(side_mask(700, 200, roof=0.35)).guess, "SPORTS")  # 3.5
        sure = design.chassis_hint(side_mask(700, 200, roof=0.35))
        self.assertEqual(sure.body_class, "SPORTS")
        self.assertGreaterEqual(sure.confidence, design.MIN_HINT_CONFIDENCE)

    def test_a_shaky_guess_uses_the_default_chassis_and_says_why(self):
        hint = design.chassis_hint(side_mask(482, 200, roof=0.4))  # 2.41: just past the SUV/SEDAN edge
        self.assertEqual(hint.body_class, "OPEN")
        self.assertEqual(hint.reason, "low-confidence")
        self.assertIn(hint.guess, ("SEDAN", "SUV"))
        self.assertEqual(hint.metrics()["bodyClassReason"], "low-confidence")
        empty = design.chassis_hint(np.zeros((10, 10), dtype=bool))
        self.assertEqual((empty.body_class, empty.reason), ("OPEN", "no-silhouette"))


class DesignTests(unittest.TestCase):
    def test_every_design_sticker_stays_visible_on_its_chassis(self):
        result = run(photo_bytes("photos/red-car.jpg"))
        stock = contract().stock_decals
        for item in result.candidates:
            if item["metrics"]["style"] in ("toy", "racing", "future"):
                cls = item["metrics"]["bodyClass"]
                for decal in item["customization"]["decals"]:
                    size = (int(stock[decal["ref"]["stockId"]]["width"]), int(stock[decal["ref"]["stockId"]]["height"]))
                    self.assertGreaterEqual(design.visible_ratio(decal, size, cls), design.min_visible(), (item["candidateId"], cls))
        # 어떤 차종으로 맞춰도 (힌트가 무엇이든) 스티커가 가리지 않는다
        for cls in design.CLASSES:
            hint = design.ChassisHint(cls, cls, 1.0, None, 2.0, 0.6)
            made = design.designs(_style(result), hint, stock, candidates_module._island_hex)
            self.assertEqual([d.design_id for d in made], ["toy", "racing", "future"])
            for d in made:
                self.assertTrue(d.decals, (d.design_id, cls))  # 자리를 찾아 스티커가 남는다
                for decal in d.decals:
                    size = (int(stock[decal["ref"]["stockId"]]["width"]), int(stock[decal["ref"]["stockId"]]["height"]))
                    self.assertGreaterEqual(design.visible_ratio(decal, size, cls), design.min_visible(), (d.design_id, cls))

    def test_output_matches_the_shared_fixture_the_editor_and_server_accept(self):
        """fixtures/photo-design-candidates.v1.json = what this worker makes now (same input · DESIGN_VERSION)."""
        fixture = json.loads((shared_dir() / "fixtures" / "photo-design-candidates.v1.json").read_text(encoding="utf-8"))
        self.assertEqual(fixture["designVersion"], design.DESIGN_VERSION)
        for case in fixture["cases"]:
            mime = "image/png" if case["file"].endswith(".png") else "image/jpeg"
            self.assertEqual(run(photo_bytes(case["file"]), mime).candidates, case["candidates"], case["file"])

    def test_same_photo_same_designs(self):
        first = run(photo_bytes("photos/green-on-orange.jpg"))
        second = run(photo_bytes("photos/green-on-orange.jpg"))
        self.assertEqual(json.dumps(first.candidates, sort_keys=True), json.dumps(second.candidates, sort_keys=True))

    def test_design_failure_falls_back_to_the_colour_analysis(self):
        with mock.patch.object(candidates_module, "designs", side_effect=RuntimeError("boom")):
            result = run(photo_bytes("photos/red-car.jpg"))
        self.assertEqual([item["candidateId"] for item in result.candidates], ["dominant"])
        self.assertEqual(result.candidates[0]["metrics"]["designFallback"], "RuntimeError")

    def test_designs_never_change_performance_or_copy_pixels(self):
        result = run(photo_bytes("photos/yellow-stripe.png"), "image/png")
        for item in result.candidates:
            document = item["customization"]
            self.assertNotIn("modelCode", document)  # 디자인은 성능 모델을 고르지 않는다
            self.assertTrue(all(d["ref"]["kind"] == "stock" for d in document["decals"]))


def _style(result):
    """Rebuild a Style-like object from the dominant candidate (designs only read colours · stripe)."""
    from seoulisland_worker.vehicle_image.color import hex_to_lab

    dominant = result.candidates[0]["customization"]

    class _S:
        body_lab = hex_to_lab(dominant["bodyColor"])
        secondary_lab = hex_to_lab(dominant["secondaryColor"])
        stripe = None

    return _S()


if __name__ == "__main__":
    unittest.main()
