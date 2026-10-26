"""GPU-free provider used for contract tests and smoke runs.

Returns the template car (`vehicle_template`) painted with the FRONT drawing,
so everything downstream of generation — palette, normalise, convention and
GLB checks, coloured thumbnail, upload, complete payload — runs on a car that
looks like the player's drawing instead of a grey box. It is exactly what the
Hunyuan path falls back to, so a smoke run with this provider shows what a
player gets when the model's guess is rejected.

Deterministic: the same drawing always yields byte-identical geometry and
colours. Never imports torch: `GENERATION_PROVIDER=fake` must run on a laptop
with no CUDA, no weights and no network.
"""

from __future__ import annotations

import logging
import time
from typing import TYPE_CHECKING

import numpy as np
import trimesh

from ..config import WorkerConfig
from ..drawing import EmptyDrawing, read_drawing
from ..vehicle_template import build_template_car
from . import ContentError, GeneratedMesh, GenerationParams

if TYPE_CHECKING:  # pragma: no cover - typing only
    from PIL.Image import Image

LOGGER = logging.getLogger(__name__)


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

        try:
            drawing = read_drawing(roles["FRONT"])
        except EmptyDrawing as error:
            raise ContentError(f"no car found in the drawing: {error}") from error
        car = build_template_car(drawing, design=params.include_color)
        duration = time.perf_counter() - started
        return GeneratedMesh(
            mesh=car.mesh,
            metadata={
                "provider": self.name,
                "model": "fake-template-car",
                "modelVersion": "2",
                "device": "cpu",
                "views": sorted(roles),
                "vertexCount": int(len(car.mesh.vertices)),
                "faceCount": int(len(car.mesh.faces)),
                "shapeSeconds": round(duration, 3),
                **car.metadata(),
                **params.as_metadata(),
            },
            vertex_colors=car.linear_colors if params.include_color else None,
            # FAKE_BODY=model: the same car as a fused model body (no part labels, no paint mask), like a real provider
            body_source="model" if self._config.fake_body == "model" else "template",
            paint_weights=None if self._config.fake_body == "model" else car.paint_weights,
        )


def _build_car(width: float = 1.0, length: float = 2.4) -> trimesh.Trimesh:
    """An unpainted template car, `length` long and `width` wide, off the origin.

    For tests that need a valid car mesh; the offset makes a test that skips
    normalisation fail the convention checks visibly.
    """
    mesh = build_template_car(None, design=False).mesh.copy()
    span = np.ptp(np.asarray(mesh.vertices), axis=0)
    mesh.apply_transform(np.diag([width / span[0], length / span[2], length / span[2], 1.0]))
    mesh.apply_translation((0.37, 0.21, -0.13))
    return mesh
