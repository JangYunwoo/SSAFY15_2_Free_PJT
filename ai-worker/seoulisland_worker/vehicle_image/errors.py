"""Failure codes of the photo analysis job (`contract.v1.json` ``errorCodes``).

Two classes, exactly as the contract labels them:

``user``   the photo itself cannot give a trustworthy answer — unsupported or
           broken file, too dark, too blurry, no car, several cars, a car too
           small. Re-running the same bytes reproduces the same verdict, so
           ``retryable=false`` and a ``reason`` the editor can act on.
``infra``  the worker could not do its job — the download failed, the job ran
           past its deadline, an unexpected exception. ``retryable=true``; the
           backend owns the attempt budget.

The `errorMessage` leads with a Korean sentence the garage can show as is;
the technical detail follows in brackets for whoever reads the row later.
Nothing in a detail may contain a URL, a token or pixel data.
"""

from __future__ import annotations

from dataclasses import dataclass

#: Same column limit the generation `fail` body has.
MAX_MESSAGE_CHARS = 500

USER_CODES = frozenset({
    "UNSUPPORTED_IMAGE", "IMAGE_QUALITY_TOO_LOW", "MULTIPLE_VEHICLES", "VEHICLE_TOO_SMALL", "NO_VEHICLE_FOUND",
    "VEHICLE_OCCLUDED",
})
INFRA_CODES = frozenset({"JOB_TIMEOUT", "WORKER_INPUT_UNAVAILABLE", "WORKER_INTERNAL"})

#: ``(code, reason)`` → message; ``(code, None)`` is the fallback for the code.
_MESSAGES: dict[tuple[str, str | None], str] = {
    ("UNSUPPORTED_IMAGE", None): "이 사진은 쓸 수 없어요. JPG · PNG · WebP 사진을 올려 주세요.",
    ("UNSUPPORTED_IMAGE", "mime-mismatch"): "파일 형식이 이름과 달라요. 사진을 다시 올려 주세요.",
    ("UNSUPPORTED_IMAGE", "unsupported-format"): "JPG · PNG · WebP 사진만 쓸 수 있어요.",
    ("UNSUPPORTED_IMAGE", "corrupt"): "사진 파일이 손상됐어요. 다시 올려 주세요.",
    ("UNSUPPORTED_IMAGE", "too-small"): "사진이 너무 작아요. 짧은 변이 256px 이상인 사진을 올려 주세요.",
    ("UNSUPPORTED_IMAGE", "too-many-pixels"): "사진 해상도가 너무 커요. 줄여서 올려 주세요.",
    ("UNSUPPORTED_IMAGE", "too-large"): "사진 파일이 너무 커요. 10MB 이하로 올려 주세요.",
    ("UNSUPPORTED_IMAGE", "checksum-mismatch"): "올린 사진이 전송 중에 바뀌었어요. 다시 올려 주세요.",
    ("IMAGE_QUALITY_TOO_LOW", None): "사진 품질이 낮아요. 밝고 선명한 사진을 올려 주세요.",
    ("IMAGE_QUALITY_TOO_LOW", "dark"): "사진이 너무 어두워요. 밝은 곳에서 찍은 사진을 올려 주세요.",
    ("IMAGE_QUALITY_TOO_LOW", "blur"): "사진이 흐려요. 흔들리지 않게 찍은 선명한 사진을 올려 주세요.",
    ("IMAGE_QUALITY_TOO_LOW", "overexposed"): "사진이 너무 밝아요. 빛이 덜 비치는 사진을 올려 주세요.",
    ("MULTIPLE_VEHICLES", None): "사진에 차가 여러 대 있어요. 차 한 대만 나오게 찍어 주세요.",
    ("VEHICLE_TOO_SMALL", None): "차가 너무 작게 나왔어요. 차가 사진을 가득 채우도록 가까이에서 찍어 주세요.",
    ("NO_VEHICLE_FOUND", None): "사진에서 차를 찾지 못했어요. 배경이 단순한 곳에서 차 옆모습을 찍어 주세요.",
    ("VEHICLE_OCCLUDED", None): "차의 일부가 가려졌어요. 차 전체가 보이게 다시 찍어 주세요.",
    ("VEHICLE_OCCLUDED", "cropped"): "차가 사진 밖으로 잘렸어요. 앞뒤 범퍼까지 다 나오게 찍어 주세요.",
    ("VEHICLE_OCCLUDED", "blocked"): "차 앞을 무언가 가리고 있어요. 가리는 것 없이 찍어 주세요.",
    ("JOB_TIMEOUT", None): "분석이 너무 오래 걸렸어요. 잠시 뒤 다시 시도해 주세요.",
    ("WORKER_INPUT_UNAVAILABLE", None): "사진을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.",
    ("WORKER_INTERNAL", None): "분석 중 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.",
}


@dataclass(eq=False)
class AnalysisFailure(Exception):
    """A terminal verdict for one analysis attempt.

    `retryable` is derived from the code's class and never chosen ad hoc, so
    a user fault can never burn the attempt budget and an outage can never be
    shown to the player as their fault.
    """

    code: str
    reason: str
    detail: str = ""

    def __post_init__(self) -> None:
        if self.code not in USER_CODES and self.code not in INFRA_CODES:
            raise ValueError(f"unknown analysis error code {self.code!r}")
        super().__init__(f"{self.code}/{self.reason}: {self.detail}")

    @property
    def retryable(self) -> bool:
        return self.code in INFRA_CODES

    @property
    def user_fault(self) -> bool:
        return self.code in USER_CODES

    def message(self) -> str:
        """Korean sentence first, technical detail after, within the column limit."""
        head = _MESSAGES.get((self.code, self.reason)) or _MESSAGES[(self.code, None)]
        if not self.detail:
            return head[:MAX_MESSAGE_CHARS]
        budget = MAX_MESSAGE_CHARS - len(head) - 3
        if budget <= 0:
            return head[:MAX_MESSAGE_CHARS]
        detail = self.detail if len(self.detail) <= budget else self.detail[: budget - 1] + "…"
        return f"{head} ({detail})"


def unsupported(reason: str, detail: str = "") -> AnalysisFailure:
    return AnalysisFailure("UNSUPPORTED_IMAGE", reason, detail)
