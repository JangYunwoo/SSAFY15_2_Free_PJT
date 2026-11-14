"""Standard failure codes: what went wrong, whether a retry can help, what to tell the player.

Every `fail` report the worker sends carries one of these codes. The backend
stores it verbatim in `generation_jobs.error_code`, and the garage shows the
`errorMessage` as-is, so the message leads with a sentence a player can act on.
The technical detail follows in brackets for whoever reads the row later.

Retry policy in one place
-------------------------
``retryable=True`` only for faults outside the job: network, a transient
server error, a timeout, an exhausted GPU. The backend owns the budget
(`MAX_SYSTEM_RETRIES`, default 2) and spaces the attempts with a backoff.

``retryable=False`` for anything the same inputs would reproduce: a broken or
unsupported image, a mesh or GLB that fails validation. Re-running those only
burns GPU minutes and delays the error the player needs to see.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class FailureSpec:
    code: str
    retryable: bool
    user_message: str


_SPECS = (
    # --- input (never retryable) ------------------------------------------
    FailureSpec("INVALID_INPUT", False, "그림을 읽지 못했어요. 다시 그려서 올려 주세요."),
    FailureSpec("INPUT_UNSUPPORTED_FORMAT", False, "PNG · JPEG · WebP 그림만 쓸 수 있어요."),
    FailureSpec("INPUT_MIME_MISMATCH", False, "파일 형식이 이름과 달라요. 그림을 다시 올려 주세요."),
    FailureSpec("INPUT_IMAGE_CORRUPT", False, "그림 파일이 손상됐어요. 다시 올려 주세요."),
    FailureSpec("INPUT_RESOLUTION_TOO_SMALL", False, "그림이 너무 작아요. 더 크게 그려 주세요."),
    FailureSpec("INPUT_RESOLUTION_TOO_LARGE", False, "그림 해상도가 너무 커요. 줄여서 올려 주세요."),
    FailureSpec("INPUT_TOO_LARGE", False, "그림 파일이 너무 커요. 줄여서 올려 주세요."),
    FailureSpec("INPUT_CHECKSUM_MISMATCH", False, "올린 그림이 전송 중에 바뀌었어요. 다시 올려 주세요."),
    FailureSpec("INPUT_DRAWING_EMPTY", False, "그림에서 자동차를 찾지 못했어요. 흰 판에 자동차 옆모습을 크게 그려 주세요."),
    FailureSpec("INPUT_VIEW_MISMATCH", False, "정면과 옆면이 같은 자동차 같지 않거나 잘렸어요. 같은 차의 정면 · 옆면 사진을 다시 올려 주세요."),
    FailureSpec("INPUT_BACKGROUND_REMOVAL_FAILED", False, "사진 배경을 분리하지 못했어요. 배경과 차량이 구분되는 사진을 사용해 주세요."),
    FailureSpec("INPUT_PHOTO_SUBJECT_TOO_SMALL", False, "차량이 충분히 보이지 않아요. 더 크고 선명한 사진을 사용해 주세요."),
    FailureSpec("INPUT_PHOTO_EDGE_CONTACT", False, "피사체가 테두리에 걸려 전체 모습을 확인하기 어려워요. 여백을 두고 촬영해 주세요."),
    FailureSpec("INPUT_PHOTO_COLOR_UNAVAILABLE", False, "사진 색을 적용할 표면을 확인하지 못했어요. 다른 사진을 사용해 주세요."),
    FailureSpec("INPUT_COLOR_PROFILE_INVALID", False, "사진 색상 프로필을 읽지 못했어요. sRGB 사진으로 다시 저장해 주세요."),
    FailureSpec("PHOTO_TEXTURE_NOT_READY", True, "사진 texture 모델이 준비되지 않았어요. 생성 서버 상태를 확인해 주세요."),
    # --- output (never retryable) -----------------------------------------
    FailureSpec("MESH_INVALID", False, "차 모양을 만들지 못했어요. 다른 그림으로 다시 시도해 주세요."),
    FailureSpec("MESH_CONVENTION_VIOLATION", False, "차 모양을 바닥에 맞추지 못했어요. 다른 그림으로 다시 시도해 주세요."),
    FailureSpec("OUTPUT_GLB_EMPTY", False, "차 파일이 비어 있어요. 다시 시도해 주세요."),
    FailureSpec("OUTPUT_GLB_CORRUPT", False, "차 파일이 깨졌어요. 다시 시도해 주세요."),
    FailureSpec("OUTPUT_MESH_MISSING", False, "차 모양이 비어 있어요. 다른 그림으로 다시 시도해 주세요."),
    FailureSpec("OUTPUT_NON_FINITE", False, "차 모양 좌표가 깨졌어요. 다시 시도해 주세요."),
    FailureSpec("OUTPUT_BOUNDS_INVALID", False, "차 크기나 위치가 규격을 벗어났어요. 다른 그림으로 다시 시도해 주세요."),
    FailureSpec("OUTPUT_TOO_LARGE", False, "차 파일이 너무 커요. 더 단순한 그림으로 다시 시도해 주세요."),
    FailureSpec("VEHICLE_TEMPLATE_FAILED", False, "기본 차 모양에 그림을 입히지 못했어요. 다른 그림으로 다시 시도해 주세요."),
    # --- system (retryable within the backend's budget) -------------------
    FailureSpec("GENERATION_FAILED", True, "차를 만드는 중 문제가 생겼어요. 잠시 뒤 자동으로 다시 시도해요."),
    FailureSpec("GPU_OUT_OF_MEMORY", True, "생성 서버가 바빠요. 잠시 뒤 자동으로 다시 시도해요."),
    FailureSpec("JOB_TIMEOUT", True, "생성 시간이 너무 오래 걸렸어요. 잠시 뒤 자동으로 다시 시도해요."),
    FailureSpec("STORAGE_UNAVAILABLE", True, "파일 저장소에 연결하지 못했어요. 잠시 뒤 자동으로 다시 시도해요."),
    FailureSpec("BACKEND_UNAVAILABLE", True, "서버에 연결하지 못했어요. 잠시 뒤 자동으로 다시 시도해요."),
    FailureSpec("WORKER_INTERNAL_ERROR", True, "생성 중 알 수 없는 문제가 생겼어요. 잠시 뒤 자동으로 다시 시도해요."),
    # A backend newer than this worker sent a generation mode it does not know.
    # Not the player's input and not a model fault: retry so an up-to-date
    # worker can take it (within the backend's budget).
    FailureSpec("WORKER_CONTRACT_MODE", True, "생성 서버가 아직 이 만들기 방식을 지원하지 않아요. 잠시 뒤 자동으로 다시 시도해요."),
)

CATALOG: dict[str, FailureSpec] = {spec.code: spec for spec in _SPECS}

#: The backend's `errorMessage` column and request validator stop at 500.
MAX_MESSAGE_CHARS = 500


def spec_for(code: str) -> FailureSpec:
    """Known codes resolve to their spec; an unknown code is a system fault."""
    return CATALOG.get(code) or FailureSpec(code, True, CATALOG["WORKER_INTERNAL_ERROR"].user_message)


def user_message(code: str, detail: str) -> str:
    """Player-facing sentence first, technical detail after, within the column limit."""
    head = spec_for(code).user_message
    if not detail:
        return head[:MAX_MESSAGE_CHARS]
    budget = MAX_MESSAGE_CHARS - len(head) - 3
    if budget <= 0:
        return head[:MAX_MESSAGE_CHARS]
    if len(detail) > budget:
        detail = detail[: budget - 1] + "…"
    return f"{head} ({detail})"
