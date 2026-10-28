"""사진 → 동글스울풍 디자인 후보 fixture (로드맵 10단계).

worker 가 실제로 만든 후보를 그대로 적어 둔다. 프런트 편집기 · 백엔드 complete 테스트가 이 값을 받아야 하고,
worker 테스트는 지금 결과가 이 파일과 같은지 본다 (같은 입력 · DESIGN_VERSION → 같은 결과).

    python shared/vehicle-customization/tools/build_design_fixtures.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "ai-worker"))
sys.path.insert(0, str(ROOT / "ai-worker" / "tests"))

from vehicle_image_fixtures import TARGET, contract, photo_bytes  # noqa: E402

from seoulisland_worker.vehicle_image.contract import shared_dir  # noqa: E402
from seoulisland_worker.vehicle_image.design import DESIGN_VERSION  # noqa: E402
from seoulisland_worker.vehicle_image.pipeline import analyze  # noqa: E402

CASES = (("photos/red-car.jpg", "image/jpeg"), ("photos/yellow-stripe.png", "image/png"))
OUT = shared_dir() / "fixtures" / "photo-design-candidates.v1.json"


def document() -> dict:
    return {
        "kind": "PhotoDesignCandidates",
        "version": 1,
        "designVersion": DESIGN_VERSION,
        "description": "worker 가 실제로 만든 후보 (사진 → 동글스울풍 디자인). 프런트 편집기 · 백엔드 complete 가 그대로 받아야 한다. "
                       "생성: tools/build_design_fixtures.py",
        "target": {"vehicleAssetId": TARGET.vehicle_asset_id, "templateCode": TARGET.template_code,
                   "templateVersion": TARGET.template_version},
        "cases": [{"file": f, "candidates": analyze(photo_bytes(f), m, TARGET, contract()).candidates} for f, m in CASES],
    }


if __name__ == "__main__":
    OUT.write_text(json.dumps(document(), ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print("wrote", OUT.name)
