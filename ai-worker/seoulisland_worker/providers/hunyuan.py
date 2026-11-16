"""Hunyuan3D-2mv on the local GPU.

Ported from `3-design/tools/hunyuan-local/server.py`. The HTTP layer of that
script is gone — the Spring backend owns job state — but the model handling is
deliberately unchanged, because each of those lines was earned against this
checkpoint:

  * `enable_flashvdm()` and the turbo subfolder, matching what the public
    Space serves (`server.py:47-69`);
  * the low-VRAM `pipeline.components` / `pipeline.device` fix-ups, without
    which upstream's standalone pipeline crashes under CPU offload — needed on
    this box's 8 GB RTX 4060;
  * the rembg `u2net` session pinned to the CPU provider, so background
    removal never competes with the diffusion model for VRAM
    (`server.py:105-109`);
  * the `_all_hooks` offload plus `torch.cuda.empty_cache()` after every
    generation (`server.py:149-151`) — skipping it leaks VRAM across jobs, and
    this process is long-lived, which the reference script was not.

The weights live in the Hugging Face cache and the `hy3dgen` package comes
from a checkout of https://github.com/Tencent-Hunyuan/Hunyuan3D-2 placed on
`sys.path` (`HUNYUAN_REPO`). Neither is installed on the development machine —
see `ERR-20261019-004` and the README's limitation section.
"""

from __future__ import annotations

import logging
import os
import sys
import time
from pathlib import Path
from typing import TYPE_CHECKING, Any

import numpy as np

from ..config import WorkerConfig
from ..frame import align_to_drawing
from ..heading import orient_drawing
from . import CapacityError, ContentError, GeneratedMesh, GenerationParams, ProviderError

if TYPE_CHECKING:  # pragma: no cover - typing only
    from PIL.Image import Image

LOGGER = logging.getLogger(__name__)

MODEL = "tencent/Hunyuan3D-2mv"
SUBFOLDER = "hunyuan3d-dit-v2-mv-turbo"

#: Hunyuan names views from the *image's* point of view: its "left" shows the
#: subject facing image-left, which is the subject's own right-hand side. The
#: reference client performs the same swap when posting to the local server
#: (`3-design/src/generate/local.ts:36`).
ROLE_TO_HUNYUAN = {"FRONT": "front", "BACK": "back", "LEFT": "right", "RIGHT": "left"}
VIEW_KEYS = ("front", "left", "back", "right")


class HunyuanProvider:
    """One pipeline, loaded once, reused for every job in this process."""

    name = "hunyuan"

    def __init__(self, config: WorkerConfig) -> None:
        self._config = config
        self._pipeline: Any = None
        self._device = "unknown"
        self._remove_background: Any = None
        self._heading: Any = None
        self._photo_inputs: dict[str, Any] = {}
        self._photo_texture: Any = None
        self._mirrored: list[str] = []

    # ------------------------------------------------------------------ boot

    def _prepare_environment(self) -> None:
        """Mirror the reference script's env preamble (`server.py:93-99`)."""
        root = Path(self._config.hunyuan_repo).resolve().parent
        os.environ.setdefault("HF_HOME", str(root / "cache" / "huggingface"))
        os.environ.setdefault("HY3DGEN_MODELS", str(root / "models"))
        os.environ.setdefault("U2NET_HOME", str(root / "models" / "rembg"))
        os.environ.setdefault("HF_HUB_DISABLE_IMPLICIT_TOKEN", "1")
        # rembg's remove() uses ONNX masks with alpha_matting=False. Avoid
        # compiling the unused pymatting kernels on first launch; PyTorch
        # inference is unaffected.
        os.environ.setdefault("NUMBA_DISABLE_JIT", "1")

    def load(self) -> None:
        repo = Path(self._config.hunyuan_repo)
        if not repo.is_dir():
            raise ProviderError(
                f"HUNYUAN_REPO {repo} is not a directory; clone "
                "https://github.com/Tencent-Hunyuan/Hunyuan3D-2 first (see README)"
            )
        self._prepare_environment()
        resolved = str(repo.resolve())
        if resolved not in sys.path:
            sys.path.insert(0, resolved)

        import torch

        # Checked before importing hy3dgen: there is no CPU fallback, and the
        # import alone takes long enough to bury the real reason.
        if not torch.cuda.is_available():
            raise ProviderError(
                "no CUDA GPU found (torch.cuda.is_available() == False); this provider "
                "only runs on an NVIDIA GPU — run `python -m seoulisland_worker.gpu_check`"
            )

        from hy3dgen.shapegen import Hunyuan3DDiTFlowMatchingPipeline

        LOGGER.info("loading %s/%s (low_vram=%s)", MODEL, SUBFOLDER, self._config.low_vram)
        low_vram = self._config.low_vram
        pipeline = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(
            MODEL,
            subfolder=SUBFOLDER,
            variant="fp16",
            device="cpu" if low_vram else "cuda",
        )
        pipeline.enable_flashvdm()
        if low_vram:
            # Upstream's standalone pipeline does not inherit DiffusionPipeline's
            # components property; its offload helper nevertheless expects it.
            pipeline.components = {
                "conditioner": pipeline.conditioner,
                "model": pipeline.model,
                "vae": pipeline.vae,
            }
            pipeline.enable_model_cpu_offload()
            # Tensors are prepared on the execution GPU while hooks move modules.
            pipeline.device = torch.device("cuda:0")

        self._pipeline = pipeline
        self._device = torch.cuda.get_device_name(0)

        from rembg import new_session, remove

        # Pin the classic rembg model rather than following changed package defaults.
        session = new_session("u2net", providers=["CPUExecutionProvider"])
        self._remove_background = lambda image: remove(
            image, session=session, bgcolor=[255, 255, 255, 0]
        )
        if self._config.photo_texture_enabled:
            from ..photo_texture import PhotoTexture
            texture = PhotoTexture(self._config.photo_texture_path, self._config.low_vram)
            try:
                texture.load()
                self._photo_texture = texture
            except Exception:
                # Separate capability: GAME_DESIGN/LEGACY remain usable.
                LOGGER.warning("photo texture unavailable: initialization failed")
        LOGGER.info("shape pipeline ready on %s", self._device)

    @property
    def vehicle_capabilities(self) -> dict[str, Any]:
        ready = self._pipeline is not None and self._remove_background is not None
        photo = ready and (self._photo_texture is not None if self._config.photo_texture_enabled else self._config.include_color)
        return {"LEGACY": ready, "GAME_DESIGN": ready and self._config.include_color, "REALISTIC_PHOTO": photo,
                "photoMaterial": ("hunyuan-paint-albedo-v1" if self._photo_texture else "unavailable") if self._config.photo_texture_enabled else "vertex-color-projection-v2",
                "pbrReconstruction": False}

    @property
    def device(self) -> str:
        return self._device

    @staticmethod
    def _cleanup(mesh: Any, max_faces: int, *, preserve_components: bool = False) -> tuple[Any, dict[str, Any]]:
        """Drop floaters (keeping wheels), then upstream's sliver removal and decimation.

        Upstream's `FloaterRemover` deletes every component under 0.5 % of the
        faces, which can include a separately modelled wheel; ours applies the
        same rule but spares components in the wheel zone (`vehicle_quality`).
        """
        from hy3dgen.shapegen import DegenerateFaceRemover, FaceReducer

        from ..vehicle_quality import remove_floaters

        if preserve_components:
            info = {"cleanupPolicy": "preserve-free-form-components"}
        else:
            mesh, info = remove_floaters(mesh)
        mesh = DegenerateFaceRemover()(mesh)
        if len(mesh.faces) > max_faces:
            mesh = FaceReducer()(mesh, max_facenum=max_faces)
        return mesh, info

    # ----------------------------------------------------------------- views

    def decode_views(self, views: "dict[str, Image]", *, generation_mode: str = "LEGACY") -> "dict[str, Image]":
        """Map backend roles onto Hunyuan's names and cut out opaque photos.

        An image that already carries an alpha cut-out is passed through; a
        fully opaque photograph is segmented with rembg, exactly as the
        reference server does (`server.py:72-87`).
        """
        self._heading = None
        self._photo_inputs = {}
        self._mirrored = []
        images: dict[str, Image] = {}
        for role, image in views.items():
            key = ROLE_TO_HUNYUAN.get(role.upper())
            if key is None:
                continue
            rgba = image.convert("RGBA")
            if generation_mode == "REALISTIC_PHOTO":
                from ..photo_input import cutout
                def remove_photo_background(source):
                    if self._remove_background is None:
                        raise ProviderError("background model is not ready")
                    return self._remove_background(source)
                rgba, diagnostic = cutout(rgba, remove_photo_background)
                self._photo_inputs[role] = diagnostic
            elif rgba.getchannel("A").getextrema()[0] == 255:
                if self._remove_background is None:
                    raise ProviderError("provider.load() has not run")
                rgba = self._remove_background(rgba.convert("RGB"))
            images[key] = rgba
        if "front" not in images:
            raise ContentError("a FRONT view is required to generate a vehicle")
        if len(images) == 1:
            # A lone image is the garage drawing, and the garage asks players to
            # draw the car from the side. Fed in as "front", the model has to
            # invent the length and makes it as wide as the drawing — a square
            # car the backend rejects. As the side view it invents the width.
            # In that view image-left becomes the front (+Z), so a drawing
            # whose nose points right is mirrored first (see `heading`).
            if generation_mode in ("GAME_DESIGN", "REALISTIC_PHOTO"):
                return {"left": images["front"]}
            drawing, self._heading = orient_drawing(images["front"])
            return {"left": drawing}
        # FRONT + one side: the other side is the given side mirrored (a player's
        # own second side or BACK photo always wins). Both the shape model and
        # the colour projection see it, so the far side is neither a black hole
        # nor a smear of the front design (1116 기능 4).
        from ..side_mirror import complete_sides
        images, self._mirrored = complete_sides(images)
        # Preserve the model's preferred ordering for reproducibility.
        return {key: images[key] for key in VIEW_KEYS if key in images}

    # ------------------------------------------------------------- inference

    def generate(
        self, views: "dict[str, Image]", params: GenerationParams
    ) -> GeneratedMesh:
        if self._pipeline is None:
            raise ProviderError("provider.load() has not run")
        if params.generation_mode == "REALISTIC_PHOTO" and self._config.photo_texture_enabled and self._photo_texture is None:
            from ..photo_texture import PhotoTextureNotReady
            raise PhotoTextureNotReady("photo texture model initialization did not succeed")
        import torch

        images = self.decode_views(views, generation_mode=params.generation_mode)
        started = time.time()
        try:
            mesh = self._pipeline(
                image=images,
                num_inference_steps=int(params.steps),
                octree_resolution=int(params.octree),
                num_chunks=int(params.chunks),
                guidance_scale=float(params.guidance),
                generator=torch.manual_seed(int(params.seed)),
                output_type="trimesh",
            )[0]
            for hook in getattr(self._pipeline, "_all_hooks", []):
                hook.offload()
            torch.cuda.empty_cache()
        except torch.cuda.OutOfMemoryError as error:
            torch.cuda.empty_cache()
            raise CapacityError(
                "GPU ran out of memory; restart the worker with LOW_VRAM=true "
                "or lower OCTREE"
            ) from error
        shape_seconds = time.time() - started

        # The raw marching-cubes surface is ~500k triangles, far over the
        # backend's polygon budget. Reduce it here, *before* colour transfer,
        # because the colour array is indexed by the final vertex set.
        raw_faces = int(len(mesh.faces))
        started = time.time()
        mesh, floaters = self._cleanup(mesh, int(params.max_faces),
                                       preserve_components=params.generation_mode in ("GAME_DESIGN", "REALISTIC_PHOTO"))
        reduce_seconds = time.time() - started

        # A lone garage drawing: turn the mesh so the drawing faces the "left"
        # camera with image-left at +Z, which colour projection and
        # `normalize` both rely on. Hunyuan does not return it that way (see
        # `frame`). Before colour transfer, so the colours land on the right faces.
        frame: dict[str, Any] = {}
        if list(images) == ["left"]:
            mesh, frame = align_to_drawing(mesh, np.asarray(images["left"].getchannel("A")) > 127)

        metadata: dict[str, Any] = {
            "provider": self.name,
            "model": MODEL,
            "modelVersion": SUBFOLDER,
            "device": self._device,
            "lowVram": self._config.low_vram,
            "views": list(images),
            **({"mirroredViews": list(self._mirrored)} if self._mirrored else {}),
            "vertexCount": int(len(mesh.vertices)),
            "faceCount": int(len(mesh.faces)),
            "shapeSeconds": round(shape_seconds, 3),
            "rawFaceCount": raw_faces,
            "reduceSeconds": round(reduce_seconds, 3),
            **floaters,
            **params.as_metadata(),
            **(self._heading.as_metadata() if self._heading is not None else {}),
            **frame,
            **({"photoInputs": self._photo_inputs, "headingPolicy": "image-left-is-positive-z", "headingVerified": False}
               if params.generation_mode == "REALISTIC_PHOTO" else {}),
        }

        if params.generation_mode == "REALISTIC_PHOTO" and self._photo_texture is not None:
            started = time.time()
            try:
                # Shape supports multiple calibrated roles. Paint 2.0 uses one
                # reference here; do not claim calibrated multiview texturing.
                mesh = self._photo_texture.paint(mesh, next(iter(images.values())), checkpoint=params.checkpoint or (lambda: None))
            except torch.cuda.OutOfMemoryError as error:
                torch.cuda.empty_cache()
                raise CapacityError("photo texture GPU memory exhausted") from error
            from ..photo_texture import VERSION as TEXTURE_VERSION
            metadata.update(materialMode=TEXTURE_VERSION, colorMode="uv-albedo-texture",
                            textureModel="tencent/Hunyuan3D-2", textureModelVersion="hunyuan3d-paint-v2-0-turbo",
                            textureSeconds=round(time.time()-started,3), textureReference="first-input",
                            pbrReconstruction=False, unseenSurfaces="model-estimated",
                            faceCount=int(len(mesh.faces)), vertexCount=int(len(mesh.vertices)))
            return GeneratedMesh(mesh=mesh, metadata=metadata, body_source="model")

        colors = None
        if params.include_color:
            from ..photo_colors import project_colors
            from ..side_mirror import back_from_sides

            started = time.time()
            projection, fill = (images, None) if params.generation_mode == "REALISTIC_PHOTO" else self._projection_views(images)
            try:
                colors, info = project_colors(mesh, projection, fill=fill,
                                            strict_mask=params.generation_mode == "REALISTIC_PHOTO",
                                            back_from_sides=back_from_sides(projection))
            except ValueError as error:
                if params.generation_mode == "REALISTIC_PHOTO":
                    from ..photo_input import PhotoInputError
                    raise PhotoInputError("INPUT_PHOTO_COLOR_UNAVAILABLE", "사진에서 색을 확인할 표면을 찾지 못했습니다. 다른 사진을 사용해 주세요.") from error
                # No surface was observed in any photograph. The loop paints
                # the drawing's main colour instead and records why, so the
                # car is never silently grey.
                LOGGER.warning("photo colour transfer skipped: %s", error)
                metadata["colorMode"] = "none"
                metadata["colorSkippedReason"] = str(error)
            else:
                metadata["colorMode"] = "photo-projection"
                metadata["colorCoverage"] = round(float(info["coverage"]), 4)
                metadata["colorViews"] = info["views"]
                metadata["colorFill"] = "main-color" if fill is not None else "nearest"
                metadata["colorSeconds"] = round(time.time() - started, 3)
                if "backFill" in info:
                    metadata["colorBackFill"] = info["backFill"]
                    metadata["colorBackFilledShare"] = info["backFilledShare"]
                if params.generation_mode == "REALISTIC_PHOTO":
                    metadata.update(materialMode="vertex-color-projection-v2", pbrReconstruction=False,
                                    unseenSurfaces="nearest-observed-estimate", mirroredViewInvented=bool(self._mirrored))
        else:
            metadata["colorMode"] = "disabled"

        LOGGER.info(
            "generated %d triangles (raw %d) from %s in %.1fs",
            len(mesh.faces),
            raw_faces,
            "/".join(images),
            shape_seconds,
        )
        return GeneratedMesh(mesh=mesh, metadata=metadata, vertex_colors=colors, body_source="model")

    @staticmethod
    def _projection_views(images: "dict[str, Image]") -> "tuple[dict[str, Image], Any]":
        """Views to project colour from, and the colour for surfaces none of them sees.

        A lone garage drawing shows one side. The car's other side is the
        same design seen from the other way, so the mirrored drawing is
        projected as the "right" view; roof, bonnet and ends take the
        drawing's main colour instead of a nearest-colour smear.
        """
        if list(images) != ["left"]:
            return images, None
        from PIL import ImageOps

        from ..drawing import EmptyDrawing, read_drawing
        from ..palette import srgb_to_linear

        drawing = images["left"]
        try:
            main = read_drawing(drawing, orient=False).main_srgb
        except EmptyDrawing:
            return images, None
        return {"left": drawing, "right": ImageOps.mirror(drawing)}, srgb_to_linear(np.asarray(main))
