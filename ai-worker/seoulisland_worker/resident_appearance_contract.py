"""Load, validate and canonicalize AppearanceRecipe v1 without copying rules."""

from __future__ import annotations

import json
import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from seoulisland_worker.vehicle_image.schema import SubsetValidator

SHARED_DIR_ENV = "RESIDENT_APPEARANCE_DIR"
DEFAULT_SHARED_DIR = Path(__file__).resolve().parents[2] / "shared" / "resident-appearance"


@dataclass(frozen=True)
class Violation:
    path: str
    reason: str


class ContractUnavailable(RuntimeError):
    """The immutable shared appearance contract cannot be loaded."""


def _read(path: Path) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ContractUnavailable(f"cannot read {path}: {error}") from error


@dataclass(frozen=True)
class AppearanceContract:
    root: Path
    document: dict[str, Any]
    schema: dict[str, Any]

    @property
    def templates(self) -> dict[str, dict[str, Any]]:
        return {str(item["code"]): item for item in self.document["templates"]}

    def first_error(self, recipe: Any) -> Violation | None:
        schema_error = SubsetValidator(self.schema).first_error(recipe)
        if schema_error:
            return Violation(schema_error.path, schema_error.reason)
        if len(self.canonical_unchecked(recipe).encode("utf-8")) > int(self.document["limits"]["maxRecipeBytes"]):
            return Violation("", "recipe exceeds maximum byte size")
        ref = recipe["template"]
        template = self.templates.get(ref["code"])
        if template is None or ref["version"] != template["version"]:
            return Violation("/template/code", "unsupported character template")
        if ref["manifestDigest"] != template["sha256"]:
            return Violation("/template/manifestDigest", "template manifest digest mismatch")
        if recipe["characterType"] != template["characterType"]:
            return Violation("/characterType", "template character type mismatch")
        if recipe["slot"] != template["slot"]:
            return Violation("/slot", "template slot mismatch")
        return None

    def canonical(self, recipe: Any) -> str:
        violation = self.first_error(recipe)
        if violation:
            raise ValueError(f"{violation.path}: {violation.reason}")
        return self.canonical_unchecked(recipe)

    @staticmethod
    def canonical_unchecked(value: Any) -> str:
        return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def shared_dir() -> Path:
    override = (os.environ.get(SHARED_DIR_ENV) or "").strip()
    return Path(override) if override else DEFAULT_SHARED_DIR


def load_contract(root: Path | None = None) -> AppearanceContract:
    return _load(str((root or shared_dir()).resolve()))


@lru_cache(maxsize=4)
def _load(root_text: str) -> AppearanceContract:
    root = Path(root_text)
    if not root.is_dir():
        raise ContractUnavailable(f"resident appearance contract directory not found: {root}")
    document = _read(root / "contract.v1.json")
    if document.get("contractVersion") != 1:
        raise ContractUnavailable("contract.v1.json is not contractVersion 1")
    return AppearanceContract(root, document, _read(root / document["schemaFile"]))
