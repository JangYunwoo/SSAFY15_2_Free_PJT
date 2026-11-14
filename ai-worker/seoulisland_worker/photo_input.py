"""Measured foreground checks, not a vehicle classifier or fidelity score."""
from __future__ import annotations

from typing import Callable
import numpy as np
from PIL import Image
from .providers import ContentError

VERSION = "photo-input-v2"


class PhotoInputError(ContentError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def cutout(image: Image.Image, remove_background: Callable) -> tuple[Image.Image, dict]:
    rgba = image.convert("RGBA")
    alpha = np.asarray(rgba.getchannel("A"))
    method = "provided-alpha"
    # One transparent pixel is not evidence that the background was removed.
    if np.mean(alpha < 128) < .02:
        method = "u2net-cpu"
        try:
            rgba = remove_background(rgba.convert("RGB")).convert("RGBA")
        except Exception as error:
            raise PhotoInputError("INPUT_BACKGROUND_REMOVAL_FAILED", "배경을 분리하지 못했습니다. 배경과 차량이 구분되는 사진을 사용해 주세요.") from error
    alpha = np.asarray(rgba.getchannel("A"))
    mask = alpha > 127
    fraction = float(mask.mean())
    if fraction < .015 or mask.sum() < 64:
        raise PhotoInputError("INPUT_PHOTO_SUBJECT_TOO_SMALL", "차량이 충분히 보이지 않습니다. 더 크고 선명한 사진을 사용해 주세요.")
    if fraction > .98:
        raise PhotoInputError("INPUT_BACKGROUND_REMOVAL_FAILED", "배경을 충분히 분리하지 못했습니다. 다른 배경의 사진을 사용해 주세요.")
    ys, xs = np.where(mask)
    touches = sum((xs.min() == 0, xs.max() == rgba.width - 1, ys.min() == 0, ys.max() == rgba.height - 1))
    if touches >= 2:
        raise PhotoInputError("INPUT_PHOTO_EDGE_CONTACT", "피사체가 사진 테두리에 걸려 전체 모습을 확인하기 어렵습니다. 여백을 두고 촬영해 주세요.")
    # No automobile proportions, wheel count, colour fidelity or identity score.
    return rgba, {"version": VERSION, "method": method, "foregroundShare": round(fraction, 4),
                  "edgeContacts": int(touches), "identityVerified": False}
