"""Photo → Seoul Island style designs (roadmap stage 10).

A real car photo never becomes a copy of that car. The shape always comes
from one of the five island chassis templates (OPEN · KEI · SEDAN · SUV ·
SPORTS); the photo only contributes

* a chassis *hint* from the silhouette's proportions (with a confidence; a
  shaky guess falls back to the default OPEN chassis and says why),
* the body / secondary colours measured by `style`, and
* the simple stripe, if one was found.

Logos, plates, lettering and faces are never copied: designs carry colours
and *stock* stickers only. Performance (the car's model) is never touched.

Three designs, always in this order and fully deterministic for the same
input and `DESIGN_VERSION`:

``toy``     서울 장난감  island-palette colours, matte, one cute sticker
``racing``  레이싱       vivid body, contrast secondary, glossy, racing stripe
``future``  미래형       pearly light body, neon accent, metallic, bolt

Every sticker is placed so that it stays visible on the hinted chassis —
the same fit rule the editor and the backend use
(`templates/chassis-sides.v2.json`, ``fit``): a sticker that would hide behind
a window, wheel or bumper is moved up/down once and dropped if still hidden.
"Visible" means visible on both shapes the chassis can be drawn with: the
class box (``classes``, when the real car model could not be loaded) and the
class's default real car model (``models[classDefault[class]]``, what the
island draws and what the backend checks).
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from functools import lru_cache
from typing import Any, Callable

import numpy as np

from .color import lab_hex, with_lch
from .contract import _read_json, shared_dir
from .style import Style

#: Bump when any rule below changes: the same photo and version must give the
#: same three designs.
DESIGN_VERSION = 2
CLASSES = ("OPEN", "KEI", "SEDAN", "SUV", "SPORTS")
#: Below this the chassis guess is not trusted: OPEN is used and the reason given.
MIN_HINT_CONFIDENCE = 0.5


# --- chassis hint -------------------------------------------------------------

@dataclass(frozen=True)
class ChassisHint:
    body_class: str           # the chassis the designs are fitted to
    guess: str                # what the silhouette looked like
    confidence: float         # 0..1 of `guess`
    reason: str | None        # why `body_class` differs from `guess` ("low-confidence")
    aspect: float             # silhouette length / height
    roof: float               # mask width near the top / full length

    def metrics(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "bodyClass": self.body_class,
            "bodyClassGuess": self.guess,
            "bodyClassConfidence": round(self.confidence, 2),
            "silhouetteAspect": round(self.aspect, 3),
        }
        if self.reason:
            out["bodyClassReason"] = self.reason
        return out


#: (class, aspect interval) — a side view's length / height. The roof share
#: separates a long-roofed box (SUV) from a three-box sedan at the same aspect.
_ASPECT_BANDS = (("KEI", 0.0, 1.9), ("SUV", 1.9, 2.4), ("SEDAN", 2.4, 3.0), ("SPORTS", 3.0, 99.0))
_BAND_SOFTNESS = 0.25  # aspect distance from a band edge that counts as fully sure


def chassis_hint(mask: np.ndarray) -> ChassisHint:
    """Guess the island chassis from a side-view vehicle mask."""
    rows = np.flatnonzero(mask.any(axis=1))
    cols = np.flatnonzero(mask.any(axis=0))
    if rows.size == 0 or cols.size == 0:
        return ChassisHint("OPEN", "OPEN", 0.0, "no-silhouette", 0.0, 0.0)
    row0, row1, col0, col1 = int(rows[0]), int(rows[-1]) + 1, int(cols[0]), int(cols[-1]) + 1
    height, length = row1 - row0, col1 - col0
    aspect = length / max(1, height)
    roof_row = mask[min(row1 - 1, row0 + int(0.12 * height)), col0:col1]
    roof = float(roof_row.sum()) / max(1, length)

    guess, lo, hi = next(band for band in _ASPECT_BANDS if band[1] <= aspect < band[2])
    if guess == "SUV" and roof < 0.45:
        guess = "SEDAN"  # short three-box: the roof is a small cabin, not a long box
    edge = min(aspect - lo if lo > 0 else math.inf, hi - aspect if hi < 99 else math.inf)
    confidence = float(min(1.0, edge / _BAND_SOFTNESS)) if math.isfinite(edge) else 1.0
    if confidence < MIN_HINT_CONFIDENCE:
        return ChassisHint("OPEN", guess, confidence, "low-confidence", aspect, roof)
    return ChassisHint(guess, guess, confidence, None, aspect, roof)


# --- sticker fit (same rule as frontend decalFit.js / backend ChassisFit) -------

@lru_cache(maxsize=1)
def _sides() -> dict[str, Any]:
    return _read_json(shared_dir() / "templates" / "chassis-sides.v2.json")


def _regions(body_class: str) -> list[dict[str, list]]:
    """The shapes `body_class` can be drawn with: class box, then its default real car model (if any)."""
    doc = _sides()
    out = [doc["classes"][body_class]["regions"]]
    model = doc.get("classDefault", {}).get(body_class)
    if model in doc.get("models", {}):
        out.append(doc["models"][model]["regions"])
    return out


def _inside(shape: dict[str, Any], x: float, y: float) -> bool:
    kind = shape["shape"]
    if kind == "runs":  # rows[i] = [x0, x1) pixel spans of row y0 + i
        i = math.floor(y) - shape["y0"]
        if i < 0 or i >= len(shape["rows"]):
            return False
        row, px = shape["rows"][i], math.floor(x)
        return any(row[k] <= px < row[k + 1] for k in range(0, len(row) - 1, 2))
    if kind == "rect":
        return shape["x0"] <= x < shape["x1"] and shape["y0"] <= y < shape["y1"]
    if kind == "circle":
        return (x - shape["cx"]) ** 2 + (y - shape["cy"]) ** 2 < shape["radius"] ** 2
    if kind == "ring":
        d2 = (x - shape["cx"]) ** 2 + (y - shape["cy"]) ** 2
        return shape["r0"] ** 2 <= d2 < shape["r1"] ** 2
    if kind == "roundedRect":
        if not (shape["x0"] <= x < shape["x1"] and shape["y0"] <= y < shape["y1"]):
            return False
        r = shape["radius"]
        qx = max(shape["x0"] + r - x, 0.0, x - (shape["x1"] - r))
        qy = max(shape["y0"] + r - y, 0.0, y - (shape["y1"] - r))
        return qx * qx + qy * qy < r * r
    raise ValueError(f"unknown shape {kind}")


def _classify(regions: dict[str, list], x: float, y: float) -> str:
    def any_in(key: str) -> bool:
        return any(_inside(s, x, y) for s in regions.get(key, []))
    if any_in("windows"):
        return "window"
    if not any_in("bodyPanels"):
        return "outside"
    if any_in("wheelArches") or any_in("archTrims"):
        return "wheel"
    if any_in("bumpers"):
        return "bumper"
    if any_in("lights"):
        return "light"
    return "visible"


def _q9(value: float) -> float:
    return math.floor(value * 1e9 + 0.5) / 1e9


def visible_ratio(decal: dict[str, Any], size: tuple[int, int], body_class: str) -> float:
    """Share of the sticker rectangle that stays visible on `body_class` (the smaller of box and real model)."""
    return min(_visible(decal, size, regions) for regions in _regions(body_class))


def _visible(decal: dict[str, Any], size: tuple[int, int], regions: dict[str, list]) -> float:
    doc = _sides()
    width, height = doc["canvas"]["width"], doc["canvas"]["height"]
    samples = doc["fit"]["samples"]
    iw, ih = size
    rotation = float(decal["rotation"])
    if rotation % 90 == 0:
        c, s = ((1, 0), (0, 1), (-1, 0), (0, -1))[int(round(rotation / 90)) % 4]
    else:
        t = rotation * math.pi / 180
        c, s = _q9(math.cos(t)), _q9(math.sin(t))
    k = iw / (decal["scale"] * width)
    visible = 0
    for j in range(samples):
        for i in range(samples):
            sx = (i + 0.5) / samples * iw - iw / 2
            sy = (j + 0.5) / samples * ih - ih / 2
            if decal.get("flipX"):
                sx = -sx
            lx, ly = sx / k, sy / k
            x = decal["x"] * width + c * lx - s * ly
            y = decal["y"] * height + s * lx + c * ly
            if _classify(regions, x, y) == "visible":
                visible += 1
    return visible / (samples * samples)


def min_visible() -> float:
    return float(_sides()["fit"]["minVisible"])


# --- designs --------------------------------------------------------------------

def _sticker(stock_id: str, side: str, x: float, y: float, scale: float) -> dict[str, Any]:
    return {"ref": {"kind": "stock", "stockId": stock_id}, "side": side, "x": round(x, 4), "y": round(y, 4),
            "scale": round(scale, 4), "rotation": 0, "flipX": False, "opacity": 1.0}


def _fitted(stock_id: str, x: float, y: float, scale: float, body_class: str,
            stock: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    """The sticker on both sides at the first height where it stays visible; none if it never does."""
    item = stock[stock_id]
    size = (int(item["width"]), int(item["height"]))
    for dy in (0.0, -0.04, 0.04, -0.08):
        pair = [_sticker(stock_id, side, x, y + dy, scale) for side in ("left", "right")]
        if all(visible_ratio(d, size, body_class) >= min_visible() for d in pair):
            return pair
    return []


def _contrast(lab: np.ndarray) -> str:
    return "#FFFFFF" if float(lab[0]) < 60.0 else "#222222"


@dataclass(frozen=True)
class Design:
    design_id: str
    label: str
    body: str
    secondary: str
    finish: str
    decals: list[dict[str, Any]]
    factor: float


def designs(style: Style, hint: ChassisHint, stock: dict[str, dict[str, Any]],
            island_hex: Callable[[np.ndarray], tuple[str, Any]]) -> list[Design]:
    """The three Seoul Island designs for `style`, stickers fitted to `hint.body_class`."""
    body_lab, secondary_lab = style.body_lab, style.secondary_lab
    chroma = float(math.hypot(body_lab[1], body_lab[2]))
    hue = math.degrees(math.atan2(body_lab[2], body_lab[1])) % 360.0
    cls = hint.body_class

    # 서울 장난감: 섬 팔레트 색, 무광, 귀여운 스티커 하나 (밝은 차는 발바닥, 진한 차는 하트)
    toy_body, _ = island_hex(body_lab)
    toy_secondary, _ = island_hex(secondary_lab)
    if toy_secondary == toy_body:
        toy_secondary = _contrast(body_lab)
    toy_sticker = "paw-01" if float(body_lab[0]) >= 55.0 else "heart-01"
    toy = Design("toy", "서울 장난감", toy_body, toy_secondary, "matte", _fitted(toy_sticker, 0.6, 0.62, 0.09, cls, stock), 0.9)

    # 레이싱: 선명한 차체 · 대비 보조색 · 유광 · 보조색 레이스 줄무늬 (사진에 줄무늬가 있으면 그 높이)
    racing_lab = with_lch(body_lab, chroma_value=min(110.0, chroma * 1.35 + 6.0))
    stripe_y = 0.64
    if style.stripe is not None:
        stripe_y = 0.56 + 0.16 * min(1.0, max(0.0, (style.stripe.center_y - 0.28) / 0.51))
    racing = Design("racing", "레이싱", lab_hex(racing_lab), _contrast(racing_lab), "glossy",
                    _fitted("stripe-01", 0.5, stripe_y, 0.42, cls, stock), 0.85)

    # 미래형: 밝고 옅은 펄 차체 · 반대 색상 네온 보조색 · 메탈릭 · 번개
    future_lab = with_lch(body_lab, lightness=min(88.0, float(body_lab[0]) + 14.0), chroma_value=chroma * 0.55)
    neon_lab = with_lch(np.array([65.0, 40.0, 0.0]), lightness=65.0, chroma_value=60.0, hue_deg=(hue + 180.0) % 360.0)
    future = Design("future", "미래형", lab_hex(future_lab), lab_hex(neon_lab), "metallic",
                    _fitted("bolt-01", 0.62, 0.62, 0.09, cls, stock), 0.8)
    return [toy, racing, future]
