"""Read the frozen Customization v1 contract from `shared/vehicle-customization/`.

The frontend, the backend and this worker all read the *same* files; the
worker never carries its own copy of a limit, a progress value or the schema.
The directory is found relative to this package (``ai-worker/`` sits next to
``shared/`` in the repository) unless ``VEHICLE_CUSTOMIZATION_DIR`` points
somewhere else — a container that copies only ``ai-worker/`` must set it.

Everything is loaded once and cached: the files are immutable for the life of
a process (changing them is a contract change, which means a redeploy).
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

#: Environment override for the shared contract directory.
SHARED_DIR_ENV = "VEHICLE_CUSTOMIZATION_DIR"

#: ``ai-worker/seoulisland_worker/vehicle_image/contract.py`` → repository root.
_REPO_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_SHARED_DIR = _REPO_ROOT / "shared" / "vehicle-customization"


class ContractUnavailable(RuntimeError):
    """The shared contract files are missing or unreadable — a deployment fault."""


def shared_dir() -> Path:
    """The directory holding ``contract.v1.json`` and friends."""
    override = (os.environ.get(SHARED_DIR_ENV) or "").strip()
    return Path(override) if override else DEFAULT_SHARED_DIR


def _read_json(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ContractUnavailable(f"cannot read contract file {path.name}: {error}") from error


@dataclass(frozen=True)
class PhotoLimits:
    """`limits.photoAnalysis`, possibly narrowed by the claim's own `limits`."""

    mime_types: tuple[str, ...]
    max_bytes: int
    min_side_px: int
    max_pixels: int
    working_long_side_px: int

    def merged(self, claim_limits: dict[str, Any] | None) -> "PhotoLimits":
        """Apply the per-job limits the backend sent with the claim.

        The claim is authoritative for the three numbers it carries; the MIME
        allowlist and working size only exist in the contract file.
        """
        raw = claim_limits or {}

        def pick(key: str, current: int) -> int:
            value = raw.get(key)
            if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
                return current
            return value

        return PhotoLimits(
            mime_types=self.mime_types,
            max_bytes=pick("maxBytes", self.max_bytes),
            min_side_px=pick("minSidePx", self.min_side_px),
            max_pixels=pick("maxPixels", self.max_pixels),
            working_long_side_px=self.working_long_side_px,
        )


@dataclass(frozen=True)
class Contract:
    """The parts of the shared contract the analysis job needs."""

    root: Path
    document: dict[str, Any]
    schema: dict[str, Any]
    stock_decals: dict[str, dict[str, Any]]
    template: dict[str, Any]

    @property
    def photo_limits(self) -> PhotoLimits:
        raw = self.document["limits"]["photoAnalysis"]
        return PhotoLimits(
            mime_types=tuple(str(item) for item in raw["mimeTypes"]),
            max_bytes=int(raw["maxBytes"]),
            min_side_px=int(raw["minSidePx"]),
            max_pixels=int(raw["maxPixels"]),
            working_long_side_px=int(raw["workingLongSidePx"]),
        )

    @property
    def progress(self) -> dict[str, int]:
        return {str(key): int(value) for key, value in self.document["analysisJob"]["progressPercent"].items()}

    @property
    def heartbeat_statuses(self) -> tuple[str, ...]:
        return tuple(self.document["analysisJob"]["heartbeatStatuses"])

    @property
    def max_candidates(self) -> int:
        return int(self.document["analysisJob"]["maxCandidates"])

    @property
    def max_attempts(self) -> int:
        return int(self.document["analysisJob"]["maxAttempts"])

    @property
    def max_customization_bytes(self) -> int:
        return int(self.document["limits"]["maxCustomizationJsonBytes"])

    def error_class(self, code: str) -> str | None:
        """``"user"``, ``"infra"`` or ``None`` as `errorCodes.<code>.worker` says."""
        entry = self.document["errorCodes"].get(code) or {}
        return entry.get("worker")


def load_contract(root: Path | None = None) -> Contract:
    """Load (and cache) the contract from `root` or `shared_dir()`."""
    return _load(str((root or shared_dir()).resolve()))


@lru_cache(maxsize=4)
def _load(root_text: str) -> Contract:
    root = Path(root_text)
    if not root.is_dir():
        raise ContractUnavailable(
            f"shared contract directory not found: {root} (set {SHARED_DIR_ENV})"
        )
    document = _read_json(root / "contract.v1.json")
    if not isinstance(document, dict) or document.get("contractVersion") != 1:
        raise ContractUnavailable("contract.v1.json is not contractVersion 1")
    schema = _read_json(root / str(document.get("schemaFile", "customization-v1.schema.json")))
    catalog = _read_json(root / str(document.get("stockDecalFile", "stock-decals.v1.json")))
    template = _read_json(root / str(document.get("templateFile", "templates/seoul-car.v1.json")))
    stock = {str(item["stockId"]): dict(item) for item in catalog.get("items", [])}
    return Contract(root=root, document=document, schema=schema, stock_decals=stock, template=template)
