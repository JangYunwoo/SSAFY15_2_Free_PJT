"""Customization v1 candidates from one measured `Style`.

Every candidate is a complete Customization v1 document (``version 1``,
``source "image"``, the claim's vehicle and template, stock decals only) and
is validated against `customization-v1.schema.json` before it can leave the
worker. Order and ids are fixed:

``dominant`` 대표색     the measured body colour as is (the M3 result).
``pattern``  줄무늬     dominant + the detected stripe as `stripe-01`
                        (left and right); only when a stripe was found, and
                        the only candidate that carries a decal.
``vivid``    선명하게   chroma × `VIVID_CHROMA_GAIN` (+`VIVID_CHROMA_ADD`),
                        lightness and hue kept, pulled back into sRGB gamut.
``palette``  게임 팔레트 body and secondary snapped to the nearest island
                        palette colour (`palette.PALETTE_HEX`, CIELAB ΔE76)
                        when it is within `palette.SNAP_DELTA_E`, otherwise
                        clamped to the island's soft range
                        (`palette.clamp_hsl`) — the same rule as GLB colours —
                        and, for chromatic colours, only to a palette colour
                        within `SNAP_MAX_HUE_DEG` of its hue, so a dark red
                        car is never "snapped" to brown.
``simple``   단순하게   posterised: L to 10s, chroma to 20s, hue to 30°,
                        contrast secondary, matte.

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
from .color import hex_to_lab, lab_hex, with_lch
from .contract import Contract
from .schema import SubsetValidator
from .style import Style

VIVID_CHROMA_GAIN = 1.3
VIVID_CHROMA_ADD = 4.0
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


def _contrast_secondary(body_lab: np.ndarray) -> str:
    return "#FFFFFF" if float(body_lab[0]) < 60.0 else "#222222"


def _posterise(lab: np.ndarray) -> np.ndarray:
    lightness = float(lab[0])
    chroma = float(math.hypot(lab[1], lab[2]))
    hue = math.degrees(math.atan2(lab[2], lab[1])) % 360.0
    stepped_l = min(100.0, max(0.0, math.floor(lightness / 10.0 + 0.5) * 10.0))
    stepped_c = math.floor(chroma / 20.0 + 0.5) * 20.0
    stepped_h = (math.floor(hue / 30.0 + 0.5) * 30.0) % 360.0
    return with_lch(lab, lightness=stepped_l, chroma_value=stepped_c, hue_deg=stepped_h)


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
    style: Style, target: JobTarget, contract: Contract, *, coverage: float, confidence: float
) -> list[dict[str, Any]]:
    """All candidates, validated; raises `CandidateInvalid` on any contract breach."""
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

    def candidate(candidate_id: str, label: str, body: str, secondary: str, finish: str,
                  decals: list[dict[str, Any]], factor: float) -> dict[str, Any]:
        return {
            "candidateId": candidate_id,
            "label": label,
            "customization": doc(body, secondary, finish, decals),
            "metrics": {
                "bodyLab": _lab_metric(body),
                "coverage": _round(coverage),
                "confidence": _round(max(0.0, min(1.0, confidence * factor)), 2),
            },
        }

    out = [candidate("dominant", "대표색", body_hex, secondary_hex, style.finish, [], 1.0)]

    decals = stripe_decals(style, contract)
    if decals:
        out.append(candidate("pattern", "줄무늬", body_hex, secondary_hex, style.finish, decals, 1.0))

    body_c = float(math.hypot(style.body_lab[1], style.body_lab[2]))
    vivid_lab = with_lch(style.body_lab, chroma_value=body_c * VIVID_CHROMA_GAIN + VIVID_CHROMA_ADD)
    out.append(candidate("vivid", "선명하게", lab_hex(vivid_lab), secondary_hex, style.finish, [], 0.9))

    palette_body, snap_distance = _island_hex(style.body_lab)
    palette_secondary, _ = _island_hex(style.secondary_lab)
    out.append(candidate("palette", "게임 팔레트", palette_body, palette_secondary, style.finish, [],
                         max(0.5, 1.0 - snap_distance / 100.0) if snap_distance is not None else 0.7))

    simple_lab = _posterise(style.body_lab)
    out.append(candidate("simple", "단순하게", lab_hex(simple_lab), _contrast_secondary(simple_lab),
                         "matte", [], 0.8))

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

