"""Generate ResumeFiller extension icons without external assets."""
from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw

OUT_DIR = Path(__file__).resolve().parent.parent / "assets" / "icons"
SIZES = (16, 32, 48, 128)
SCALE = 8


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def rounded_rect_mask(size: int, radius: int) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    return mask


def gradient(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size))
    pixels = img.load()
    top = (79, 70, 229)
    bottom = (37, 99, 235)
    for y in range(size):
        t = y / max(1, size - 1)
        r = int(lerp(top[0], bottom[0], t))
        g = int(lerp(top[1], bottom[1], t))
        b = int(lerp(top[2], bottom[2], t))
        for x in range(size):
            # A subtle diagonal light source.
            shine = max(0.0, 1.0 - math.hypot(x - size * 0.22, y - size * 0.15) / (size * 0.9))
            pixels[x, y] = (
                min(255, int(r + 28 * shine)),
                min(255, int(g + 24 * shine)),
                min(255, int(b + 10 * shine)),
                255,
            )
    return img


def draw_icon(size: int) -> Image.Image:
    canvas_size = size * SCALE
    base = gradient(canvas_size)
    mask = rounded_rect_mask(canvas_size, int(canvas_size * 0.23))
    base.putalpha(mask)
    draw = ImageDraw.Draw(base)

    # Document sheet.
    sheet_left = canvas_size * 0.27
    sheet_top = canvas_size * 0.18
    sheet_right = canvas_size * 0.70
    sheet_bottom = canvas_size * 0.82
    fold = canvas_size * 0.12
    radius = canvas_size * 0.045
    sheet = [
        (sheet_left + radius, sheet_top),
        (sheet_right - fold, sheet_top),
        (sheet_right, sheet_top + fold),
        (sheet_right, sheet_bottom - radius),
        (sheet_right - radius, sheet_bottom),
        (sheet_left + radius, sheet_bottom),
        (sheet_left, sheet_bottom - radius),
        (sheet_left, sheet_top + radius),
    ]
    draw.polygon(sheet, fill=(255, 255, 255, 246))
    # Folded corner.
    draw.polygon(
        [
            (sheet_right - fold, sheet_top),
            (sheet_right - fold, sheet_top + fold),
            (sheet_right, sheet_top + fold),
        ],
        fill=(219, 234, 254, 255),
    )

    # Text lines.
    line_color = (99, 102, 241, 210)
    line_width = max(1, int(canvas_size * 0.028))
    for index, width_ratio in enumerate((0.27, 0.22, 0.25)):
        y = sheet_top + canvas_size * (0.26 + index * 0.12)
        draw.rounded_rectangle(
            (
                sheet_left + canvas_size * 0.075,
                y,
                sheet_left + canvas_size * (0.075 + width_ratio),
                y + line_width,
            ),
            radius=line_width / 2,
            fill=line_color,
        )

    # Spark / check badge at bottom-right.
    center_x = canvas_size * 0.735
    center_y = canvas_size * 0.745
    outer = canvas_size * 0.19
    draw.ellipse(
        (center_x - outer, center_y - outer, center_x + outer, center_y + outer),
        fill=(250, 204, 21, 255),
        outline=(255, 255, 255, 255),
        width=max(1, int(canvas_size * 0.018)),
    )
    check = [
        (center_x - outer * 0.48, center_y + outer * 0.02),
        (center_x - outer * 0.08, center_y + outer * 0.42),
        (center_x + outer * 0.52, center_y - outer * 0.38),
    ]
    draw.line(check, fill=(30, 41, 59, 255), width=max(2, int(canvas_size * 0.042)), joint="curve")

    return base.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for size in SIZES:
        icon = draw_icon(size)
        icon.save(OUT_DIR / f"icon{size}.png")
        print(f"wrote {OUT_DIR / f'icon{size}.png'}")


if __name__ == "__main__":
    main()
