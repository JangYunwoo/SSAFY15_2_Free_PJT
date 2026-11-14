"""AI 자동차 2단계: the claim's `generationMode` reaches the worker, the
result metadata, and the log — and every mode still runs the one provider.

Reuses the stub backend from `test_loop_contract` so the real `urllib`
paths, headers and body shapes are exercised.
"""

from __future__ import annotations

import unittest
import uuid

import conftest  # noqa: F401  (puts the worker package on sys.path)

from seoulisland_worker.backend import GENERATION_MODES, ClaimedJob
from seoulisland_worker.loop import MODE_PIPELINE, UnsupportedMode, require_known_mode
from seoulisland_worker.providers.fake import FakeProvider
from test_loop_contract import SIGNATURE, LoopContractCase


class RecordingProvider(FakeProvider):
    """The fake provider, remembering every `generate` call."""

    def __init__(self, config) -> None:
        super().__init__(config)
        self.calls: list[tuple[tuple[str, ...], object]] = []

    def generate(self, views, params):  # type: ignore[override]
        self.calls.append((tuple(sorted(views)), params))
        return super().generate(views, params)


def _claim(**extra) -> dict:
    ticket = {"fileId": str(uuid.UUID(int=1)), "url": "http://x/m", "method": "PUT", "requiredHeaders": {}}
    return {"jobId": "j", "leaseToken": "t", "upload": {"model": ticket, "thumbnail": ticket}, **extra}


class ClaimParsingTests(unittest.TestCase):
    def test_game_design(self):
        job = ClaimedJob.from_json(_claim(generationMode="GAME_DESIGN"))
        self.assertEqual(job.generation_mode, "GAME_DESIGN")
        self.assertTrue(job.mode_known)

    def test_realistic_photo(self):
        job = ClaimedJob.from_json(_claim(generationMode="REALISTIC_PHOTO"))
        self.assertEqual(job.generation_mode, "REALISTIC_PHOTO")
        self.assertTrue(job.mode_known)

    def test_old_backend_without_mode_is_legacy(self):
        self.assertEqual(ClaimedJob.from_json(_claim()).generation_mode, "LEGACY")
        self.assertEqual(ClaimedJob.from_json(_claim(generationMode=None)).generation_mode, "LEGACY")
        self.assertEqual(ClaimedJob.from_json(_claim(generationMode="  ")).generation_mode, "LEGACY")

    def test_unknown_mode_parses_but_is_rejected_before_work(self):
        # Parsing must not raise: the worker still holds the lease and has to answer it.
        job = ClaimedJob.from_json(_claim(generationMode="PBR_STUDIO" + "x" * 100))
        self.assertFalse(job.mode_known)
        self.assertLessEqual(len(job.generation_mode), 40)
        with self.assertRaises(UnsupportedMode) as raised:
            require_known_mode(job)
        self.assertEqual(raised.exception.code, "WORKER_CONTRACT_MODE")

    def test_every_mode_maps_to_the_shared_pipeline(self):
        # Contract for this stage: no mode has its own model yet.
        self.assertEqual(set(MODE_PIPELINE), set(GENERATION_MODES))
        self.assertEqual(MODE_PIPELINE, {"LEGACY":"shared", "GAME_DESIGN":"game-input-v1", "REALISTIC_PHOTO":"photo-input-v2"})


class ModeLoopTests(LoopContractCase):
    def job_with(self, mode: str | None, index: int) -> dict:
        payload = self.job_payload()
        payload["jobId"] = str(uuid.UUID(int=100 + index))
        if mode is not None:
            payload["generationMode"] = mode
        return payload

    def test_modes_reach_metadata_with_one_provider_and_policy_specific_seed(self):
        modes = ["GAME_DESIGN", "REALISTIC_PHOTO", None, "GAME_DESIGN"]
        for index, mode in enumerate(modes):
            self.state.jobs.append(self.job_with(mode, index))
        config = self.config(include_color=True)
        provider = RecordingProvider(config)
        with self.assertLogs("seoulisland_worker", level="DEBUG") as captured:
            self.run_worker(provider=provider, max_jobs=len(modes), config=config)

        completes = self.completes()
        self.assertEqual(len(completes), len(modes))
        self.assertEqual(self.failures(), [])
        metadata = [call.body["metadata"] for call in completes]
        self.assertEqual([m["generationMode"] for m in metadata],
                         ["GAME_DESIGN", "REALISTIC_PHOTO", "LEGACY", "GAME_DESIGN"])
        self.assertEqual([m["modePipeline"] for m in metadata], ["game-input-v1", "photo-input-v2", "shared", "game-input-v1"])
        # Repeated input/policy is deterministic. New free-form policy gets a
        # distinct identity; photo now also has its own input/colour policy.
        self.assertEqual(metadata[0]["buildId"], metadata[3]["buildId"])
        self.assertEqual(metadata[0]["seed"], metadata[3]["seed"])
        self.assertNotEqual(metadata[1]["buildId"], metadata[2]["buildId"])
        self.assertNotEqual(metadata[0]["buildId"], metadata[2]["buildId"])
        self.assertEqual(len(provider.calls), len(modes))
        self.assertEqual([p.generation_mode for _, p in provider.calls], ["GAME_DESIGN", "REALISTIC_PHOTO", "LEGACY", "GAME_DESIGN"])

        lines = [record.getMessage() for record in captured.records]
        self.assertTrue(any("mode=GAME_DESIGN" in line for line in lines), lines)
        self.assertTrue(any("mode=REALISTIC_PHOTO" in line for line in lines), lines)
        self.assertFalse(any(SIGNATURE in line for line in lines), "presigned URL leaked into the log")

    def test_unknown_mode_is_a_retryable_contract_error_without_downloads(self):
        self.state.jobs.append(self.job_with("PBR_STUDIO", 0))
        self.run_worker()

        self.assertEqual(self.completes(), [])
        failures = self.failures()
        self.assertEqual(len(failures), 1)
        self.assertEqual(failures[0].body["errorCode"], "WORKER_CONTRACT_MODE")
        self.assertTrue(failures[0].body["retryable"])
        downloads = [call for call in self.state.calls if call.method == "GET"]
        self.assertEqual(downloads, [], "no input is fetched for a mode the worker cannot run")


if __name__ == "__main__":
    unittest.main()
