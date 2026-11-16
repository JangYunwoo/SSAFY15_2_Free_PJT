"""Draw the fixed probe inputs (original synthetic drawings, no third-party images).

    python scripts/probe_inputs.py OUT_DIR

cat_front.png  고양이 얼굴 (FRONT)
bus_left.png   버스 왼쪽 옆모습 (LEFT role: the bus faces image-left; red stripe marks the rear)
"""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageDraw

WHITE = (255, 255, 255, 255)


def cat_front(size: int = 512) -> Image.Image:
    image = Image.new("RGBA", (size, size), WHITE)
    d = ImageDraw.Draw(image)
    d.polygon([(110, 200), (150, 60), (230, 160)], fill=(240, 150, 40, 255), outline=(60, 40, 20, 255), width=6)
    d.polygon([(402, 200), (362, 60), (282, 160)], fill=(240, 150, 40, 255), outline=(60, 40, 20, 255), width=6)
    d.ellipse((80, 120, 432, 450), fill=(240, 150, 40, 255), outline=(60, 40, 20, 255), width=6)
    d.ellipse((165, 220, 215, 290), fill=(30, 30, 30, 255))
    d.ellipse((297, 220, 347, 290), fill=(30, 30, 30, 255))
    d.polygon([(236, 320), (276, 320), (256, 345)], fill=(240, 110, 150, 255))
    for y in (330, 350, 370):
        d.line((120, y, 210, 340), fill=(60, 40, 20, 255), width=4)
        d.line((392, y, 302, 340), fill=(60, 40, 20, 255), width=4)
    return image


def bus_left(width: int = 1024, height: int = 400) -> Image.Image:
    image = Image.new("RGBA", (width, height), WHITE)
    d = ImageDraw.Draw(image)
    d.rounded_rectangle((60, 60, 964, 320), radius=30, fill=(250, 200, 30, 255), outline=(40, 40, 40, 255), width=6)
    d.rectangle((70, 90, 170, 200), fill=(120, 190, 240, 255))           # windshield at the front (image-left)
    for x in range(200, 860, 110):
        d.rectangle((x, 90, x + 90, 180), fill=(120, 190, 240, 255))
    d.rectangle((190, 190, 250, 315), fill=(200, 160, 20, 255), outline=(40, 40, 40, 255), width=4)  # door
    d.rectangle((900, 70, 960, 310), fill=(220, 40, 40, 255))            # red rear stripe
    for cx in (220, 800):
        d.ellipse((cx - 60, 260, cx + 60, 380), fill=(30, 30, 30, 255))
    return image


def main(out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    cat_front().save(out / "cat_front.png")
    bus_left().save(out / "bus_left.png")


if __name__ == "__main__":
    main(Path(sys.argv[1] if len(sys.argv) > 1 else "probe-inputs"))
