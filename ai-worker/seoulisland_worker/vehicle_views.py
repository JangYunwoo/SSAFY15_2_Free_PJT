"""Front + side photo checks and deterministic build ids for vehicle jobs.

Work order (area 4, "정면·측면 이미지 기반 자동차 제작"):

* the FRONT and side (LEFT/RIGHT) images describe *one* car — before the GPU runs we
  check that the two silhouettes could be the same vehicle (aspect ratios, relative
  height, body colour) and that neither view is cropped or mostly hidden; if not, the
  job fails with an ``INPUT_VIEW_*`` code so the player re-takes the photo instead of
  getting a made-up car;
* the same inputs and settings always get the same build id and seed, so a re-run
  produces the same body;
* after generation the body must be roughly left/right symmetric.

Everything here is CPU-only numpy on the decoded images: it runs on the GPU box before
generation and costs a few milliseconds.
"""
from __future__ import annotations

import hashlib
from dataclasses import dataclass, field
from typing import Any, Callable, Iterable

import numpy as np

from .providers import ContentError

#: Bump when the checks below change (part of the build id).
VIEW_CHECK_VERSION = "views-2"  # views-2: 길이/폭 하한 1.3, 실사진은 U2Net 분할 (없으면 배경 못 거른 사진 판단 보류) (1108 #3)

# Plausible car silhouettes (bounding box of the cut-out, width or length / height).
FRONT_ASPECT = (0.9, 3.2)    # front: width / height
SIDE_ASPECT = (1.3, 5.5)     # side: length / height
# side aspect / front aspect = length / width. 실제 차는 초소형차도 1.4 안팎 (정면 사진은 거울까지 넓게 잡힘).
# 1.0 이면 같은 정면 사진 두 장(1.0) · 넓은 차 정면 + 짧은 차 옆면(1.19)이 통과했다 (docs/evidence/vehicle-ai-2026-11-08)
LENGTH_TO_WIDTH = (1.3, 4.2)
MIN_FILL = 0.30              # silhouette pixels / bounding box (lower = mostly hidden or broken)
MAX_EDGE_TOUCH = 1           # a car touching 2+ image edges is cropped
COLOR_DISTANCE = 0.30        # mean body colour distance (0..sqrt(3)) between views


class ViewMismatch(ContentError):
    """The FRONT and side photos do not look like the same, whole car."""

    code = "INPUT_VIEW_MISMATCH"

    def __init__(self, message: str, failures: list[str]):
        super().__init__(message)
        self.failures = failures


@dataclass
class ViewReport:
    passed: bool
    failures: list[str] = field(default_factory=list)
    metrics: dict[str, Any] = field(default_factory=dict)

    def as_metadata(self) -> dict[str, Any]:
        return {"passed": self.passed, "failures": list(self.failures), "version": VIEW_CHECK_VERSION, **self.metrics}


def require_game_views(views: dict[str, Any]) -> ViewReport:
    """Only check nonempty inputs. Car ratios/colour agreement cannot establish
    that front/side drawings of a fish or robot describe the same subject.
    Identity remains a user confirmation, never a measured classifier result.
    """
    def has_ink(image: Any) -> bool:
        rgba = _rgba(image)
        # Drawing canvases are white/transparent. A flat, fully coloured panel
        # can itself be a valid box-shaped subject; never subtract its border
        # colour as if it were a photographed car's background.
        mask = rgba[..., 3] > .5
        if np.any(rgba[..., 3] < .5):
            return np.count_nonzero(mask) >= 16  # white subjects in a cut-out are valid too
        return np.count_nonzero(mask & (rgba[..., :3].min(axis=2) < .94)) >= 16
    if not views or not all(has_ink(image) for image in views.values()):
        raise ViewMismatch("각 입력에 탈것이 보이도록 그려 주세요.", ["EMPTY_VIEW"])
    return ViewReport(True, metrics={"policy": "freeform-input-v1",
                                    "semanticIdentity": "NOT_VERIFIED", "automotiveRatiosApplied": False})


def _rgba(image: Any) -> np.ndarray:
    array = np.asarray(image.convert("RGBA"), dtype=np.float32) / 255.0
    return array


#: rgb uint8 (H, W, 3) -> salient-object mask in [0, 1] (vehicle_image.saliency, U2Net)
Saliency = Callable[[np.ndarray], np.ndarray]


def silhouette(image: Any, saliency: Saliency | None = None) -> np.ndarray:
    """Boolean car mask: alpha if the image is cut out, else the segmenter, else "differs from the border colour"."""
    rgba = _rgba(image)
    alpha = rgba[..., 3]
    if float(alpha.min()) < 0.5:  # already cut out (transparent background)
        return alpha > 0.5
    if saliency is not None:
        mask = np.asarray(saliency(np.asarray(image.convert("RGB")))) > 0.5
        if mask.any():
            return mask
    rgb = rgba[..., :3]
    border = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    background = np.median(border, axis=0)
    distance = np.linalg.norm(rgb - background, axis=-1)
    return distance > 0.12


def _bbox(mask: np.ndarray) -> tuple[int, int, int, int] | None:
    ys, xs = np.nonzero(mask)
    if len(xs) == 0:
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def _body_color(image: Any, mask: np.ndarray) -> np.ndarray | None:
    rgb = _rgba(image)[..., :3]
    pixels = rgb[mask]
    if len(pixels) == 0:
        return None
    luminance = pixels @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
    body = pixels[(luminance > 0.22) & (luminance < 0.95)]  # drop tyres · windows · glare
    return (body if len(body) else pixels).mean(axis=0)


def _view_metrics(image: Any, saliency: Saliency | None = None) -> dict[str, Any]:
    mask = silhouette(image, saliency)
    box = _bbox(mask)
    h, w = mask.shape
    if box is None:
        return {"empty": True}
    x0, y0, x1, y1 = box
    bw, bh = x1 - x0, y1 - y0
    touches = int(x0 <= 1) + int(y0 <= 1) + int(x1 >= w - 1) + int(y1 >= h - 1)
    fill = float(mask[y0:y1, x0:x1].mean())
    return {"aspect": round(bw / max(1, bh), 3), "fill": round(fill, 3), "edgeTouch": touches, "mask": mask, "box": box}


def check_views(views: dict[str, Any], saliency: Saliency | None = None) -> ViewReport:
    """Compare FRONT with LEFT/RIGHT. Only runs when both are present (single images keep the old path).

    `saliency` (U2Net on the GPU box) cuts real photos out of grass · sky · road; without it the
    border colour model is used, which cannot tell such a photo from a car filling the frame.
    """
    front = views.get("FRONT")
    side = views.get("RIGHT") or views.get("LEFT")
    if front is None or side is None:
        return ViewReport(True, metrics={"skipped": "single-view"})
    f, s = _view_metrics(front, saliency), _view_metrics(side, saliency)
    segmenter = "saliency" if saliency is not None else "border"
    failures: list[str] = []
    if f.get("empty") or s.get("empty"):
        # 배경과 구분되는 윤곽을 못 찾음 (단색 · 이미 잘린 그림 등): 판단할 수 없으니 막지 않는다 — 모양 검사는 생성 뒤 품질 검사가 한다
        return ViewReport(True, metrics={"skipped": "no-silhouette"})
    if segmenter == "border" and (f["edgeTouch"] >= 4 or s["edgeTouch"] >= 4):
        # 윤곽이 네 가장자리에 모두 닿음 = 배경을 못 걸러냄 (잔디 · 하늘 · 나무가 섞인 실사진). 판단할 수 없으니 막지 않는다.
        # 잘린 사진은 2~3 가장자리에서 잡는다. 실사진 쌍 판정은 배경 분리(cut-out) 뒤 검사로 보완해야 한다
        return ViewReport(True, metrics={"skipped": "background-not-separated",
                                         "front": {"edgeTouch": f["edgeTouch"]}, "side": {"edgeTouch": s["edgeTouch"]}})
    for name, m in (("FRONT", f), ("SIDE", s)):
        if m["edgeTouch"] > MAX_EDGE_TOUCH:
            failures.append(f"{name}_CROPPED")
        if m["fill"] < MIN_FILL:
            failures.append(f"{name}_HIDDEN")
    if not FRONT_ASPECT[0] <= f["aspect"] <= FRONT_ASPECT[1]:
        failures.append("FRONT_ASPECT")
    if not SIDE_ASPECT[0] <= s["aspect"] <= SIDE_ASPECT[1]:
        failures.append("SIDE_ASPECT")
    ratio = s["aspect"] / max(1e-6, f["aspect"])
    if not LENGTH_TO_WIDTH[0] <= ratio <= LENGTH_TO_WIDTH[1]:
        failures.append("PROPORTION_MISMATCH")
    fc, sc = _body_color(front, f["mask"]), _body_color(side, s["mask"])
    color = float(np.linalg.norm(fc - sc)) if fc is not None and sc is not None else 0.0
    if color > COLOR_DISTANCE:
        failures.append("COLOR_MISMATCH")
    metrics = {
        "front": {"aspect": f["aspect"], "fill": f["fill"], "edgeTouch": f["edgeTouch"]},
        "side": {"aspect": s["aspect"], "fill": s["fill"], "edgeTouch": s["edgeTouch"]},
        "lengthToWidth": round(ratio, 3),
        "colorDistance": round(color, 3),
        "segmenter": segmenter,
    }
    return ViewReport(not failures, failures, metrics)


#: Player-facing reasons (Korean, shown by generationUx through the message head).
REASON_TEXT = {
    "VIEW_EMPTY": "사진에서 자동차를 찾지 못했어요",
    "FRONT_CROPPED": "정면 사진에서 자동차가 잘렸어요",
    "SIDE_CROPPED": "옆면 사진에서 자동차가 잘렸어요",
    "FRONT_HIDDEN": "정면 사진에서 자동차가 많이 가려졌어요",
    "SIDE_HIDDEN": "옆면 사진에서 자동차가 많이 가려졌어요",
    "FRONT_ASPECT": "정면 사진이 자동차 정면 같지 않아요",
    "SIDE_ASPECT": "옆면 사진이 자동차 옆모습 같지 않아요",
    "PROPORTION_MISMATCH": "정면과 옆면의 비율이 같은 차 같지 않아요",
    "COLOR_MISMATCH": "정면과 옆면의 차 색이 달라요",
}


def require_consistent(views: dict[str, Any], saliency: Saliency | None = None) -> ViewReport:
    report = check_views(views, saliency)
    if not report.passed:
        reasons = " · ".join(REASON_TEXT.get(code, code) for code in report.failures)
        raise ViewMismatch(f"같은 자동차의 정면 · 옆면 사진을 다시 올려 주세요: {reasons} [{','.join(report.failures)}]", report.failures)
    return report


def build_id(checksums: Iterable[str], profile: str | None, settings: dict[str, Any], pipeline: str) -> tuple[str, int]:
    """Stable id + 31-bit seed for "same inputs + same settings" (order of inputs does not matter)."""
    parts = sorted(str(c or "") for c in checksums)
    digest = hashlib.sha256("|".join([*parts, str(profile or ""), repr(sorted(settings.items())), pipeline]).encode()).hexdigest()
    return digest[:24], int(digest[:8], 16) & 0x7FFFFFFF


def symmetry_error(mesh: Any, samples: int = 2000) -> float:
    """Mean distance between the surface and its mirror across X (left/right), as a share of the body size.

    Run on the normalised body (Y up, front +Z, centred on X). 0 = perfectly symmetric.
    Deterministic: sample positions come from a fixed seed.
    """
    import trimesh  # local import: tests that only check images do not need it
    from scipy.spatial import cKDTree

    if mesh is None or len(getattr(mesh, "faces", [])) == 0:
        return 1.0
    points, _ = trimesh.sample.sample_surface(mesh, samples, seed=7)
    mirrored = points * np.array([-1.0, 1.0, 1.0])
    tree = cKDTree(points)
    distance, _ = tree.query(mirrored)
    size = float(np.linalg.norm(mesh.bounds[1] - mesh.bounds[0])) or 1.0
    return float(distance.mean() / size)


#: Above this the body is treated as broken (one-sided blob, missing half): regenerate / fall back.
MAX_ASYMMETRY = 0.06
