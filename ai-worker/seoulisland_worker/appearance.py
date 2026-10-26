"""The paint contract a vehicle GLB declares so the game may recolour its body.

Only the deterministic template car can say exactly which vertices are body
paint: it builds every part itself and knows its label. A free-form provider
mesh is one blob of vertex colour, so it never declares the contract — the game
then shows it as it is and keeps the colour editor disabled. Guessing the body
from colour, normal or position is what this contract exists to avoid.

Declared on the default scene (three's GLTFLoader exposes it as
`scene.userData`)::

    "seoulislandVehicle": {
      "contract": "seoulisland-vehicle-v3",
      "appearance": {
        "version": 1,
        "primaryPaint": {"kind": "vertex-weight-v1", "attribute": "_SI_PAINT_0"}
      }
    }

`_SI_PAINT_0` is a SCALAR FLOAT accessor, one value per POSITION, finite and in
[0, 1]: 0 keeps the source colour, 1 is fully the chosen primary colour.
GLTFLoader loads it as `geometry.attributes._si_paint_0`.
"""

from __future__ import annotations

from typing import Any

#: Scene-extras contract version. v3 = v2 (wheels) + optional appearance block.
CONTRACT = "seoulisland-vehicle-v3"
APPEARANCE_VERSION = 1
PRIMARY_PAINT_KIND = "vertex-weight-v1"
PAINT_ATTRIBUTE = "_SI_PAINT_0"
#: Generated-wheel mask of a model body (1.0 = wheel vertex), see `wheel_mask`.
WHEEL_ATTRIBUTE = "_SI_WHEEL_0"

#: Template parts that are primary body paint wherever the drawing shows the
#: main colour. Glass, tyres, hubs, bumpers, lights and the floor never are.
PAINTABLE_PARTS = frozenset({"body-side", "body-top", "body-front", "body-back", "cabin-side", "roof"})


def appearance_extras() -> dict[str, Any]:
    """The `appearance` block of `seoulislandVehicle` for a GLB carrying `_SI_PAINT_0`."""
    return {
        "version": APPEARANCE_VERSION,
        "primaryPaint": {"kind": PRIMARY_PAINT_KIND, "attribute": PAINT_ATTRIBUTE},
    }


def declared_primary_paint(tree: dict[str, Any]) -> dict[str, Any] | None:
    """The scene's declared `primaryPaint`, or None when the GLB declares no paint contract."""
    scenes = tree.get("scenes") if isinstance(tree.get("scenes"), list) else []
    index = tree.get("scene", 0)
    if not isinstance(index, int) or not 0 <= index < len(scenes):
        return None
    vehicle = ((scenes[index] or {}).get("extras") or {}).get("seoulislandVehicle")
    if not isinstance(vehicle, dict):
        return None
    appearance = vehicle.get("appearance")
    if not isinstance(appearance, dict):
        return None
    paint = appearance.get("primaryPaint")
    return paint if isinstance(paint, dict) else None
