"""Photo bytes → Customization v1 candidates, in the contract's four stages.

``ANALYZING``           decode, validate, metadata strip, resize, quality gate
``REMOVING_BACKGROUND`` U2Net saliency mask when given, else the border background model → one vehicle mask
``EXTRACTING_STYLE``    body/secondary colour, finish, stripe
``GENERATING``          candidates, schema-validated

`on_stage(status)` is called as each stage *starts*; the job runner turns it
into a heartbeat and a cancel/deadline checkpoint. Pure function otherwise:
the same bytes and target always give the same candidates (no RNG, fixed
resize filter, fixed rounding), which `test_vehicle_image_pipeline` asserts.

Low confidence fails (``NO_VEHICLE_FOUND`` / ``low-confidence``) instead of
returning a plausible wrong colour: the editor would show it as a suggestion
the player trusts.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable

import numpy as np

from .candidates import JobTarget, build_candidates
from .design import chassis_hint
from .color import srgb8_to_lab
from .contract import Contract, PhotoLimits
from .errors import AnalysisFailure
from .intake import RESAMPLE, WorkingPhoto, load_photo
from .quality import QualityReport, check, measure
from .saliency import Saliency
from .segment import FOREGROUND_DELTA_E, find_vehicle
from .style import SampleTooSmall, extract

ANALYSIS_VERSION = "photo-analysis-v2"

#: Below this the result is refused rather than suggested.
MIN_CONFIDENCE = 0.35
#: Paint must cover at least this share of the clean vehicle pixels.
MIN_BODY_SHARE = 0.12

STAGES = ("ANALYZING", "REMOVING_BACKGROUND", "EXTRACTING_STYLE", "GENERATING")


@dataclass(frozen=True)
class AnalysisResult:
    candidates: list[dict[str, Any]]
    analysis: dict[str, Any]
    working: WorkingPhoto


def confidence_score(*, body_share: float, separation: float, coverage: float, sharpness: float,
                     certainty: float | None = None) -> float:
    """0..1 — how much of the car is one paint, how far it is from the background
    (or, with a saliency mask, how sure the mask is), how large the car is and how
    sharp the photo is."""
    share_term = float(np.clip(body_share / 0.4, 0.0, 1.0))
    separation_term = (float(np.clip(certainty, 0.0, 1.0)) if certainty is not None
                       else float(np.clip((separation - FOREGROUND_DELTA_E) / 20.0, 0.0, 1.0)))
    coverage_term = float(np.clip((coverage - 0.06) / 0.14, 0.0, 1.0))
    return round(0.4 * share_term + 0.3 * separation_term + 0.15 * coverage_term + 0.15 * sharpness, 4)


def analyze(
    data: bytes,
    declared_mime: str | None,
    target: JobTarget,
    contract: Contract,
    *,
    limits: PhotoLimits | None = None,
    expected_checksum: str | None = None,
    on_stage: Callable[[str], None] = lambda _status: None,
    saliency: Saliency | None = None,
) -> AnalysisResult:
    """Run the whole analysis or raise `AnalysisFailure` with a user/infra code.

    `saliency` (`saliency.make_saliency`) replaces the border colour model; the
    same bytes still give the same result (the mask is deterministic)."""
    limits = limits or contract.photo_limits

    on_stage("ANALYZING")
    working = load_photo(data, declared_mime, limits, expected_checksum=expected_checksum)
    lab = srgb8_to_lab(working.rgb)
    quality: QualityReport = measure(lab[..., 0], working.opaque)
    check(quality)

    on_stage("REMOVING_BACKGROUND")
    foreground = find_vehicle(lab, working.opaque, saliency(working.rgb) if saliency else None)

    on_stage("EXTRACTING_STYLE")
    try:
        style = extract(lab, foreground)
    except SampleTooSmall as error:
        raise AnalysisFailure("VEHICLE_TOO_SMALL", "too-small", str(error)) from error
    confidence = confidence_score(
        body_share=style.body_share,
        separation=style.separation,
        coverage=foreground.coverage,
        sharpness=quality.sharpness,
        certainty=foreground.certainty,
    )
    if style.body_share < MIN_BODY_SHARE or confidence < MIN_CONFIDENCE:
        raise AnalysisFailure(
            "NO_VEHICLE_FOUND", "low-confidence",
            f"confidence {confidence:.2f}, paint share {style.body_share:.2f}",
        )

    on_stage("GENERATING")
    # 차종 후보는 윤곽 비율에서만 (사진 속 차를 복제하지 않고 섬 차종 템플릿 중 하나로)
    hint = chassis_hint(foreground.mask)
    candidates = build_candidates(style, target, contract, coverage=foreground.coverage, confidence=confidence, hint=hint)
    analysis = {
        "version": ANALYSIS_VERSION,
        "input": working.metadata,
        "pipeline": {
            "resample": RESAMPLE.name.lower(),
            "workingLongSidePx": limits.working_long_side_px,
            "colorSpace": "srgb-assumed",
            "colorDifference": "CIE76",
        },
        "quality": quality.as_metadata(),
        "foreground": foreground.as_metadata(),
        "style": style.as_metadata(),
        "confidence": round(confidence, 2),
        "candidateIds": [item["candidateId"] for item in candidates],
    }
    return AnalysisResult(candidates=candidates, analysis=analysis, working=working)
