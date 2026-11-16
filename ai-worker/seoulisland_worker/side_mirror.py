"""Fill the missing side of a FRONT + one-side vehicle job by mirroring (1116 기능 4).

Players usually give a front view and *one* side view. Hunyuan then has to
invent the other side, and the colour projection never sees it: the far side
came out with black holes and the nearest-colour fill smeared the front design
across it. A car is left/right symmetric, so the other side is the given side
mirrored left↔right (image X). Both the shape model and the colour projection
get the mirrored view.

Keys here are Hunyuan's subject-side view names ("front", "left", "back",
"right"; see `providers.hunyuan.ROLE_TO_HUNYUAN`). A side the player supplied is
never replaced: two real sides stay as they are.
"""
from __future__ import annotations

from typing import Any

from PIL import ImageOps

#: Hunyuan's preferred view order (same as `providers.hunyuan.VIEW_KEYS`).
VIEW_ORDER = ("front", "left", "back", "right")
OTHER_SIDE = {"left": "right", "right": "left"}


def complete_sides(images: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    """Return the views with the missing side mirrored in, and which keys were made.

    Only a multi-view job with a FRONT and exactly one side is completed. A lone
    image (the garage drawing path), two real sides, or no side are returned
    unchanged.
    """
    if "front" not in images:
        return images, []
    sides = [key for key in ("left", "right") if key in images]
    if len(sides) != 1:
        return images, []
    source = sides[0]
    target = OTHER_SIDE[source]
    completed = dict(images)
    completed[target] = ImageOps.mirror(images[source])
    return {key: completed[key] for key in VIEW_ORDER if key in completed}, [target]


def back_from_sides(images: dict[str, Any]) -> bool:
    """Paint the rear from the sides' rear edge when no BACK view was given.

    Projection never sees the rear without a BACK photo. Filling it with the
    nearest observed colour can pull the front design (a face, a grille) onto
    the back of short vehicles; the sides' rear edge is the honest neighbour.
    """
    return "front" in images and "back" not in images and any(key in images for key in ("left", "right"))
