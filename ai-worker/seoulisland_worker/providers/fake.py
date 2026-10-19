"""GPU-free provider used for contract tests and smoke runs.

Builds a crude but *plausible* car — body, cabin, four wheels — proportioned
from the input photographs, so everything downstream of generation (normalise,
convention checks, thumbnail, upload, complete payload) is exercised for real.
Deliberately deterministic: the same photographs always yield byte-identical
geometry, which is what lets the loop test assert exact dimensions.

Never imports torch. That is the whole point: `GENERATION_PROVIDER=fake` must
run on a laptop with no CUDA, no weights and no network.
"""

from __future__ import annotations

import logging
import time
from typing import TYPE_CHECKING

import numpy as np
import trimesh

from ..config import WorkerConfig
from . import ContentError, GeneratedMesh, GenerationParams

if TYPE_CHECKING:  # pragma: no cover - typing only
    from PIL.Image import Image

LOGGER = logging.getLogger(__name__)

#: Unitless like real Hunyuan output — `normalize` supplies the metres.
CABIN_HEIGHT = 0.55
BODY_HEIGHT = 0.45
WHEEL_RADIUS = 0.28
WHEEL_WIDTH = 0.18


class FakeProvider:
    """Deterministic stand-in for Hunyuan3D-2mv."""

    name = "fake"

    def __init__(self, config: WorkerConfig) -> None:
        self._config = config

    def load(self) -> None:
        LOGGER.info("fake provider ready (no GPU, no weights)")

    def generate(
        self, views: "dict[str, Image]", params: GenerationParams
    ) -> GeneratedMesh:
        roles = {role.upper(): image for role, image in views.items()}
        if "FRONT" not in roles:
            raise ContentError("a FRONT view is required to generate a vehicle")

        started = time.perf_counter()
        # A brief, configurable pause keeps the background heartbeat thread
        # meaningful in tests without slowing the suite down.
        if self._config.fake_delay_seconds > 0:
            time.sleep(self._config.fake_delay_seconds)

        front = roles["FRONT"]
        # Front photo width:height sets how wide the car is for its height.
        width = _clamp(front.width / max(front.height, 1), 0.6, 1.6)
        side = roles.get("LEFT") or roles.get("RIGHT")
        # A side photo, when present, sets how long it is; otherwise a sedan-ish
        # 2.4:1 length-to-height ratio.
        length = _clamp(side.width / max(side.height, 1), 1.6, 3.4) if side else 2.4

        mesh = _build_car(width=width, length=length)
        duration = time.perf_counter() - started
        return GeneratedMesh(
            mesh=mesh,
            metadata={
                "provider": self.name,
                "model": "fake-box-car",
                "modelVersion": "1",
                "device": "cpu",
                "views": sorted(roles),
                "vertexCount": int(len(mesh.vertices)),
                "faceCount": int(len(mesh.faces)),
                "shapeSeconds": round(duration, 3),
                "colorMode": "none",
                "aspect": {"width": round(width, 4), "length": round(length, 4)},
                **params.as_metadata(),
            },
        )


def _clamp(value: float, low: float, high: float) -> float:
    return float(min(max(value, low), high))


def _build_car(width: float, length: float) -> trimesh.Trimesh:
    """Y-up, facing +Z, sitting *off* the origin so normalisation has work."""
    parts: list[trimesh.Trimesh] = []

    body = trimesh.creation.box(extents=(width, BODY_HEIGHT, length))
    body.apply_translation((0.0, WHEEL_RADIUS + BODY_HEIGHT / 2, 0.0))
    parts.append(body)

    cabin = trimesh.creation.box(extents=(width * 0.86, CABIN_HEIGHT, length * 0.48))
    # Cabin sits behind the bonnet: the car faces +Z, so it shifts toward -Z.
    cabin.apply_translation(
        (0.0, WHEEL_RADIUS + BODY_HEIGHT + CABIN_HEIGHT / 2, -length * 0.08)
    )
    parts.append(cabin)

    # Wheel axles run along X, so the cylinders are rotated out of their
    # default Z alignment.
    axle = trimesh.transformations.rotation_matrix(np.pi / 2, (0.0, 1.0, 0.0))
    for sign_x in (-1.0, 1.0):
        for sign_z in (-1.0, 1.0):
            wheel = trimesh.creation.cylinder(
                radius=WHEEL_RADIUS, height=WHEEL_WIDTH, sections=16
            )
            wheel.apply_transform(axle)
            wheel.apply_translation(
                (sign_x * (width / 2 - WHEEL_WIDTH / 3), WHEEL_RADIUS, sign_z * length * 0.32)
            )
            parts.append(wheel)

    mesh = trimesh.util.concatenate(parts)
    # Push the whole car off the ground and off the origin, so a worker that
    # skipped normalisation would visibly fail the convention check.
    mesh.apply_translation((0.37, 0.21, -0.13))
    return mesh
