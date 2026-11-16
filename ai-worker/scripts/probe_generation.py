"""Offline generation probe: run the provider directly, never the backend queue.

Loads the model once and runs every case in a plan file, so code or setting
comparisons share one model load. For each case it writes the GLB, four
thumbnails (front · left · right · back) and a montage, plus `metrics.json`
(timings, GPU peak, settings, source version). Used for 1116 기능 4 (side
mirror before/after) and 기능 5 (quality settings).

    python scripts/probe_generation.py --plan plan.json --out results/run1 [--source /path/to/ai-worker]

plan.json:
    {"cases": [{"name": "cat-bus", "mode": "GAME_DESIGN", "seed": 1234,
                "views": {"FRONT": "inputs/cat.png", "LEFT": "inputs/bus.png"},
                "steps": 5, "octree": 256}]}

`--source` points at the ai-worker checkout to import (the "before" code for a
comparison), so the running worker's files are never touched. Nothing here
contacts the backend or needs a worker credential.
"""
from __future__ import annotations

import argparse
import dataclasses
import io
import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

#: Thumbnail cameras. Frame: front +Z, up +Y, the car's left side is +X.
VIEWS = {"front": 0.0, "left": 90.0, "right": -90.0, "back": 180.0}
PITCH = 12.0


class GpuSampler:
    """nvidia-smi memory.used every 0.5 s (misses sub-second spikes; torch peak is recorded too)."""

    def __init__(self) -> None:
        self.peak_mib = 0
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, daemon=True)

    def _run(self) -> None:
        while not self._stop.is_set():
            try:
                out = subprocess.check_output(["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
                                              text=True, timeout=5)
                self.peak_mib = max(self.peak_mib, int(out.strip().splitlines()[0]))
            except (OSError, ValueError, subprocess.SubprocessError, IndexError):
                pass
            self._stop.wait(0.5)

    def __enter__(self) -> "GpuSampler":
        self._thread.start()
        return self

    def __exit__(self, *exc) -> None:  # noqa: ANN002
        self._stop.set()
        self._thread.join(timeout=2)


def montage(pngs: dict[str, bytes]) -> bytes:
    from PIL import Image, ImageDraw

    tiles = {name: Image.open(io.BytesIO(data)).convert("RGBA") for name, data in pngs.items()}
    size = next(iter(tiles.values())).size
    sheet = Image.new("RGBA", (size[0] * 2, size[1] * 2 + 20), (255, 255, 255, 255))
    for index, name in enumerate(VIEWS):
        x, y = (index % 2) * size[0], (index // 2) * (size[1] + 10)
        sheet.alpha_composite(tiles[name], (x, y + 10))
        ImageDraw.Draw(sheet).text((x + 4, y), name, fill=(0, 0, 0, 255))
    out = io.BytesIO()
    sheet.save(out, format="PNG")
    return out.getvalue()


def source_version(source: Path) -> str:
    try:
        return subprocess.check_output(["git", "-C", str(source), "rev-parse", "HEAD"], text=True, timeout=5).strip()
    except (OSError, subprocess.SubprocessError):
        stamp = source / "SOURCE_VERSION"
        return stamp.read_text(encoding="utf-8").strip() if stamp.is_file() else "unknown"


def run_case(provider, case: dict, base: Path, out: Path, defaults) -> dict:  # noqa: ANN001
    import numpy as np
    from PIL import Image

    from seoulisland_worker.normalize import normalize_vehicle
    from seoulisland_worker.palette import stylize_colors
    from seoulisland_worker.photo_colors import export_color_glb
    from seoulisland_worker.providers import GenerationParams
    from seoulisland_worker.thumbnail import render_thumbnail

    mode = case.get("mode", "GAME_DESIGN")
    views = {role.upper(): Image.open(base / path).convert("RGBA") for role, path in case["views"].items()}
    params = dataclasses.replace(
        GenerationParams.from_config(defaults), generation_mode=mode, seed=int(case.get("seed", 1234)),
        steps=int(case.get("steps", defaults.steps)), octree=int(case.get("octree", defaults.octree)),
        guidance=float(case.get("guidance", defaults.guidance)))
    metrics: dict = {"name": case["name"], "mode": mode, "views": case["views"], "settings": params.as_metadata()}
    try:
        import torch
        torch.cuda.reset_peak_memory_stats()
    except Exception:  # noqa: BLE001 — fake provider / no GPU
        torch = None
    started = time.perf_counter()
    with GpuSampler() as sampler:
        generated = provider.generate(views, params)
        generated_at = time.perf_counter()
        if mode in ("GAME_DESIGN", "REALISTIC_PHOTO"):
            mesh, size = normalize_vehicle(generated.mesh, defaults.target_car_length_m, preserve_proportions=True)
        else:
            mesh, size = normalize_vehicle(generated.mesh, defaults.target_car_length_m, max_width_ratio=defaults.max_width_ratio)
        colors = generated.vertex_colors
        if colors is not None and mode != "REALISTIC_PHOTO":
            colors, _ = stylize_colors(colors, None)
        glb = export_color_glb(mesh, colors, extras={"probe": case["name"]})
        finished = time.perf_counter()
    case_dir = out / case["name"]
    case_dir.mkdir(parents=True, exist_ok=True)
    (case_dir / "model.glb").write_bytes(glb)
    pngs = {}
    for name, yaw in VIEWS.items():
        pngs[name] = render_thumbnail(mesh, vertex_colors=colors, yaw_degrees=yaw, pitch_degrees=PITCH,
                                      stylize=mode != "REALISTIC_PHOTO")
        (case_dir / f"{name}.png").write_bytes(pngs[name])
    (case_dir / "montage.png").write_bytes(montage(pngs))
    metrics.update(
        generateSeconds=round(generated_at - started, 3),
        totalToGlbSeconds=round(finished - started, 3),
        gpuPeakObservedMiB=sampler.peak_mib,
        torchPeakReservedMiB=round(torch.cuda.max_memory_reserved() / 2**20) if torch is not None and torch.cuda.is_available() else None,
        faces=int(len(mesh.faces)), glbBytes=len(glb),
        sizeM={"length": round(size.length_m, 3), "width": round(size.width_m, 3), "height": round(size.height_m, 3)},
        providerMetadata={k: v for k, v in generated.metadata.items() if isinstance(v, (str, int, float, bool, list))},
    )
    (case_dir / "metrics.json").write_text(json.dumps(metrics, ensure_ascii=False, indent=2), encoding="utf-8")
    return metrics


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--plan", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--source", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--provider", default="hunyuan", choices=("hunyuan", "fake"))
    parser.add_argument("--subfolder", default=None, help="Hunyuan DiT subfolder (e.g. non-turbo); default keeps the worker's")
    parser.add_argument("--photo-texture", action="store_true", help="load PHOTO_TEXTURE (REALISTIC_PHOTO texture model)")
    args = parser.parse_args(argv)

    sys.path.insert(0, str(args.source.resolve()))
    from seoulisland_worker.config import WorkerConfig

    config = dataclasses.replace(
        WorkerConfig(), provider=args.provider, hunyuan_repo=os.environ.get("HUNYUAN_REPO", ""),
        low_vram=os.environ.get("LOW_VRAM", "true").lower() != "false",
        photo_texture_enabled=args.photo_texture, photo_texture_path=os.environ.get("PHOTO_TEXTURE_PATH", ""))
    plan = json.loads(args.plan.read_text(encoding="utf-8"))
    args.out.mkdir(parents=True, exist_ok=True)
    summary: dict = {"source": str(args.source), "sourceVersion": source_version(args.source),
                     "provider": args.provider, "lowVram": config.low_vram, "photoTexture": args.photo_texture,
                     "backendContacted": False, "cases": []}
    load_started = time.perf_counter()
    if args.provider == "fake":
        from seoulisland_worker.providers.fake import FakeProvider
        provider = FakeProvider(config)
    else:
        from seoulisland_worker.providers import hunyuan
        if args.subfolder:
            hunyuan.SUBFOLDER = args.subfolder
        summary["subfolder"] = hunyuan.SUBFOLDER
        provider = hunyuan.HunyuanProvider(config)
    provider.load()
    summary["modelLoadSeconds"] = round(time.perf_counter() - load_started, 3)
    for case in plan["cases"]:
        try:
            summary["cases"].append(run_case(provider, case, args.plan.parent, args.out, config))
        except Exception as error:  # noqa: BLE001 — record OOM / failure and continue with the next case
            summary["cases"].append({"name": case.get("name"), "failed": type(error).__name__, "message": str(error)[:300]})
        (args.out / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({c.get("name"): c.get("totalToGlbSeconds", c.get("failed")) for c in summary["cases"]}, ensure_ascii=False))
    return 0 if all("failed" not in c for c in summary["cases"]) else 1


if __name__ == "__main__":
    sys.exit(main())
