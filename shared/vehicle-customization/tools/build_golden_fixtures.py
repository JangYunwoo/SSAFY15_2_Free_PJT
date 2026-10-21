"""Golden composite fixtures (Phase 0, 통합 리드 도구).

    python shared/vehicle-customization/tools/build_golden_fixtures.py

frontend compositor 와 독립된 두 번째 구현으로 manifest 의 합성 규칙을 픽셀 단위로 다시 계산해
`fixtures/composite-cases.v1.json` 의 probe 기대값을 만든다. probe 는 bilinear 보간이 결과를 바꾸지
않는 곳(주변 2x2 texel 이 모두 같은 곳)만 고른다. 그래서 두 구현이 보간 세부까지 같지 않아도
색·side·중심·크기·rotation·flipX·opacity·z-order 를 정확히 비교할 수 있다.

전체 raw RGBA SHA-256 은 frontend 가 이 probe 를 모두 통과한 뒤 `npm run golden:record` 로 기록한다
(구현 회귀 잠금). Pillow 만 쓴다.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
MANIFEST = json.loads((ROOT / "templates" / "seoul-car.v1.json").read_text(encoding="utf-8"))
STOCK = {s["stockId"]: s for s in json.loads((ROOT / "stock-decals.v1.json").read_text(encoding="utf-8"))["items"]}
W, H = MANIFEST["logicalSize"]["width"], MANIFEST["logicalSize"]["height"]
VEHICLE = "3f0c2a54-8d1e-4b6a-9c2f-0a1b2c3d4e5f"


def q(v: float) -> int:
    return max(0, min(255, math.floor(v + 0.5)))


def hexrgb(h: str) -> tuple[int, int, int]:
    return int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16)


def mask(name: str) -> Image.Image:
    return Image.open(ROOT / "templates" / MANIFEST["assets"][name]["path"]).convert("RGBA")


BODY, SECONDARY, PROTECTED = mask("bodyMask"), mask("secondaryMask"), mask("protectedMask")
PROTECTED_COLORS = [(r, r["color"]) for r in MANIFEST["regions"]["archTrims"] + MANIFEST["regions"]["lights"]]


def inside(shape: dict, x: float, y: float) -> bool:
    if shape["shape"] == "rect":
        return shape["x0"] <= x < shape["x1"] and shape["y0"] <= y < shape["y1"]
    if shape["shape"] == "ring":
        d2 = (x - shape["cx"]) ** 2 + (y - shape["cy"]) ** 2
        return shape["r0"] ** 2 <= d2 < shape["r1"] ** 2
    raise ValueError(shape["shape"])


def trig(rotation: float) -> tuple[float, float]:
    if rotation % 90 == 0:
        k = int(rotation // 90) % 4
        return [(1.0, 0.0), (0.0, 1.0), (-1.0, 0.0), (0.0, -1.0)][k]
    t = rotation * math.pi / 180
    return round(math.cos(t) * 1e9) / 1e9, round(math.sin(t) * 1e9) / 1e9


_images: dict[str, Image.Image] = {}


def stock_image(stock_id: str) -> Image.Image:
    if stock_id not in _images:
        _images[stock_id] = Image.open(ROOT / STOCK[stock_id]["path"]).convert("RGBA")
    return _images[stock_id]


def decal_sample(decal: dict, px: int, py: int, secondary: str):
    """(rgba, stable). stable=False 면 bilinear 보간이 값을 바꿀 수 있는 자리."""
    stock = STOCK[decal["ref"]["stockId"]]
    img = stock_image(stock["stockId"])
    iw, ih = img.size
    c, s = trig(decal["rotation"])
    dx, dy = px + 0.5 - decal["x"] * W, py + 0.5 - decal["y"] * H
    lx, ly = c * dx + s * dy, -s * dx + c * dy
    k = iw / (decal["scale"] * W)
    sx, sy = lx * k, ly * k
    if decal["flipX"]:
        sx = -sx
    ix, iy = sx + iw / 2, sy + ih / 2
    fx, fy = ix - 0.5, iy - 0.5
    x0, y0 = math.floor(fx), math.floor(fy)
    texels = []
    for yy in (y0, y0 + 1):
        for xx in (x0, x0 + 1):
            texels.append(img.getpixel((xx, yy)) if 0 <= xx < iw and 0 <= yy < ih else (0, 0, 0, 0))
    stable = all(t == texels[0] for t in texels)
    r, g, b, a = texels[0]
    if stock["tint"] == "secondary" and a:
        r, g, b = hexrgb(secondary)
    if a == 0:
        r = g = b = 0
    return (r, g, b, a), stable


def composite_pixel(doc: dict, side: str, px: int, py: int):
    """한 픽셀을 manifest.composite 순서대로. (rgba, stable)"""
    x, y = px + 0.5, py + 0.5
    if BODY.getpixel((px, py))[3] == 0:
        return (0, 0, 0, 0), True
    rgb = list(hexrgb(doc["bodyColor"]))
    if SECONDARY.getpixel((px, py))[3]:
        rgb = list(hexrgb(doc["secondaryColor"]))
    stable = True
    for decal in doc["decals"]:
        if decal["side"] != side:
            continue
        (r, g, b, a), ok = decal_sample(decal, px, py, doc["secondaryColor"])
        stable = stable and ok
        if a == 0:
            continue
        alpha = a / 255 * decal["opacity"]
        prem = [r * a / 255, g * a / 255, b * a / 255]
        rgb = [q(prem[i] * decal["opacity"] + rgb[i] * (1 - alpha)) for i in range(3)]
    shade = MANIFEST["composite"]["shade"]
    t = min(1.0, max(0.0, (y - shade["top"]) / (shade["bottom"] - shade["top"])))
    f = 1 - shade["strength"] * t * t
    rgb = [q(v * f) for v in rgb]
    for band in MANIFEST["composite"]["reflection"][doc["finish"]]:
        a = band["alpha"] * max(0.0, 1 - abs(y - band["center"]) / band["halfWidth"])
        rgb = [q(v + (255 - v) * a) for v in rgb]
    if PROTECTED.getpixel((px, py))[3]:
        for region, color in PROTECTED_COLORS:
            if inside(region, x, y):
                rgb = list(hexrgb(color))
                break
    return (*rgb, 255), stable


def doc(**over) -> dict:
    base = {
        "version": 1, "vehicleAssetId": VEHICLE, "templateCode": "seoul-car", "templateVersion": 1,
        "bodyColor": "#C61E32", "secondaryColor": "#111111", "finish": "matte", "decals": [], "source": "manual",
    }
    base.update(over)
    return base


def decal(stock_id: str, side="left", x=0.5, y=0.6, scale=0.1, rotation=0, flip=False, opacity=1.0) -> dict:
    return {"ref": {"kind": "stock", "stockId": stock_id}, "side": side, "x": x, "y": y,
            "scale": scale, "rotation": rotation, "flipX": flip, "opacity": opacity}


CASES = [
    ("plain-matte", "바탕색·보조색·명암·보호 부품·마스크", doc(),
     [(500, 300), (500, 370), (10, 300), (177, 400), (307, 380), (870, 290), (30, 310), (990, 310), (600, 240), (2, 2)]),
    ("plain-glossy", "glossy 반사광 밴드", doc(finish="glossy"), [(500, 252), (500, 245), (500, 300)]),
    ("plain-metallic", "metallic 반사광 두 밴드", doc(finish="metallic", bodyColor="#2E6BD8"), [(500, 252), (500, 330), (500, 300)]),
    ("decal-center", "decal 중심·side 분리 (left 에만)", doc(decals=[decal("star-01")]),
     [(511, 306), (512, 307), (512, 260), (470, 307)]),
    ("decal-rotated", "rotation 90 / 30 (tint=secondary)", doc(secondaryColor="#F5F5F5", decals=[
        decal("stripe-01", scale=0.2, rotation=90), decal("stripe-01", x=0.25, scale=0.2, rotation=30)]),
     [(508, 307), (511, 307), (520, 307), (512, 230), (512, 380), (256, 307), (310, 332), (300, 280)]),
    ("decal-flipx", "flipX 는 좌우만 뒤집는다", doc(decals=[decal("bolt-01", x=0.3, scale=0.12), decal("bolt-01", x=0.7, scale=0.12, flip=True)]),
     [(304, 330), (720, 330), (300, 280), (330, 280), (700, 280), (737, 280)]),
    ("decal-opacity", "opacity 0.5", doc(decals=[decal("circle-01", opacity=0.5, scale=0.15)]), [(512, 307), (512, 250)]),
    ("decal-zorder", "배열 뒤가 위", doc(decals=[decal("star-01", scale=0.12), decal("heart-01", scale=0.12)]), [(512, 300), (512, 270)]),
    ("decal-zorder-reversed", "순서를 바꾸면 위가 바뀐다", doc(decals=[decal("heart-01", scale=0.12), decal("star-01", scale=0.12)]), [(512, 300), (512, 270)]),
    ("decal-boundary", "경계에 걸친 decal 은 마스크 밖이 0", doc(decals=[decal("checker-01", x=0.02, y=0.45, scale=0.12)]),
     [(5, 230), (30, 240), (40, 250), (60, 220), (20, 225)]),
    ("decal-protected", "보호 부품 위 decal 은 보호 색이 이긴다", doc(decals=[decal("circle-01", x=307 / 1024, y=380 / 512, scale=0.1)]),
     [(307, 380), (290, 360), (330, 360)]),
    ("both-sides", "left·right 서로 다른 decal", doc(decals=[decal("star-01", side="left"), decal("heart-01", side="right")]),
     [(512, 307), (512, 300)]),
]


def main() -> None:
    out = []
    for name, note, d, points in CASES:
        probes = []
        for side in ("left", "right"):
            for px, py in points:
                rgba, stable = composite_pixel(d, side, px, py)
                if stable:
                    probes.append({"side": side, "px": px, "py": py, "rgba": list(rgba)})
        out.append({"name": name, "note": note, "customization": d, "probes": probes,
                    "expectedRawRgbaSha256": {"left": None, "right": None}})
    doc_out = {
        "kind": "CompositeGoldenCases",
        "template": "../templates/seoul-car.v1.json",
        "description": "probes 는 build_golden_fixtures.py(Python 독립 구현)가 계산한 정확값(허용 오차 0). expectedRawRgbaSha256 은 frontend compositor 가 probe 를 모두 통과한 뒤 기록한 회귀 잠금 값 (null 이면 아직 기록 전).",
        "pixelTolerance": 0,
        "cases": out,
    }
    path = ROOT / "fixtures" / "composite-cases.v1.json"
    old = json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
    if old:  # 기록된 해시는 유지한다 (probe 가 바뀐 케이스만 비움)
        prev = {c["name"]: c for c in old["cases"]}
        for case in out:
            p = prev.get(case["name"])
            if p and p["customization"] == case["customization"] and p["probes"] == case["probes"]:
                case["expectedRawRgbaSha256"] = p["expectedRawRgbaSha256"]
    path.write_text(json.dumps(doc_out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    print({c["name"]: len(c["probes"]) for c in out})


if __name__ == "__main__":
    main()
