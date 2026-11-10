"""앞·옆 사진 쌍 판정 세트 C 를 승인 차량 GLB 에서 만든다 (1108 #3 AI 자동차 품질 검증).

같은 차의 정면 · 옆면을 정사영으로 그려 '정상 쌍' 을, 다른 차 · 정면+정면 · 옆면+옆면 · 잘린 사진으로
'불일치 쌍' 을 만든다. 라벨이 그림을 만든 방식에서 정해지므로 사람 판단이 끼지 않는다.
결과 PNG 는 Git 에 넣지 않고(--out), 매니페스트에 sha256 만 남긴다.

    ai-worker/.venv/Scripts/python tools/vehicle-ai-eval/render_view_pairs.py --out <dir> --manifest <json>
"""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
CARS = {
    "gt3-boxer": "frontend/public/racing/models/gt/gt3-boxer.glb",
    "gt3-centro": "frontend/public/racing/models/gt/gt3-centro.glb",
    "gt3-corsa": "frontend/public/racing/models/gt/gt3-corsa.glb",
    "gt4-gran": "frontend/public/racing/models/gt/gt4-gran.glb",
    "gt4-media": "frontend/public/racing/models/gt/gt4-media.glb",
    "gt4-strada": "frontend/public/racing/models/gt/gt4-strada.glb",
    "compact-hatchback": "assets/vehicles/exports/compact_hatchback.glb",
}
#: 게임처럼 차체(body) 재질에 칠할 색. 회색 원본 그대로면 색 비교를 시험할 수 없다
PAINT = {
    "gt3-boxer": (200, 30, 30), "gt3-centro": (30, 70, 200), "gt3-corsa": (235, 190, 20),
    "gt4-gran": (240, 240, 235), "gt4-media": (20, 140, 70), "gt4-strada": (240, 120, 20),
}
BACKGROUND = (245, 245, 245)
SIZE = (1024, 640)
LIGHT = np.array([0.35, 0.8, 0.5]) / np.linalg.norm([0.35, 0.8, 0.5])


def load(path: Path, paint: tuple[int, int, int] | None = None) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """World-space triangles (n,3,3) + per-face RGB (n,3) + face normals."""
    scene = trimesh.load(path, force="scene")
    tris, cols = [], []
    for name, geometry in scene.geometry.items():
        if not isinstance(geometry, trimesh.Trimesh) or len(geometry.faces) == 0:
            continue
        for node in scene.graph.geometry_nodes.get(name, []):
            transform, _ = scene.graph[node]
            mesh = geometry.copy()
            mesh.apply_transform(transform)
            material = getattr(mesh.visual, "material", None)
            base = getattr(material, "baseColorFactor", None)
            rgb = np.array(base[:3] if base is not None else (160, 160, 160), dtype=float)
            if paint is not None and name == "body":
                rgb = np.array(paint, dtype=float)
            tris.append(mesh.triangles)
            cols.append(np.tile(rgb, (len(mesh.faces), 1)))
    triangles = np.concatenate(tris)
    normals = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
    normals /= np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-12)
    return triangles, np.concatenate(cols), normals


def render(triangles, colors, normals, view: str, margin=0.12) -> Image.Image:
    """Orthographic view. Up = +Y. Length = the longer of X/Z. view: front | side"""
    lo, hi = triangles.reshape(-1, 3).min(0), triangles.reshape(-1, 3).max(0)
    length_axis = 0 if hi[0] - lo[0] > hi[2] - lo[2] else 2
    width_axis = 2 - length_axis
    across, depth = (width_axis, length_axis) if view == "front" else (length_axis, width_axis)
    u = triangles[:, :, across]
    v = triangles[:, :, 1]
    d = triangles[:, :, depth].mean(axis=1)
    span = max(hi[across] - lo[across], (hi[1] - lo[1]) * SIZE[0] / SIZE[1])
    scale = SIZE[0] * (1 - 2 * margin) / span
    cu, cv = (hi[across] + lo[across]) / 2, (hi[1] + lo[1]) / 2
    px = (u - cu) * scale + SIZE[0] / 2
    py = SIZE[1] / 2 - (v - cv) * scale
    view_dir = np.zeros(3)
    view_dir[depth] = 1.0
    shade = 0.45 + 0.55 * np.abs(normals @ LIGHT)
    rgb = np.clip(colors * shade[:, None], 0, 255).astype(int)
    img = Image.new("RGB", SIZE, BACKGROUND)
    draw = ImageDraw.Draw(img)
    for i in np.argsort(-d):  # painter: viewer on the -depth side (the car's front / right side), far to near
        draw.polygon([(px[i, k], py[i, k]) for k in range(3)], fill=tuple(rgb[i]))
    return img


def crop_cut(img: Image.Image) -> Image.Image:
    """A careless photo: the car runs off the left, top and bottom edges."""
    w, h = img.size
    return img.crop((int(w * 0.30), int(h * 0.38), w, int(h * 0.62))).resize((w, int(h * 0.24 * w / (w * 0.70))))


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--manifest", required=True)
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    views: dict[str, dict[str, Path]] = {}
    for car, rel in CARS.items():
        tri, col, nor = load(ROOT / rel, PAINT.get(car))
        views[car] = {}
        for view in ("front", "side"):
            path = out / f"{car}-{view}.png"
            render(tri, col, nor, view).save(path)
            views[car][view] = path
    cropped = out / "gt4-gran-side-cropped.png"
    crop_cut(Image.open(views["gt4-gran"]["side"])).save(cropped)

    def entry(sample_id, front, side, expect, kind, note):
        return {"sampleId": sample_id, "set": "C", "source": "synthetic-render-of-approved-catalog-glb", "kind": kind,
                "views": {"FRONT": front.name, "RIGHT": side.name},
                "sha256": {"FRONT": sha(front), "RIGHT": sha(side)},
                "expect": expect, "usable": True, "note": note}

    samples = []
    for car in ("gt3-boxer", "gt3-centro", "gt4-gran", "gt4-media", "gt4-strada", "compact-hatchback"):
        samples.append(entry(f"C-ok-{car}", views[car]["front"], views[car]["side"], "pass", "same-car",
                             "같은 차 정면 + 옆면"))
    samples += [
        entry("C-bad-diffcar-1", views["gt3-boxer"]["front"], views["compact-hatchback"]["side"], "reject", "different-car",
              "다른 차 (GT3 정면 + 소형 해치백 옆면)"),
        entry("C-bad-diffcar-2", views["compact-hatchback"]["front"], views["gt4-strada"]["side"], "reject", "different-car",
              "다른 차 (해치백 정면 + GT4 옆면)"),
        entry("C-bad-front-front", views["gt4-media"]["front"], views["gt4-media"]["front"], "reject", "front-front",
              "정면 + 정면 (옆면 칸에 정면 사진)"),
        entry("C-bad-side-side", views["gt4-media"]["side"], views["gt4-media"]["side"], "reject", "side-side",
              "옆면 + 옆면 (정면 칸에 옆면 사진)"),
        entry("C-bad-cropped", views["gt4-gran"]["front"], cropped, "reject", "cropped",
              "옆면이 심하게 잘림 (왼쪽 · 위 · 아래 가장자리에 닿음)"),
        entry("C-bad-front-front-2", views["gt3-centro"]["front"], views["gt3-corsa"]["front"], "reject", "front-front",
              "정면 + 정면 (다른 두 GT3)"),
    ]
    Path(args.manifest).write_text(json.dumps(samples, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"samples": len(samples), "out": str(out)}))


if __name__ == "__main__":
    main()
