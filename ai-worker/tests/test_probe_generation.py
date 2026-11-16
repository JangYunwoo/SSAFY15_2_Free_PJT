"""scripts/probe_generation.py runs a plan end to end with the fake provider (no GPU, no backend)."""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

import conftest  # noqa: F401
from PIL import Image

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "probe_generation.py"


def load():
    spec = importlib.util.spec_from_file_location("probe_generation", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ProbeGenerationTest(unittest.TestCase):
    def test_fake_plan_writes_four_views_and_metrics(self):
        probe = load()
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            Image.new("RGBA", (64, 48), (200, 40, 40, 255)).save(root / "front.png")
            Image.new("RGBA", (128, 48), (40, 200, 40, 255)).save(root / "side.png")
            (root / "plan.json").write_text(json.dumps({"cases": [
                {"name": "a", "mode": "GAME_DESIGN", "seed": 7, "views": {"FRONT": "front.png", "LEFT": "side.png"}},
                {"name": "broken", "views": {"FRONT": "missing.png"}},
            ]}), encoding="utf-8")
            code = probe.main(["--plan", str(root / "plan.json"), "--out", str(root / "out"), "--provider", "fake"])
            self.assertEqual(code, 1)  # the broken case is recorded, not fatal
            for name in ("front", "left", "right", "back", "montage"):
                self.assertTrue((root / "out" / "a" / f"{name}.png").stat().st_size > 0, name)
            metrics = json.loads((root / "out" / "a" / "metrics.json").read_text(encoding="utf-8"))
            self.assertEqual(metrics["settings"]["seed"], 7)
            self.assertIn("totalToGlbSeconds", metrics)
            summary = json.loads((root / "out" / "summary.json").read_text(encoding="utf-8"))
            self.assertFalse(summary["backendContacted"])
            self.assertEqual(summary["cases"][1]["failed"], "FileNotFoundError")


if __name__ == "__main__":
    unittest.main()
