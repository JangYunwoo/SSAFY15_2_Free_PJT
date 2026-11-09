"""기존 차량과 '지나치게 비슷한' 결과를 막을 수 있는지 보는 오프라인 실험 (1108 #3 중단계 2).

차단 기능을 넣기 전에, 간단한 형태 descriptor 로 라벨 쌍이 갈리는지만 잰다. 서비스 코드는 바꾸지 않는다.

descriptor (정규화된 차: Y 위 · 길이 Z · 바닥 y=0 — 워커 출력 규약. 카탈로그 GLB 는 같은 규약으로 맞춘다)
  * 옆(ZY) · 위(ZX) · 앞(XY) 실루엣 32x64 격자 (표면 표본점 → 구멍 메움)
  * 폭/길이 · 높이/길이
유사도 = 세 실루엣 IoU 평균 (앞뒤 뒤집은 것과 큰 쪽). 1 = 같은 모양.

    ai-worker/.venv/Scripts/python tools/vehicle-ai-eval/similarity_probe.py --glb-dir <dir> --pairs pairs.json --out result.json
pairs.json: [{"a": "<sampleId>", "b": "<sampleId 또는 catalog:이름>", "label": "duplicate|different"}]
"""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
import trimesh
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
CATALOG = {
    "gt3-boxer": "frontend/public/racing/models/gt/gt3-boxer.glb",
    "gt3-centro": "frontend/public/racing/models/gt/gt3-centro.glb",
    "gt3-corsa": "frontend/public/racing/models/gt/gt3-corsa.glb",
    "gt4-gran": "frontend/public/racing/models/gt/gt4-gran.glb",
    "gt4-media": "frontend/public/racing/models/gt/gt4-media.glb",
    "gt4-strada": "frontend/public/racing/models/gt/gt4-strada.glb",
    "compact-hatchback": "assets/vehicles/exports/compact_hatchback.glb",
    "italia": "frontend/public/models/vehicles/italia.glb",
}
GRID = (32, 64)
LENGTH = 4.3


def load_normalized(path: Path) -> trimesh.Trimesh:
    mesh = trimesh.load(path, force="mesh")
    v = mesh.vertices
    ext = v.max(0) - v.min(0)
    if ext[0] > ext[2]:  # length must lie on Z
        mesh.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, [0, 1, 0]))
    lo, hi = mesh.bounds
    mesh.apply_translation([-(lo[0] + hi[0]) / 2, -lo[1], -(lo[2] + hi[2]) / 2])
    mesh.apply_scale(LENGTH / (mesh.bounds[1][2] - mesh.bounds[0][2]))
    return mesh


def silhouette(points: np.ndarray, u: int, v: int, u_range, v_range) -> np.ndarray:
    grid = np.zeros(GRID, dtype=bool)
    iu = np.clip(((points[:, u] - u_range[0]) / (u_range[1] - u_range[0]) * GRID[1]).astype(int), 0, GRID[1] - 1)
    iv = np.clip(((points[:, v] - v_range[0]) / (v_range[1] - v_range[0]) * GRID[0]).astype(int), 0, GRID[0] - 1)
    grid[iv, iu] = True
    return ndimage.binary_fill_holes(ndimage.binary_closing(grid, iterations=2))


def descriptor(mesh: trimesh.Trimesh) -> dict:
    points, _ = trimesh.sample.sample_surface(mesh, 20000, seed=3)
    half = LENGTH / 2
    side = silhouette(points, 2, 1, (-half, half), (0, 2.4))
    top = silhouette(points, 2, 0, (-half, half), (-1.5, 1.5))
    front = silhouette(points, 0, 1, (-1.5, 1.5), (0, 2.4))
    ext = mesh.bounds[1] - mesh.bounds[0]
    return {"side": side, "top": top, "front": front, "wl": float(ext[0] / ext[2]), "hl": float(ext[1] / ext[2])}


def iou(a: np.ndarray, b: np.ndarray) -> float:
    union = np.logical_or(a, b).sum()
    return float(np.logical_and(a, b).sum() / union) if union else 1.0


def similarity(a: dict, b: dict) -> float:
    def score(flip: bool) -> float:
        bs, bt = (b["side"][:, ::-1], b["top"][:, ::-1]) if flip else (b["side"], b["top"])
        return (iou(a["side"], bs) + iou(a["top"], bt) + iou(a["front"], b["front"])) / 3
    return max(score(False), score(True))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--glb-dir", required=True)
    ap.add_argument("--pairs", required=True)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()
    pairs = json.loads(Path(args.pairs).read_text(encoding="utf-8"))
    cache: dict[str, dict] = {}
    timings: list[float] = []

    def get(key: str) -> dict:
        if key not in cache:
            t0 = time.perf_counter()
            path = ROOT / CATALOG[key[8:]] if key.startswith("catalog:") else Path(args.glb_dir) / f"{key}.glb"
            cache[key] = descriptor(load_normalized(path))
            timings.append(time.perf_counter() - t0)
        return cache[key]

    rows = []
    for p in pairs:
        try:
            s = similarity(get(p["a"]), get(p["b"]))
            rows.append({**p, "similarity": round(s, 4)})
        except FileNotFoundError as error:
            rows.append({**p, "similarity": None, "error": f"missing {error.filename}"})
    dup = [r["similarity"] for r in rows if r["label"] == "duplicate" and r["similarity"] is not None]
    diff = [r["similarity"] for r in rows if r["label"] == "different" and r["similarity"] is not None]
    separable = bool(dup and diff and min(dup) > max(diff))
    ms = sorted(t * 1000 for t in timings)
    out = {
        "descriptor": "side/top/front silhouette IoU 32x64, flip-invariant",
        "pairs": len(rows), "duplicatePairs": len(dup), "differentPairs": len(diff),
        "duplicateMin": min(dup) if dup else None, "differentMax": max(diff) if diff else None,
        "separable": separable,
        "thresholdCandidate": round((min(dup) + max(diff)) / 2, 4) if separable else None,
        "descriptorMs": {"p50": round(ms[len(ms) // 2], 1) if ms else None, "p95": round(ms[min(len(ms) - 1, int(len(ms) * 0.95))], 1) if ms else None},
        "rows": rows,
    }
    Path(args.out).write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({k: v for k, v in out.items() if k != "rows"}, ensure_ascii=False))


if __name__ == "__main__":
    main()
