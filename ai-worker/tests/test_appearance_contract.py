"""Cross-runtime conformance tests for AppearanceRecipe v1."""

from __future__ import annotations

import hashlib
import json
import unittest

import conftest  # noqa: F401

from seoulisland_worker.resident_appearance_contract import load_contract


class AppearanceContractTests(unittest.TestCase):
    def setUp(self) -> None:
        self.contract = load_contract()
        self.cases = json.loads(
            (self.contract.root / "fixtures" / "schema-cases.v1.json").read_text(encoding="utf-8")
        )["cases"]

    def test_shared_cases_have_the_same_verdict_and_path(self):
        self.assertEqual(len(self.cases), 10)
        for case in self.cases:
            with self.subTest(case["name"]):
                violation = self.contract.first_error(case["data"])
                self.assertEqual(violation is None, case["valid"], str(violation))
                if violation:
                    self.assertTrue(violation.path.startswith(case["errorPath"]))
                if "canonical" in case:
                    self.assertEqual(self.contract.canonical(case["data"]), case["canonical"])

    def test_template_digests_match_canonical_manifest_bytes(self):
        for template in self.contract.document["templates"]:
            manifest = json.loads((self.contract.root / template["file"]).read_text(encoding="utf-8"))
            canonical = self.contract.canonical_unchecked(manifest).encode("utf-8")
            self.assertEqual(hashlib.sha256(canonical).hexdigest(), template["sha256"], template["code"])

    def test_canonicalization_is_idempotent(self):
        once = self.contract.canonical(self.cases[0]["data"])
        self.assertEqual(self.contract.canonical(json.loads(once)), once)


if __name__ == "__main__":
    unittest.main()
