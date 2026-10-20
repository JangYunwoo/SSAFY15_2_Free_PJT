"""The failure catalog: retry classes and the message the garage shows."""

from __future__ import annotations

import unittest

import conftest  # noqa: F401  (puts the worker package on sys.path)

from seoulisland_worker.failures import CATALOG, MAX_MESSAGE_CHARS, spec_for, user_message


class CatalogTests(unittest.TestCase):
    def test_input_and_output_faults_are_never_retryable(self):
        for code, spec in CATALOG.items():
            if code.startswith(("INPUT_", "OUTPUT_", "MESH_")) or code == "INVALID_INPUT":
                with self.subTest(code=code):
                    self.assertFalse(spec.retryable)

    def test_transient_faults_are_retryable(self):
        for code in ("JOB_TIMEOUT", "STORAGE_UNAVAILABLE", "BACKEND_UNAVAILABLE", "GPU_OUT_OF_MEMORY"):
            with self.subTest(code=code):
                self.assertTrue(CATALOG[code].retryable)

    def test_codes_fit_the_backend_column(self):
        for code in CATALOG:
            self.assertLessEqual(len(code), 60)

    def test_unknown_code_is_treated_as_a_system_fault(self):
        spec = spec_for("SOMETHING_NEW")
        self.assertTrue(spec.retryable)
        self.assertEqual(spec.code, "SOMETHING_NEW")


class MessageTests(unittest.TestCase):
    def test_player_sentence_comes_first_with_detail_after(self):
        message = user_message("INPUT_IMAGE_CORRUPT", "RejectedInput: truncated")
        self.assertTrue(message.startswith(CATALOG["INPUT_IMAGE_CORRUPT"].user_message))
        self.assertIn("truncated", message)

    def test_long_detail_is_cut_to_the_backend_limit(self):
        message = user_message("WORKER_INTERNAL_ERROR", "x" * 5000)
        self.assertLessEqual(len(message), MAX_MESSAGE_CHARS)
        self.assertTrue(message.endswith("…)"))

    def test_empty_detail(self):
        self.assertEqual(user_message("JOB_TIMEOUT", ""), CATALOG["JOB_TIMEOUT"].user_message)


if __name__ == "__main__":
    unittest.main()
