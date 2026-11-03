"""Customization v1 candidates from one measured `Style`.

Every candidate is a complete Customization v1 document (``version 1``,
``source "image"``, the claim's vehicle and template, stock decals only) and
is validated against `customization-v1.schema.json` before it can leave the
worker. Order and ids are fixed:

``dominant`` 대표색     the measured body colour as is (the colour analysis;
                        always present — the fallback when designs fail).
``pattern``  줄무늬     dominant + the detected stripe as `stripe-01`
                        (left and right); only when a stripe was found.
``toy`` · ``racing`` · ``future``  the three Seoul Island designs (stage 10,
                        `design.designs`): island-palette / vivid / pearly
                        colours with stock stickers fitted to the chassis
                        hinted by the silhouette. The palette snap below
                        (`_island_hex`) is the toy design's colour rule: the
                        nearest island palette colour within
                        `palette.SNAP_DELTA_E` (chromatic colours only to a
                        palette colour within `SNAP_MAX_HUE_DEG` of their hue,
                        so a dark red car is never "snapped" to brown),
                        otherwise clamped to the island's soft range.

Every candidate's ``metrics`` also carries ``style`` (``analysis`` or the
design id) and the chassis hint (``bodyClass``, ``bodyClassGuess``,
``bodyClassConfidence``, ``bodyClassReason`` when the default was used).

`metrics.bodyLab` is the Lab of the colour actually written (after hex
rounding), so the backend can show the same number the editor will.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from typing import Any

import numpy as np

from ..palette import DEFAULT_CONFIG, PALETTE_HEX, PALETTE_LAB, SNAP_DELTA_E, clamp_hsl
from .color import hex_to_lab, lab_hex
from .contract import Contract
from .schema import SubsetValidator
from .design import DESIGN_VERSION, ChassisHint, designs
from .style import Style

STRIPE_STOCK_ID = "stripe-01"

#: `templates/seoul-car.v1.json` ``regions.bodyPanel`` — where a stripe may sit.
_PANEL_FALLBACK = {"x0": 24, "y0": 228, "x1": 1000, "y1": 394}
#: Where the body panel sits inside a side-view vehicle bounding box
#: (bbox-relative v of the panel's top and bottom edge). The greenhouse is above,
#: the wheels' lower halves below.
PHOTO_PANEL_TOP = 0.28
PHOTO_PANEL_BOTTOM = 0.79
STRIPE_SCALE_MIN = 0.2
STRIPE_SCALE_MAX = 0.85
SNAP_MAX_HUE_DEG = 30.0
SNAP_CHROMATIC_C = 15.0


class CandidateInvalid(RuntimeError):
    """A candidate failed the schema or the stock allowlist — a worker bug."""


@dataclass(frozen=True)
class JobTarget:
    """What every candidate must name: the claim's vehicle and template."""

    vehicle_asset_id: str
    template_code: str
    template_version: int


def _round(value: float, digits: int = 4) -> float:
    return float(round(value + 0.0, digits))


def _lab_metric(code: str) -> list[float]:
    return [_round(float(v), 1) for v in hex_to_lab(code)]


def _palette_hex(lab: np.ndarray) -> tuple[str, float]:
    """Nearest island palette colour; a chromatic colour only considers palette
    colours of a similar hue (`SNAP_MAX_HUE_DEG`) — the rest count as infinitely far."""
    lab = np.asarray(lab, dtype=np.float64)
    distance = np.linalg.norm(PALETTE_LAB - lab[None, :], axis=1)
    if math.hypot(lab[1], lab[2]) >= SNAP_CHROMATIC_C:
        hue = math.degrees(math.atan2(lab[2], lab[1])) % 360.0
        palette_hue = np.degrees(np.arctan2(PALETTE_LAB[:, 2], PALETTE_LAB[:, 1])) % 360.0
        difference = np.abs(palette_hue - hue) % 360.0
        far = (np.minimum(difference, 360.0 - difference) > SNAP_MAX_HUE_DEG) | (np.hypot(PALETTE_LAB[:, 1], PALETTE_LAB[:, 2]) < SNAP_CHROMATIC_C)
        distance = np.where(far, np.inf, distance)
    nearest = int(distance.argmin())
    return PALETTE_HEX[nearest].upper(), float(distance[nearest])


def _island_hex(lab: np.ndarray) -> tuple[str, float | None]:
    """Snap to the island palette within `SNAP_DELTA_E`, else clamp (`palette.clamp_hsl`).

    Returns the colour and the snap distance (``None`` when clamped)."""
    code, distance = _palette_hex(lab)
    if distance <= SNAP_DELTA_E:
        return code, distance
    own = lab_hex(lab)
    srgb = clamp_hsl(tuple(int(own[i:i + 2], 16) / 255.0 for i in (1, 3, 5)), DEFAULT_CONFIG)
    return "#" + "".join(f"{min(255, max(0, math.floor(c * 255 + 0.5))):02X}" for c in srgb), None


def stripe_decals(style: Style, contract: Contract) -> list[dict[str, Any]]:
    """Place `stripe-01` on both template sides where the photo's stripe is."""
    if style.stripe is None:
        return []
    item = contract.stock_decals[STRIPE_STOCK_ID]
    size = contract.template.get("logicalSize") or {"width": 1024, "height": 512}
    width, height = float(size["width"]), float(size["height"])
    panel = (contract.template.get("regions") or {}).get("bodyPanel") or _PANEL_FALLBACK
    panel_w = float(panel["x1"]) - float(panel["x0"])
    panel_h = float(panel["y1"]) - float(panel["y0"])

    stripe = style.stripe
    scale = min(STRIPE_SCALE_MAX, max(STRIPE_SCALE_MIN, stripe.extent * panel_w / width))
    render_w = scale * width
    render_h = render_w * float(item["height"]) / float(item["width"])

    t = (stripe.center_y - PHOTO_PANEL_TOP) / (PHOTO_PANEL_BOTTOM - PHOTO_PANEL_TOP)
    cy = float(panel["y0"]) + min(1.0, max(0.0, t)) * panel_h
    cy = min(float(panel["y1"]) - render_h / 2, max(float(panel["y0"]) + render_h / 2, cy))
    cx = float(panel["x0"]) + stripe.center_x * panel_w
    cx = min(float(panel["x1"]) - render_w / 2, max(float(panel["x0"]) + render_w / 2, cx))

    decals = []
    for side in ("left", "right"):
        decals.append({
            "ref": {"kind": "stock", "stockId": STRIPE_STOCK_ID},
            "side": side,
            "x": _round(cx / width),
            "y": _round(cy / height),
            "scale": _round(scale),
            "rotation": 0,
            "flipX": False,
            "opacity": 1.0,
        })
    return decals


def build_candidates(
    style: Style, target: JobTarget, contract: Contract, *, coverage: float, confidence: float,
    hint: ChassisHint | None = None,
) -> list[dict[str, Any]]:
    """All candidates, validated; raises `CandidateInvalid` on any contract breach.

    Stage 10: the colour analysis (`dominant`, `pattern`) comes first and is
    always there; then the three Seoul Island designs (`design.designs`). If
    making the designs fails for any reason the colour analysis alone is
    returned, and `dominant.metrics.designFallback` says so.
    """
    body_hex = lab_hex(style.body_lab)
    secondary_hex = lab_hex(style.secondary_lab)

    def doc(body: str, secondary: str, finish: str, decals: list[dict[str, Any]]) -> dict[str, Any]:
        return {
            "version": 1,
            "vehicleAssetId": target.vehicle_asset_id,
            "templateCode": target.template_code,
            "templateVersion": target.template_version,
            "bodyColor": body,
            "secondaryColor": secondary,
            "finish": finish,
            "decals": decals,
            "source": "image",
        }

    hint = hint or ChassisHint("OPEN", "OPEN", 0.0, "no-silhouette", 0.0, 0.0)

    def candidate(candidate_id: str, label: str, body: str, secondary: str, finish: str,
                  decals: list[dict[str, Any]], factor: float, extra: dict[str, Any] | None = None) -> dict[str, Any]:
        return {
            "candidateId": candidate_id,
            "label": label,
            "customization": doc(body, secondary, finish, decals),
            "metrics": {
                "bodyLab": _lab_metric(body),
                "coverage": _round(coverage),
                "confidence": _round(max(0.0, min(1.0, confidence * factor)), 2),
                **(extra or {}),
            },
        }

    # 기존 색상 분석 결과 (디자인을 못 만들어도 늘 남는 대체 후보)
    out = [candidate("dominant", "대표색", body_hex, secondary_hex, style.finish, [], 1.0,
                     {"style": "analysis", **hint.metrics()})]
    decals = stripe_decals(style, contract)
    if decals:
        out.append(candidate("pattern", "줄무늬", body_hex, secondary_hex, style.finish, decals, 1.0,
                             {"style": "analysis", **hint.metrics()}))

    # 동글서울풍 디자인 3종 (차종 템플릿 위 · 색과 단순 무늬만 · 기본 스티커만)
    try:
        made = [candidate(d.design_id, d.label, d.body, d.secondary, d.finish, d.decals, d.factor,
                          {"style": d.design_id, "designVersion": DESIGN_VERSION, **hint.metrics()})
                for d in designs(style, hint, contract.stock_decals, _island_hex)]
        validate_candidates(out + made, target, contract)
        out += made
    except Exception as error:  # noqa: BLE001 — any design failure falls back to the colour analysis
        out[0]["metrics"]["designFallback"] = type(error).__name__

    validate_candidates(out, target, contract)
    return out


def validate_candidates(candidates: list[dict[str, Any]], target: JobTarget, contract: Contract) -> None:
    """The backend's `complete` checks, run first so a bad result is never sent."""
    if not 1 <= len(candidates) <= contract.max_candidates:
        raise CandidateInvalid(f"{len(candidates)} candidates, allowed 1..{contract.max_candidates}")
    validator = SubsetValidator(contract.schema)
    seen: set[str] = set()
    for item in candidates:
        candidate_id = item["candidateId"]
        if candidate_id in seen:
            raise CandidateInvalid(f"duplicate candidateId {candidate_id}")
        seen.add(candidate_id)
        document = item["customization"]
        violation = validator.first_error(document)
        if violation is not None:
            raise CandidateInvalid(f"candidate {candidate_id} violates the schema at {violation}")
        if document["source"] != "image":
            raise CandidateInvalid(f"candidate {candidate_id} source must be image")
        if (document["vehicleAssetId"], document["templateCode"], document["templateVersion"]) != (
            target.vehicle_asset_id, target.template_code, target.template_version
        ):
            raise CandidateInvalid(f"candidate {candidate_id} names another vehicle or template")
        for decal in document["decals"]:
            ref = decal["ref"]
            if ref.get("kind") != "stock" or ref.get("stockId") not in contract.stock_decals:
                raise CandidateInvalid(f"candidate {candidate_id} references a non-stock decal")
        size = len(json.dumps(document, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        if size > contract.max_customization_bytes:
            raise CandidateInvalid(f"candidate {candidate_id} is {size} bytes")

