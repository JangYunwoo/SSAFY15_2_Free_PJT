"""Optional Hunyuan 2.0 Paint ALBEDO texture, never PBR reconstruction.

Imports/initialization are lazy and require already provisioned local weights.
No fallback texture, remote URL, inference or model download occurs at import.
"""
from pathlib import Path
from typing import Any
import inspect
import sys
import numpy as np
from .providers import ProviderError
from .glb_check import RejectedOutput

VERSION = "hunyuan-paint-albedo-v1"
SUBFOLDER = "hunyuan3d-paint-v2-0-turbo"

class PhotoTextureNotReady(ProviderError):
    code = "PHOTO_TEXTURE_NOT_READY"


class _CheckpointPipeline:
    def __init__(self, original, checkpoint):
        self.original = original
        self.checkpoint = checkpoint

    def __getattr__(self, name):
        return getattr(self.original, name)

    def __call__(self, *args, **kwargs):
        def after_step(_pipeline, _step, _timestep, values):
            self.checkpoint()
            return values
        self.checkpoint()
        kwargs["callback_on_step_end"] = after_step
        return self.original(*args, **kwargs)


class PhotoTexture:
    def __init__(self, path: str, low_vram: bool):
        self.path = Path(path)
        self.low_vram = low_vram
        self.pipeline: Any = None

    def load(self):
        # Passing a missing path to upstream from_pretrained would interpret it
        # as a Hub ID and download. Refuse before importing its CUDA extensions.
        if not all((self.path / name / "model_index.json").is_file()
                   for name in ("hunyuan3d-delight-v2-0", SUBFOLDER)):
            raise ProviderError("local Hunyuan Paint/Delight weights are not installed")
        from hy3dgen.texgen import Hunyuan3DPaintPipeline
        pipeline = Hunyuan3DPaintPipeline.from_pretrained(str(self.path.resolve()), subfolder=SUBFOLDER)
        models = getattr(pipeline, "models", {})
        if not isinstance(models, dict) or not {"delight_model", "multiview_model"}.issubset(models):
            raise ProviderError("unsupported photo texture pipeline layout")
        for model in models.values():
            inner = getattr(model, "pipeline", None)
            if inner is None or "callback_on_step_end" not in inspect.signature(inner.__call__).parameters:
                raise ProviderError("photo texture pipeline lacks bounded step callbacks")
        if self.low_vram:
            pipeline.enable_model_cpu_offload()
        self.pipeline = pipeline

    def paint(self, mesh, reference, *, checkpoint=lambda: None):
        if self.pipeline is None:
            raise ProviderError("photo texture model is not ready")
        models = getattr(self.pipeline, "models", {})
        originals = []
        try:
            if isinstance(models, dict):
                for model in models.values():
                    original = model.pipeline
                    originals.append((model, original))
                    model.pipeline = _CheckpointPipeline(original, checkpoint)
            checkpoint()
            result = self.pipeline(mesh, image=reference)
            checkpoint()
        finally:
            for model, original in originals:
                model.pipeline = original
                for hook in getattr(original, "_all_hooks", []):
                    hook.offload()
            torch = sys.modules.get("torch")
            if torch is not None and torch.cuda.is_available():
                torch.cuda.empty_cache()
        uv = getattr(getattr(result, "visual", None), "uv", None)
        if getattr(getattr(result, "visual", None), "kind", None) != "texture" or uv is None:
            raise RejectedOutput("OUTPUT_GLB_CORRUPT", "photo texture pipeline returned no UV texture")
        if np.asarray(uv).shape != (len(result.vertices), 2) or not np.isfinite(uv).all():
            raise RejectedOutput("OUTPUT_NON_FINITE", "photo texture pipeline returned invalid UVs")
        material = result.visual.material
        image = getattr(material, "baseColorTexture", None)
        if image is None:
            image = getattr(material, "image", None)
        if image is None:
            raise RejectedOutput("OUTPUT_GLB_CORRUPT", "photo texture pipeline returned no albedo image")
        return result
