"""Customization v1 schema-subset interpreter against the shared conformance cases."""

from __future__ import annotations

import copy
import json
import os
import unittest
from pathlib import Path
from unittest import mock

import conftest  # noqa: F401
from vehicle_image_fixtures import contract

from seoulisland_worker.vehicle_image import contract as contract_module
from seoulisland_worker.vehicle_image.schema import SchemaError, SubsetValidator


def _cases() -> list[dict]:
    path = contract().root / "fixtures" / "schema-cases.v1.json"
    return json.loads(path.read_text(encoding="utf-8"))["cases"]


class ConformanceTests(unittest.TestCase):
    def test_all_46_shared_cases_get_the_same_verdict(self):
        cases = _cases()
        self.assertEqual(len(cases), 46)
        validator = SubsetValidator(contract().schema)
        for case in cases:
            with self.subTest(case["name"]):
                violation = validator.first_error(case["data"])
                self.assertEqual(violation is None, case["valid"], str(violation))
                if not case["valid"] and case.get("errorPath") is not None:
                    self.assertTrue(
                        violation.path.startswith(case["errorPath"]),
                        f"{violation.path!r} does not start with {case['errorPath']!r}",
                    )

    def test_dollar_anchor_does_not_accept_a_trailing_newline(self):
        validator = SubsetValidator(contract().schema)
        document = copy.deepcopy(_cases()[0]["data"])
        document["bodyColor"] = "#C61E32\n"
        self.assertEqual(validator.first_error(document).path, "/bodyColor")

    def test_booleans_are_not_numbers_and_integral_floats_are_integers(self):
        validator = SubsetValidator(contract().schema)
        document = copy.deepcopy(_cases()[0]["data"])
        document["templateVersion"] = 1.0
        self.assertIsNone(validator.first_error(document))
        document["decals"][0]["opacity"] = True
        self.assertEqual(validator.first_error(document).path, "/decals/0/opacity")

    def test_keywords_outside_the_subset_are_refused_not_ignored(self):
        with self.assertRaises(SchemaError):
            SubsetValidator({"type": "string", "minLength": 1})


class ContractLocationTests(unittest.TestCase):
    def test_default_location_is_the_repository_shared_dir(self):
        root = contract().root
        self.assertEqual(root.name, "vehicle-customization")
        self.assertTrue((root / "contract.v1.json").is_file())

    def test_environment_override_and_missing_directory(self):
        with mock.patch.dict(os.environ, {contract_module.SHARED_DIR_ENV: str(contract().root)}):
            self.assertEqual(contract_module.shared_dir(), Path(str(contract().root)))
        with self.assertRaises(contract_module.ContractUnavailable):
            contract_module.load_contract(Path(__file__).parent / "no-such-contract-dir")

    def test_limits_come_from_the_contract_and_the_claim_narrows_them(self):
        limits = contract().photo_limits
        self.assertEqual(limits.max_bytes, 10 * 1024 * 1024)
        self.assertEqual((limits.min_side_px, limits.max_pixels, limits.working_long_side_px), (256, 40_000_000, 512))
        self.assertEqual(limits.mime_types, ("image/jpeg", "image/png", "image/webp"))
        merged = limits.merged({"maxBytes": 1000, "minSidePx": True, "maxPixels": "x"})
        self.assertEqual((merged.max_bytes, merged.min_side_px, merged.max_pixels), (1000, 256, 40_000_000))


if __name__ == "__main__":
    unittest.main()
