"""Optional, local SDXL + Canny ControlNet image-to-image input correction.

No network model download, fallback image, or GPU initialization at import.
The runner advertises this capability only after load() succeeds. The original
is always kept separately; an inferred image is a suggestion, never a claim of
silhouette/colour fidelity. See docs/vehicle-input-correction.md.
"""
from __future__ import annotations

import hashlib
import io
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

VERSION = "game-input-sdxl-canny-v1"
# Existing game's rounded geometry, flat palette and readable silhouettes:
# frontend/src/vehicle/drawing3d/{chassis,look}.js; no passenger-car constraint.
PROMPT = (
    "A clean stylized game vehicle design, rounded low-poly game shapes, "
    "clear silhouette, clean outlines, flat saturated colours from the input, "
    "plain white background. Preserve the input subject and its distinctive "
    "features, proportions and view. A vehicle may be an animal, fish, robot "
    "or bus; preserve unusual shapes and absent wheels."
)
NEGATIVE = "text, watermark, extra objects, busy background, photorealistic lighting"


class CorrectionUnavailable(RuntimeError):
    pass


def canvas(image: Image.Image) -> Image.Image:
    """Opaque white, metadata-free 768-square letterbox, without stretching."""
    rgba = image.convert("RGBA")
    if min(rgba.size) < 64 or rgba.width * rgba.height > 16_000_000:
        raise ValueError("unsupported image dimensions")
    rgba.thumbnail((704, 704), Image.Resampling.LANCZOS)
    result = Image.new("RGB", (768, 768), "white")
    result.paste(rgba, ((768 - rgba.width) // 2, (768 - rgba.height) // 2), rgba.getchannel("A"))
    rgb = np.asarray(result)
    alpha = np.asarray(rgba.getchannel("A"))
    painted = alpha > 127 if alpha.min() < 127 else np.min(rgb, axis=2) < 240
    if np.count_nonzero(painted) < 100:
        raise ValueError("empty drawing")
    return result


class GameInputCorrector:
    def __init__(self, base_path: str, control_path: str) -> None:
        self.base_path = Path(base_path)
        self.control_path = Path(control_path)
        self.pipeline: Any = None

    def load(self) -> None:
        # Paths must be administrator-provisioned diffusers directories, never
        # a model id/URL supplied by an end user. No automatic weight downloads.
        if not (self.base_path / "model_index.json").is_file() or not (self.control_path / "config.json").is_file():
            raise CorrectionUnavailable("local SDXL/ControlNet weights are not installed")
        import torch
        from diffusers import ControlNetModel, StableDiffusionXLControlNetImg2ImgPipeline

        if not torch.cuda.is_available():
            raise CorrectionUnavailable("CUDA is required")
        control = ControlNetModel.from_pretrained(
            str(self.control_path), torch_dtype=torch.float16, local_files_only=True,
            use_safetensors=True,
        )
        pipeline = StableDiffusionXLControlNetImg2ImgPipeline.from_pretrained(
            str(self.base_path), controlnet=control, torch_dtype=torch.float16,
            local_files_only=True, use_safetensors=True,
        )
        pipeline.enable_model_cpu_offload()
        self.pipeline = pipeline  # publish only after all initialization succeeds

    def correct(self, image: Image.Image, *, checkpoint=lambda: None) -> tuple[bytes, dict]:
        if self.pipeline is None:
            raise CorrectionUnavailable("correction model is not ready")
        import cv2
        import torch

        source = canvas(image)
        seed = int.from_bytes(hashlib.sha256(source.tobytes()).digest()[:4], "big")
        gray = cv2.cvtColor(np.asarray(source), cv2.COLOR_RGB2GRAY)
        edge_pixels = cv2.Canny(gray, 100, 200)
        rgba = image.convert("RGBA")
        if rgba.getchannel("A").getextrema()[0] < 127:
            # White cut-out subjects disappear against the white conditioning
            # canvas unless their supplied silhouette is included as an edge.
            rgba.thumbnail((704, 704), Image.Resampling.LANCZOS)
            mask = Image.new("L", (768, 768), 0)
            mask.paste(rgba.getchannel("A"), ((768-rgba.width)//2, (768-rgba.height)//2))
            edge_pixels = np.maximum(edge_pixels, cv2.Canny(np.asarray(mask), 100, 200))
        edges = Image.fromarray(np.repeat(edge_pixels[..., None], 3, axis=2))

        def after_step(_pipeline, _step, _timestep, values):
            checkpoint()  # deadline/cancel/lease fencing at each diffusion step
            return values

        checkpoint()
        result = self.pipeline(
            prompt=PROMPT, negative_prompt=NEGATIVE, image=source, control_image=edges,
            strength=0.3, controlnet_conditioning_scale=1.0, num_inference_steps=30,
            guidance_scale=5.0, generator=torch.Generator("cpu").manual_seed(seed),
            callback_on_step_end=after_step,
        ).images[0]
        checkpoint()
        output = io.BytesIO()
        result.convert("RGB").save(output, format="PNG")
        return output.getvalue(), {
            "version": VERSION, "method": "generative-img2img-controlnet",
            "seed": seed, "steps": 30, "strength": 0.3, "visualQualityVerified": False,
        }
