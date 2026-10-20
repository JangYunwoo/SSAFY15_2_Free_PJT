"""Garage-style car drawings for tests and the visual check.

Each one is drawn the way `DrawCanvas.jsx` exports: 768x512, opaque white
board, round crayon strokes from the garage palette, front on the left.
"""

from __future__ import annotations

from PIL import Image, ImageDraw

W, H = 768, 512
BLACK = (43, 43, 51)
RED = (255, 107, 107)
BLUE = (90, 169, 230)
YELLOW = (255, 183, 3)
GREEN = (106, 210, 138)
GLASS = (207, 234, 246)

#: Side profile inside the garage guide box (77..691 x 115..397).
BODY = [(112, 338), (112, 290), (150, 262), (250, 250), (318, 192), (362, 177),
        (522, 177), (564, 194), (616, 250), (646, 256), (666, 290), (666, 338)]
WINDOWS = ([(272, 250), (326, 202), (352, 194), (430, 194), (430, 250)],
           [(446, 194), (516, 194), (546, 208), (586, 250), (446, 250)])
WHEELS = ((200, 338), (580, 338))
WHEEL_R = 46


def _board() -> tuple[Image.Image, ImageDraw.ImageDraw]:
    image = Image.new("RGB", (W, H), (255, 255, 255))
    return image, ImageDraw.Draw(image)


def _wheels(draw: ImageDraw.ImageDraw, fill=BLACK, hub=None) -> None:
    for cx, cy in WHEELS:
        draw.ellipse((cx - WHEEL_R, cy - WHEEL_R, cx + WHEEL_R, cy + WHEEL_R), fill=fill)
        if hub:
            draw.ellipse((cx - 18, cy - 18, cx + 18, cy + 18), fill=hub)


def solid_red_car() -> Image.Image:
    """1. One dark-ish crayon fills the whole car; wheels in black."""
    image, draw = _board()
    draw.polygon(BODY, fill=RED, outline=BLACK, width=10)
    _wheels(draw)
    return image


def outline_white_car() -> Image.Image:
    """2. Black outline only: the car is white inside, on a white board."""
    image, draw = _board()
    draw.line(BODY + [BODY[0]], fill=BLACK, width=10, joint="curve")
    for window in WINDOWS:
        draw.line(window + [window[0]], fill=BLACK, width=6, joint="curve")
    for cx, cy in WHEELS:
        draw.ellipse((cx - WHEEL_R, cy - WHEEL_R, cx + WHEEL_R, cy + WHEEL_R), fill=(255, 255, 255), outline=BLACK, width=10)
    return image


def colourful_car() -> Image.Image:
    """3. Blue body, yellow stripe, green door, glass windows, hubbed wheels."""
    image, draw = _board()
    draw.polygon(BODY, fill=BLUE, outline=BLACK, width=8)
    draw.rectangle((112, 290, 666, 306), fill=YELLOW)
    draw.rectangle((450, 258, 540, 330), fill=GREEN, outline=BLACK, width=4)
    for window in WINDOWS:
        draw.polygon(window, fill=GLASS, outline=BLACK, width=6)
    _wheels(draw, hub=(255, 255, 255))
    return image


def right_facing(image: Image.Image) -> Image.Image:
    from PIL import ImageOps

    return ImageOps.mirror(image)


FIXTURES = {
    "solid-red": solid_red_car,
    "outline-white": outline_white_car,
    "colourful": colourful_car,
}
