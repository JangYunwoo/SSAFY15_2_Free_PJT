"""Generation back-ends.

A provider turns a set of photographs into a raw mesh. It owns nothing else:
normalisation, thumbnails, uploads and job bookkeeping all live in the loop,
so swapping `hunyuan` for `fake` changes exactly one thing — whether a GPU is
required.
"""

from __future__ import annotations

import io
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, Callable, Protocol, runtime_checkable

if TYPE_CHECKING:  # pragma: no cover - typing only
    import numpy as np
    import trimesh
    from PIL.Image import Image

    from ..config import WorkerConfig


class ProviderError(RuntimeError):
    """Generation failed. `retryable` decides whether the backend requeues."""

    retryable = True
    code = "GENERATION_FAILED"


class ContentError(ProviderError):
    """The *inputs* are unusable; retrying the same job cannot help."""

    retryable = False
    code = "INVALID_INPUT"


class CapacityError(ProviderError):
    """Out of VRAM or similar resource exhaustion — worth another attempt."""

    retryable = True
    code = "GPU_OUT_OF_MEMORY"


def load_image(data: bytes) -> "Image":
    """Decode downloaded bytes into RGBA, raising a content error on garbage.

    Lives here rather than in a provider because both providers consume the
    same decoded images and only one of them is allowed to import torch.
    """
    from PIL import Image as PILImage, UnidentifiedImageError

    try:
        return PILImage.open(io.BytesIO(data)).convert("RGBA")
    except (UnidentifiedImageError, OSError, ValueError) as error:
        raise ContentError(f"input image could not be decoded: {error}") from error


@dataclass(frozen=True)
class GenerationParams:
    """Decode settings; defaults mirror `WorkerConfig`."""

    seed: int = 1234
    steps: int = 5
    octree: int = 256
    chunks: int = 8000
    guidance: float = 5.0
    include_color: bool = True
    max_faces: int = 40000
    generation_mode: str = "LEGACY"
    checkpoint: Callable[[], None] | None = field(default=None, repr=False, compare=False)

    @classmethod
    def from_config(cls, config: "WorkerConfig") -> "GenerationParams":
        return cls(
            seed=config.seed,
            steps=config.steps,
            octree=config.octree,
            chunks=config.chunks,
            guidance=config.guidance,
            include_color=config.include_color,
            max_faces=config.max_faces,
        )

    def as_metadata(self) -> dict[str, Any]:
        return {
            "seed": self.seed,
            "steps": self.steps,
            "octreeResolution": self.octree,
            "numChunks": self.chunks,
            "guidanceScale": self.guidance,
            "maxFaces": self.max_faces,
            **({"inputPolicy": "freeform-game-v1"} if self.generation_mode == "GAME_DESIGN" else {}),
            **({"inputPolicy": "native-photo-v2"} if self.generation_mode == "REALISTIC_PHOTO" else {}),
        }


@dataclass
class GeneratedMesh:
    """Raw model output, before any platform convention is applied.

    `vertex_colors` holds *linear* per-vertex colour when the photo-projection
    path ran. It is kept separate from the mesh because the normalise step
    must not touch it: it is indexed by vertex, and the transform preserves
    vertex order precisely so this array stays valid.

    `body_source` is ``"model"`` for a free-form shape the loop must put
    through the vehicle quality gate, ``"template"`` for the template car
    (`vehicle_template`), which is a car by construction.
    """

    mesh: "trimesh.Trimesh"
    metadata: dict[str, Any] = field(default_factory=dict)
    vertex_colors: "np.ndarray | None" = None
    body_source: str = "model"
    #: Primary-paint weight per vertex (`appearance.PAINT_ATTRIBUTE`). Only the
    #: template car knows its parts, so only it sets this; None = no paint contract.
    paint_weights: "np.ndarray | None" = None


@runtime_checkable
class GenerationProvider(Protocol):
    """What the loop requires of a generation back-end."""

    name: str

    def load(self) -> None:
        """Load weights once at boot, never per job."""

    def generate(
        self, views: "dict[str, Image]", params: GenerationParams
    ) -> GeneratedMesh:
        """Produce a mesh from role-keyed photographs (`FRONT` is required)."""


def create_provider(config: "WorkerConfig") -> GenerationProvider:
    """Build the provider named by `GENERATION_PROVIDER`.

    `hunyuan` is imported lazily so a worker running the fake provider — the
    whole point of which is to need no GPU — never imports torch.
    """
    if config.provider == "fake":
        from .fake import FakeProvider

        return FakeProvider(config)
    if config.provider == "hunyuan":
        from .hunyuan import HunyuanProvider

        return HunyuanProvider(config)
    raise ValueError(f"unknown provider {config.provider!r}")
