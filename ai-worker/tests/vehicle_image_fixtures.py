"""Shared helpers for the photo analysis tests: contract, golden photos, synthetic scenes.

The golden photos and their expectations are the frozen Phase 0 fixtures in
`shared/vehicle-customization/fixtures/`; synthetic scenes for the extra
cases reuse the same drawing code (`tools/build_photo_fixtures.py`) so they
look like the goldens.
"""

from __future__ import annotations

import importlib.util
import io
import json
import sys
from functools import lru_cache
from typing import Any

import conftest  # noqa: F401  (puts the worker package on sys.path)
from PIL import Image

from seoulisland_worker.vehicle_image.candidates import JobTarget
from seoulisland_worker.vehicle_image.contract import Contract, load_contract

VEHICLE_ASSET_ID = "3f0c2a54-8d1e-4b6a-9c2f-0a1b2c3d4e5f"
TARGET = JobTarget(VEHICLE_ASSET_ID, "seoul-car", 1)

MIME_BY_EXTENSION = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp"}


def contract() -> Contract:
    return load_contract()


@lru_cache(maxsize=1)
def photo_cases() -> list[dict[str, Any]]:
    path = contract().root / "fixtures" / "photo-cases.v1.json"
    return json.loads(path.read_text(encoding="utf-8"))["cases"]


def photo_bytes(file: str) -> bytes:
    """`file` as written in photo-cases (``photos/red-car.jpg``)."""
    return (contract().root / "fixtures" / file).read_bytes()


def declared_mime(case: dict[str, Any]) -> str:
    return case.get("declaredMime") or MIME_BY_EXTENSION[case["file"].rsplit(".", 1)[1]]


@lru_cache(maxsize=1)
def fixture_tool() -> Any:
    """`shared/vehicle-customization/tools/build_photo_fixtures.py`, imported read-only."""
    path = contract().root / "tools" / "build_photo_fixtures.py"
    spec = importlib.util.spec_from_file_location("build_photo_fixtures", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    # The shared directory is read-only for this track: no __pycache__ in it.
    previous, sys.dont_write_bytecode = sys.dont_write_bytecode, True
    try:
        spec.loader.exec_module(module)
    finally:
        sys.dont_write_bytecode = previous
    return module


def encode(image: Image.Image, fmt: str = "PNG", **options: Any) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, fmt, **options)
    return buffer.getvalue()


def scene_bytes(body: tuple[int, int, int], *, fmt: str = "JPEG", seed: int = 21, **options: Any) -> bytes:
    """A golden-style side view of a car in `body` colour."""
    image = fixture_tool().scene(body, seed=seed, **options)
    return encode(image, fmt, quality=92) if fmt == "JPEG" else encode(image, fmt)
