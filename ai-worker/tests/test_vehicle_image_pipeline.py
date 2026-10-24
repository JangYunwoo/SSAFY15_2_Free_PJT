"""Photo analysis pipeline: golden photo cases, input checks, quality, segmentation, colour, candidates."""

from __future__ import annotations

import hashlib
import io
import json
import random
import subprocess
import sys
import unittest

import conftest  # noqa: F401
import numpy as np
from PIL import Image, ImageDraw
from vehicle_image_fixtures import (
    TARGET,
    VEHICLE_ASSET_ID,
    contract,
    declared_mime,
    encode,
    photo_bytes,
    photo_cases,
    scene_bytes,
)

from seoulisland_worker.vehicle_image.candidates import CandidateInvalid, JobTarget, validate_candidates
from seoulisland_worker.vehicle_image.color import delta_e, hex_to_lab
from seoulisland_worker.vehicle_image.design import DESIGN_VERSION
from seoulisland_worker.vehicle_image.errors import AnalysisFailure
from seoulisland_worker.vehicle_image.intake import load_photo
from seoulisland_worker.vehicle_image.pipeline import STAGES, analyze
from seoulisland_worker.vehicle_image.schema import SubsetValidator


def run(data: bytes, mime: str = "image/jpeg", **kwargs):
    return analyze(data, mime, TARGET, contract(), **kwargs)


def failure(data: bytes, mime: str = "image/jpeg", **kwargs) -> AnalysisFailure:
    try:
        run(data, mime, **kwargs)
    except AnalysisFailure as error:
        return error
    raise AssertionError("analysis unexpectedly succeeded")


def body(result) -> str:
    return result.candidates[0]["customization"]["bodyColor"]


def de(left: str, right: str) -> float:
    return delta_e(hex_to_lab(left), hex_to_lab(right))


class GoldenPhotoCaseTests(unittest.TestCase):
    """Every case in `photo-cases.v1.json`, with its own ΔE tolerance and codes."""

    def test_every_golden_case(self):
        cases = photo_cases()
        self.assertGreaterEqual(len(cases), 15)
        for case in cases:
            expect = case["expect"]
            with self.subTest(case["file"]):
                data = photo_bytes(case["file"])
                mime = declared_mime(case)
                if expect["status"] == "COMPLETED":
                    result = run(data, mime)
                    got = body(result)
                    self.assertLessEqual(de(got, expect["bodyColor"]), expect["maxDeltaE"], got)
                    for forbidden in expect.get("notBodyColor", []):
                        self.assertGreater(de(got, forbidden), expect["maxDeltaE"], f"{got} ~ {forbidden}")
                    if "pattern" in expect:
                        decal_ids = {decal["ref"]["stockId"] for item in result.candidates
                                     if item["metrics"]["style"] == "analysis"
                                     for decal in item["customization"]["decals"]}
                        self.assertEqual(decal_ids, {expect["pattern"]})
                    if "secondaryColor" in expect:
                        pattern = next(item for item in result.candidates if item["candidateId"] == "pattern")
                        self.assertLessEqual(
                            de(pattern["customization"]["secondaryColor"], expect["secondaryColor"]),
                            expect["secondaryMaxDeltaE"],
                        )
                    if expect.get("exifOrientationApplied"):
                        self.assertTrue(result.analysis["input"]["exifTransposed"])
                        self.assertGreater(result.working.image.width, result.working.image.height)
                    if expect.get("gpsRemoved"):
                        self.assertEqual(len(result.working.image.getexif()), 0)
                else:
                    error = failure(data, mime)
                    self.assertEqual(error.code, expect["errorCode"])
                    self.assertFalse(error.retryable)
                    if "reason" in expect:
                        self.assertEqual(error.reason, expect["reason"])


class InputTests(unittest.TestCase):
    def test_jpg_png_and_webp_are_accepted(self):
        for file, mime in (("photos/red-car.jpg", "image/jpeg"), ("photos/red-car.png", "image/png"),
                           ("photos/red-car.webp", "image/webp")):
            with self.subTest(file):
                self.assertLessEqual(de(body(run(photo_bytes(file), mime)), "#C61E32"), 12)

    def test_declared_mime_must_match_the_bytes(self):
        error = failure(photo_bytes("photos/red-car.png"), "image/jpeg")
        self.assertEqual((error.code, error.reason), ("UNSUPPORTED_IMAGE", "mime-mismatch"))
        error = failure(photo_bytes("photos/red-car.jpg"), "image/webp")
        self.assertEqual((error.code, error.reason), ("UNSUPPORTED_IMAGE", "mime-mismatch"))

    def test_other_formats_are_refused(self):
        gif = encode(Image.new("RGB", (400, 300), (200, 30, 50)), "GIF")
        self.assertEqual(failure(gif, "image/gif").reason, "unsupported-format")
        self.assertEqual(failure(gif, "image/png").reason, "unsupported-format")

    def test_file_size_limit(self):
        data = photo_bytes("photos/red-car.jpg")
        limits = contract().photo_limits.merged({"maxBytes": len(data) - 1})
        self.assertEqual(failure(data, limits=limits).reason, "too-large")
        self.assertEqual(contract().photo_limits.max_bytes, 10 * 1024 * 1024)

    def test_minimum_resolution(self):
        error = failure(photo_bytes("photos/tiny.png"), "image/png")
        self.assertEqual((error.code, error.reason), ("UNSUPPORTED_IMAGE", "too-small"))
        narrow = encode(Image.new("RGB", (1000, 255), (120, 120, 120)), "PNG")
        self.assertEqual(failure(narrow, "image/png").reason, "too-small")

    def test_pixel_limit_is_checked_before_decoding(self):
        limits = contract().photo_limits.merged({"maxPixels": 960 * 640 - 1})
        self.assertEqual(failure(photo_bytes("photos/red-car.jpg"), limits=limits).reason, "too-many-pixels")

    def test_corrupt_and_truncated_files(self):
        self.assertEqual(failure(photo_bytes("photos/truncated.jpg")).reason, "corrupt")
        self.assertEqual(failure(b"").reason, "corrupt")
        garbage = b"\xff\xd8" + bytes(random.Random(3).getrandbits(8) for _ in range(5000))
        self.assertEqual(failure(garbage).reason, "corrupt")

    def test_checksum_must_match_the_claim(self):
        data = photo_bytes("photos/red-car.jpg")
        run(data, expected_checksum=hashlib.sha256(data).hexdigest())
        run(data, expected_checksum="sha256:" + hashlib.sha256(data).hexdigest().upper())
        error = failure(data, expected_checksum="0" * 64)
        self.assertEqual((error.code, error.reason, error.retryable), ("UNSUPPORTED_IMAGE", "checksum-mismatch", False))


class ExifTests(unittest.TestCase):
    def test_orientation_is_applied_to_the_pixels(self):
        data = photo_bytes("photos/exif-rotated.jpg")
        with Image.open(io.BytesIO(data)) as raw:
            self.assertLess(raw.width, raw.height)  # stored sideways
        working = load_photo(data, "image/jpeg", contract().photo_limits)
        self.assertTrue(working.metadata["exifTransposed"])
        self.assertEqual(working.image.size, (512, 341))
        upright = load_photo(photo_bytes("photos/red-car.jpg"), "image/jpeg", contract().photo_limits)
        self.assertFalse(upright.metadata["exifTransposed"])
        # Same scene as red-car (different noise seed): the car sits in the same place.
        diff = np.abs(working.rgb.astype(int) - upright.rgb.astype(int)).mean()
        self.assertLess(diff, 6.0)

    def test_exif_and_gps_are_stripped_from_the_working_image(self):
        data = photo_bytes("photos/exif-rotated.jpg")
        with Image.open(io.BytesIO(data)) as raw:
            self.assertIn(0x8825, raw.getexif())  # GPSInfo really is in the upload
        working = load_photo(data, "image/jpeg", contract().photo_limits)
        self.assertEqual(len(working.image.getexif()), 0)
        self.assertEqual(working.image.info, {})
        self.assertTrue(working.metadata["metadataStripped"])
        for fmt in ("JPEG", "PNG"):
            with Image.open(io.BytesIO(encode(working.image, fmt))) as derived:
                self.assertEqual(len(derived.getexif()), 0, fmt)
        result = run(data)
        dumped = json.dumps({"candidates": result.candidates, "analysis": result.analysis})
        for leak in ("GPS", "FixtureCam", "126.", "37.0"):
            self.assertNotIn(leak, dumped)


class QualityTests(unittest.TestCase):
    def test_dark_photo(self):
        error = failure(photo_bytes("photos/dark.jpg"))
        self.assertEqual((error.code, error.reason, error.retryable), ("IMAGE_QUALITY_TOO_LOW", "dark", False))
        self.assertIn("어두", error.message())

    def test_blurry_photo(self):
        error = failure(photo_bytes("photos/blurry.jpg"))
        self.assertEqual((error.code, error.reason), ("IMAGE_QUALITY_TOO_LOW", "blur"))

    def test_overexposed_photo(self):
        image = Image.new("RGB", (960, 640), (250, 250, 250))
        ImageDraw.Draw(image).rectangle([300, 300, 600, 400], fill=(255, 240, 240))
        error = failure(encode(image), "image/png")
        self.assertEqual((error.code, error.reason), ("IMAGE_QUALITY_TOO_LOW", "overexposed"))


class ForegroundTests(unittest.TestCase):
    def test_empty_scene(self):
        self.assertEqual(failure(photo_bytes("photos/empty.jpg")).code, "NO_VEHICLE_FOUND")

    def test_vehicle_too_small(self):
        self.assertEqual(failure(photo_bytes("photos/small-car.jpg")).code, "VEHICLE_TOO_SMALL")

    def test_multiple_foreground_objects(self):
        self.assertEqual(failure(photo_bytes("photos/two-cars.jpg")).code, "MULTIPLE_VEHICLES")

    def test_low_confidence_fails_instead_of_guessing(self):
        image = Image.new("RGB", (960, 640), (150, 190, 230))
        draw = ImageDraw.Draw(image)
        rnd = random.Random(5)
        for y in range(200, 460, 10):
            for x in range(200, 760, 10):
                draw.rectangle([x, y, x + 9, y + 9], fill=tuple(rnd.randint(0, 255) for _ in range(3)))
        error = failure(encode(image), "image/png")
        self.assertEqual((error.code, error.reason, error.retryable), ("NO_VEHICLE_FOUND", "low-confidence", False))

    def test_transparent_cutout_uses_alpha_as_the_background(self):
        image = Image.new("RGBA", (800, 500), (0, 0, 0, 0))
        draw = ImageDraw.Draw(image)
        draw.rounded_rectangle([100, 150, 700, 380], 40, fill=(40, 90, 200, 255))
        draw.ellipse([150, 320, 280, 450], fill=(20, 20, 20, 255))
        draw.ellipse([520, 320, 650, 450], fill=(20, 20, 20, 255))
        self.assertLessEqual(de(body(run(encode(image), "image/png")), "#285AC8"), 6)

    def test_fully_transparent_image(self):
        image = Image.new("RGBA", (400, 300), (255, 0, 0, 0))
        self.assertEqual(failure(encode(image), "image/png").code, "NO_VEHICLE_FOUND")


class ColourTests(unittest.TestCase):
    def test_background_is_not_chosen_as_the_body_colour(self):
        result = run(photo_bytes("photos/green-on-orange.jpg"))
        self.assertGreater(de(body(result), "#F57814"), 40)
        self.assertLessEqual(de(body(result), "#28964A"), 14)

    def test_highlight_and_shadow_do_not_pull_the_colour(self):
        result = run(photo_bytes("photos/blue-highlight-shadow.jpg"))
        self.assertLessEqual(de(body(result), "#285AC8"), 6)
        self.assertGreater(de(body(result), "#FFFFFF"), 40)
        self.assertGreater(de(body(result), "#0A0E1E"), 30)

    def test_achromatic_paint_still_wins(self):
        for paint in ((240, 240, 240), (25, 25, 28), (170, 172, 178)):
            with self.subTest(paint):
                want = "#" + "".join(f"{c:02X}" for c in paint)
                self.assertLessEqual(de(body(run(scene_bytes(paint))), want), 6)

    def test_finish_is_estimated_from_highlights(self):
        self.assertEqual(run(photo_bytes("photos/red-car.png"), "image/png").candidates[0]["customization"]["finish"],
                         "glossy")
        matte = run(scene_bytes((40, 150, 70), highlight=False))
        self.assertEqual(matte.candidates[0]["customization"]["finish"], "matte")

    def test_no_stripe_without_a_pattern(self):
        for file in ("photos/red-car.jpg", "photos/blue-highlight-shadow.jpg", "photos/green-on-orange.jpg"):
            with self.subTest(file):
                result = run(photo_bytes(file))
                analysis = [item for item in result.candidates if item["metrics"]["style"] == "analysis"]
                self.assertEqual([item["customization"]["decals"] for item in analysis], [[]] * len(analysis))
                self.assertEqual(result.analysis["style"]["pattern"], "none")


class CandidateTests(unittest.TestCase):
    def setUp(self) -> None:
        self.stripe = run(photo_bytes("photos/yellow-stripe.png"), "image/png")
        self.plain = run(photo_bytes("photos/red-car.jpg"))

    def test_candidate_ids_labels_and_order(self):
        self.assertEqual([item["candidateId"] for item in self.plain.candidates],
                         ["dominant", "toy", "racing", "future"])
        self.assertEqual([item["candidateId"] for item in self.stripe.candidates],
                         ["dominant", "pattern", "toy", "racing", "future"])
        self.assertEqual([item["label"] for item in self.plain.candidates[1:]], ["서울 장난감", "레이싱", "미래형"])
        self.assertEqual(self.plain.candidates[0]["label"], "대표색")
        for item in self.stripe.candidates:
            self.assertTrue(any("가" <= char <= "힣" for char in item["label"]), item["label"])

    def test_every_candidate_is_a_valid_image_customization(self):
        validator = SubsetValidator(contract().schema)
        for result in (self.stripe, self.plain):
            self.assertLessEqual(len(result.candidates), contract().max_candidates)
            for item in result.candidates:
                document = item["customization"]
                self.assertIsNone(validator.first_error(document), item["candidateId"])
                self.assertEqual(document["source"], "image")
                self.assertEqual(document["vehicleAssetId"], VEHICLE_ASSET_ID)
                self.assertEqual((document["templateCode"], document["templateVersion"]), ("seoul-car", 1))
                self.assertTrue({"bodyLab", "coverage", "confidence", "style", "bodyClass", "bodyClassConfidence"} <= set(item["metrics"]))
                self.assertLessEqual(delta_e(np.array(item["metrics"]["bodyLab"]), hex_to_lab(document["bodyColor"])), 0.1)
                self.assertTrue(0 < item["metrics"]["coverage"] <= 1)
                self.assertTrue(0 <= item["metrics"]["confidence"] <= 1)

    def test_the_stripe_is_one_stock_decal_on_one_candidate(self):
        with_decals = [item for item in self.stripe.candidates
                       if item["customization"]["decals"] and item["metrics"]["style"] == "analysis"]
        self.assertEqual([item["candidateId"] for item in with_decals], ["pattern"])
        decals = with_decals[0]["customization"]["decals"]
        self.assertEqual({decal["side"] for decal in decals}, {"left", "right"})
        stock = contract().stock_decals["stripe-01"]
        self.assertEqual(stock["tint"], "secondary")
        panel = contract().template["regions"]["bodyPanel"]
        for decal in decals:
            self.assertEqual(decal["ref"], {"kind": "stock", "stockId": "stripe-01"})
            self.assertEqual((decal["rotation"], decal["flipX"], decal["opacity"]), (0, False, 1.0))
            half_w = decal["scale"] * 1024 / 2
            half_h = half_w * stock["height"] / stock["width"]
            self.assertGreaterEqual(decal["x"] * 1024 - half_w, panel["x0"] - 1e-6)
            self.assertLessEqual(decal["x"] * 1024 + half_w, panel["x1"] + 1e-6)
            self.assertGreaterEqual(decal["y"] * 512 - half_h, panel["y0"] - 1e-6)
            self.assertLessEqual(decal["y"] * 512 + half_h, panel["y1"] + 1e-6)

    def test_seoul_island_designs(self):
        by_id = {item["candidateId"]: item for item in self.plain.candidates}
        doc = {key: value["customization"] for key, value in by_id.items()}
        lab = {key: hex_to_lab(value["bodyColor"]) for key, value in doc.items()}
        chroma = {key: float(np.hypot(value[1], value[2])) for key, value in lab.items()}
        from seoulisland_worker.palette import PALETTE_HEX
        # 서울 장난감: 섬 팔레트 · 무광 · 귀여운 스티커
        self.assertEqual(doc["toy"]["finish"], "matte")
        self.assertTrue(doc["toy"]["bodyColor"].lower() in PALETTE_HEX or chroma["toy"] <= chroma["dominant"] + 1)
        self.assertTrue({d["ref"]["stockId"] for d in doc["toy"]["decals"]} <= {"paw-01", "heart-01"})
        # 레이싱: 더 선명 · 유광 · 레이스 줄무늬 (보조색으로 칠해짐)
        self.assertEqual(doc["racing"]["finish"], "glossy")
        self.assertGreater(chroma["racing"], chroma["dominant"])
        self.assertEqual({d["ref"]["stockId"] for d in doc["racing"]["decals"]}, {"stripe-01"})
        # 미래형: 밝고 옅은 차체 · 메탈릭 · 번개
        self.assertEqual(doc["future"]["finish"], "metallic")
        self.assertGreater(lab["future"][0], lab["dominant"][0])
        self.assertLess(chroma["future"], chroma["dominant"])
        for key in ("toy", "racing", "future"):
            self.assertEqual(by_id[key]["metrics"]["style"], key)
            self.assertEqual(by_id[key]["metrics"]["designVersion"], DESIGN_VERSION)
            self.assertTrue(all(d["ref"]["kind"] == "stock" for d in doc[key]["decals"]), "only stock stickers")
            self.assertEqual({d["side"] for d in doc[key]["decals"]}, {"left", "right"})

    def test_runs_are_deterministic(self):
        for file, mime in (("photos/yellow-stripe.png", "image/png"), ("photos/blue-highlight-shadow.jpg", "image/jpeg")):
            with self.subTest(file):
                first = run(photo_bytes(file), mime)
                second = run(photo_bytes(file), mime)
                self.assertEqual(json.dumps(first.candidates, sort_keys=True), json.dumps(second.candidates, sort_keys=True))
                self.assertEqual(json.dumps(first.analysis, sort_keys=True), json.dumps(second.analysis, sort_keys=True))

    def test_stages_are_reported_in_contract_order(self):
        seen: list[str] = []
        run(photo_bytes("photos/red-car.jpg"), on_stage=seen.append)
        self.assertEqual(seen, list(STAGES))
        self.assertEqual(list(STAGES), list(contract().heartbeat_statuses))

    def test_a_candidate_that_breaks_the_contract_is_never_returned(self):
        bad_target = JobTarget(VEHICLE_ASSET_ID.upper(), "seoul-car", 1)
        with self.assertRaises(CandidateInvalid):
            analyze(photo_bytes("photos/red-car.jpg"), "image/jpeg", bad_target, contract())
        candidates = json.loads(json.dumps(self.plain.candidates))
        candidates[0]["customization"]["decals"] = [{
            "ref": {"kind": "upload", "fileId": VEHICLE_ASSET_ID}, "side": "left", "x": 0.5, "y": 0.5,
            "scale": 0.3, "rotation": 0, "flipX": False, "opacity": 1.0,
        }]
        with self.assertRaises(CandidateInvalid):
            validate_candidates(candidates, TARGET, contract())
        with self.assertRaises(CandidateInvalid):
            validate_candidates(self.plain.candidates * 2, TARGET, contract())


class IsolationTests(unittest.TestCase):
    def test_analysis_imports_no_gpu_or_mesh_stack(self):
        code = (
            "import sys; import seoulisland_worker.vehicle_image.runner; "
            "bad = [m for m in ('torch', 'trimesh', 'hy3dgen', 'seoulisland_worker.providers.hunyuan') if m in sys.modules]; "
            "print(','.join(bad)); sys.exit(1 if bad else 0)"
        )
        completed = subprocess.run([sys.executable, "-c", code], cwd=str(conftest.ROOT),
                                   capture_output=True, text=True, timeout=120)
        self.assertEqual(completed.returncode, 0, completed.stdout + completed.stderr)


if __name__ == "__main__":
    unittest.main()
