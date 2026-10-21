"""Generic interpreter for the Customization v1 *schema subset*.

`docs/api/vehicle-customization-api.md` §1 freezes the keywords every
language's validator understands; this module interprets exactly those, read
from `customization-v1.schema.json` at run time, so the worker can never
drift from the schema the backend enforces:

``type properties required additionalProperties const enum pattern minimum
maximum exclusiveMinimum exclusiveMaximum maxItems items $ref oneOf $defs``

(``$schema $id title description`` are annotations and ignored). Any other
keyword is refused loudly instead of being skipped, because a silently
ignored constraint is how two validators start disagreeing.

The result is the JSON Pointer of the *first* failure in document order, the
same notion the conformance fixtures (`fixtures/schema-cases.v1.json`) use.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from functools import lru_cache
from typing import Any

#: Keywords that constrain.
_ASSERTIONS = frozenset({
    "type", "properties", "required", "additionalProperties", "const", "enum", "pattern",
    "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "maxItems", "items",
    "$ref", "oneOf", "$defs",
})
#: Keywords that annotate only.
_ANNOTATIONS = frozenset({"$schema", "$id", "title", "description"})


class SchemaError(RuntimeError):
    """The schema itself uses something outside the frozen subset."""


@dataclass(frozen=True)
class Violation:
    """Where (JSON Pointer) and why the first check failed."""

    path: str
    reason: str

    def __str__(self) -> str:
        return f"{self.path or '/'}: {self.reason}"


def _pointer(path: str, token: str | int) -> str:
    text = str(token).replace("~", "~0").replace("/", "~1")
    return f"{path}/{text}"


@lru_cache(maxsize=64)
def _compile(pattern: str) -> re.Pattern[str]:
    """ECMA-262 ``$`` means end of input; Python's also matches before a final ``\\n``.

    Translate an unescaped ``$`` outside a character class to ``\\Z`` so
    ``"#C61E32\\n"`` cannot pass ``^#[0-9A-F]{6}$``.
    """
    out: list[str] = []
    escaped = False
    in_class = False
    for char in pattern:
        if escaped:
            out.append(char)
            escaped = False
            continue
        if char == "\\":
            out.append(char)
            escaped = True
            continue
        if char == "[":
            in_class = True
        elif char == "]":
            in_class = False
        if char == "$" and not in_class:
            out.append(r"\Z")
            continue
        out.append(char)
    return re.compile("".join(out))


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _type_ok(value: Any, expected: str) -> bool:
    if expected == "object":
        return isinstance(value, dict)
    if expected == "array":
        return isinstance(value, list)
    if expected == "string":
        return isinstance(value, str)
    if expected == "boolean":
        return isinstance(value, bool)
    if expected == "null":
        return value is None
    if expected == "number":
        return _is_number(value)
    if expected == "integer":
        return _is_number(value) and float(value).is_integer()
    raise SchemaError(f"unknown type {expected!r}")


def _json_equal(left: Any, right: Any) -> bool:
    """JSON equality: ``1`` equals ``1.0`` but ``true`` never equals ``1``."""
    if isinstance(left, bool) or isinstance(right, bool):
        return isinstance(left, bool) and isinstance(right, bool) and left == right
    if _is_number(left) and _is_number(right):
        return float(left) == float(right)
    if isinstance(left, list) and isinstance(right, list):
        return len(left) == len(right) and all(_json_equal(a, b) for a, b in zip(left, right))
    if isinstance(left, dict) and isinstance(right, dict):
        return left.keys() == right.keys() and all(_json_equal(left[k], right[k]) for k in left)
    return type(left) is type(right) and left == right


class SubsetValidator:
    """Validate documents against one schema written in the frozen subset."""

    def __init__(self, schema: dict[str, Any]) -> None:
        self._root = schema
        self._check_keywords(schema, "#")

    # ----------------------------------------------------------- schema

    def _check_keywords(self, node: Any, where: str) -> None:
        if not isinstance(node, dict):
            raise SchemaError(f"{where} is not a schema object")
        unknown = set(node) - _ASSERTIONS - _ANNOTATIONS
        if unknown:
            raise SchemaError(f"{where} uses keywords outside the subset: {sorted(unknown)}")
        for name, child in (node.get("properties") or {}).items():
            self._check_keywords(child, f"{where}/properties/{name}")
        for name, child in (node.get("$defs") or {}).items():
            self._check_keywords(child, f"{where}/$defs/{name}")
        if "items" in node:
            self._check_keywords(node["items"], f"{where}/items")
        for index, child in enumerate(node.get("oneOf") or []):
            self._check_keywords(child, f"{where}/oneOf/{index}")
        additional = node.get("additionalProperties")
        if isinstance(additional, dict):
            self._check_keywords(additional, f"{where}/additionalProperties")

    def _resolve(self, ref: str) -> dict[str, Any]:
        if not ref.startswith("#"):
            raise SchemaError(f"only local $ref is supported, got {ref!r}")
        node: Any = self._root
        for raw in [part for part in ref[1:].split("/") if part]:
            token = raw.replace("~1", "/").replace("~0", "~")
            if not isinstance(node, dict) or token not in node:
                raise SchemaError(f"$ref {ref!r} does not resolve")
            node = node[token]
        if not isinstance(node, dict):
            raise SchemaError(f"$ref {ref!r} is not a schema object")
        return node

    # --------------------------------------------------------- validate

    def first_error(self, document: Any) -> Violation | None:
        """The first violation in document order, or ``None`` when valid."""
        return self._validate(self._root, document, "")

    def is_valid(self, document: Any) -> bool:
        return self.first_error(document) is None

    def _validate(self, schema: dict[str, Any], value: Any, path: str) -> Violation | None:
        if "$ref" in schema:
            found = self._validate(self._resolve(schema["$ref"]), value, path)
            if found:
                return found

        if "type" in schema:
            expected = schema["type"]
            options = expected if isinstance(expected, list) else [expected]
            if not any(_type_ok(value, option) for option in options):
                return Violation(path, f"expected {'|'.join(options)}")

        if "const" in schema and not _json_equal(value, schema["const"]):
            return Violation(path, f"must equal {schema['const']!r}")
        if "enum" in schema and not any(_json_equal(value, option) for option in schema["enum"]):
            return Violation(path, "not one of the allowed values")

        if isinstance(value, str) and "pattern" in schema:
            if not _compile(schema["pattern"]).search(value):
                return Violation(path, "does not match the pattern")

        if _is_number(value):
            if "minimum" in schema and value < schema["minimum"]:
                return Violation(path, f"below minimum {schema['minimum']}")
            if "maximum" in schema and value > schema["maximum"]:
                return Violation(path, f"above maximum {schema['maximum']}")
            if "exclusiveMinimum" in schema and value <= schema["exclusiveMinimum"]:
                return Violation(path, f"must be greater than {schema['exclusiveMinimum']}")
            if "exclusiveMaximum" in schema and value >= schema["exclusiveMaximum"]:
                return Violation(path, f"must be less than {schema['exclusiveMaximum']}")

        if isinstance(value, list):
            if "maxItems" in schema and len(value) > schema["maxItems"]:
                return Violation(path, f"more than {schema['maxItems']} items")
            if "items" in schema:
                for index, item in enumerate(value):
                    found = self._validate(schema["items"], item, _pointer(path, index))
                    if found:
                        return found

        if isinstance(value, dict):
            found = self._validate_object(schema, value, path)
            if found:
                return found

        if "oneOf" in schema:
            matches = sum(1 for option in schema["oneOf"] if self._validate(option, value, path) is None)
            if matches != 1:
                return Violation(path, f"matches {matches} of the oneOf alternatives, expected exactly 1")
        return None

    def _validate_object(self, schema: dict[str, Any], value: dict[str, Any], path: str) -> Violation | None:
        properties = schema.get("properties") or {}
        for name in schema.get("required") or []:
            if name not in value:
                return Violation(_pointer(path, name), "required property is missing")
        additional = schema.get("additionalProperties", True)
        for name, item in value.items():
            if name in properties:
                found = self._validate(properties[name], item, _pointer(path, name))
                if found:
                    return found
            elif additional is False:
                return Violation(_pointer(path, name), "unknown property")
            elif isinstance(additional, dict):
                found = self._validate(additional, item, _pointer(path, name))
                if found:
                    return found
        return None
