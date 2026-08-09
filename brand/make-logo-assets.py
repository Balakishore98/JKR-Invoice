"""
Regenerates the app's logo assets from the original artwork.

    pip install pillow
    python brand/make-logo-assets.py

Reads  brand/jkr-logo-original.png
Writes resources/logo.png  - trimmed, transparent background; used in the app
                             sidebar and inlined into invoice/quotation PDFs
       build/icon.png      - 512x512 square on white; electron-builder turns
                             this into the Windows .ico for the installer,
                             executable and taskbar

The original artwork is a 1080x1080 square with a lot of white padding, which
looks wrong beside text. These variants trim it and re-pad it deliberately.
"""

import os
from collections import Counter

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
SRC = os.path.join(HERE, "jkr-logo-original.png")

WHITE_CUTOFF = 235  # anything above this on all channels counts as background
LOGO_MAX_WIDTH = 600  # keeps the base64 embedded in every PDF small
ICON_SIZE = 512
ICON_PADDING = 40


def is_background(r: int, g: int, b: int, a: int) -> bool:
    return a < 128 or (r > WHITE_CUTOFF and g > WHITE_CUTOFF and b > WHITE_CUTOFF)


def main() -> None:
    img = Image.open(SRC).convert("RGBA")
    pixels = img.load()

    # Report the brand colour so the CSS tokens can be kept in step.
    counts: Counter = Counter()
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, a = pixels[x, y]
            if not is_background(r, g, b, a):
                counts[(r, g, b)] += 1
    if counts:
        top = counts.most_common(1)[0][0]
        print("brand colour: #%02X%02X%02X" % top)

    # Bounding box of the actual artwork.
    mask = Image.new("L", img.size, 0)
    mask_pixels = mask.load()
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, a = pixels[x, y]
            if not is_background(r, g, b, a):
                mask_pixels[x, y] = 255
    bbox = mask.getbbox()
    if bbox is None:
        raise SystemExit("No artwork found in the source image.")

    os.makedirs(os.path.join(APP, "resources"), exist_ok=True)
    os.makedirs(os.path.join(APP, "build"), exist_ok=True)

    # --- resources/logo.png: trimmed, white knocked out to transparent -----
    trimmed = img.crop(bbox)
    tp = trimmed.load()
    for y in range(trimmed.height):
        for x in range(trimmed.width):
            r, g, b, a = tp[x, y]
            if r > WHITE_CUTOFF and g > WHITE_CUTOFF and b > WHITE_CUTOFF:
                tp[x, y] = (r, g, b, 0)
    if trimmed.width > LOGO_MAX_WIDTH:
        ratio = LOGO_MAX_WIDTH / trimmed.width
        trimmed = trimmed.resize(
            (LOGO_MAX_WIDTH, round(trimmed.height * ratio)), Image.LANCZOS
        )
    logo_path = os.path.join(APP, "resources", "logo.png")
    trimmed.save(logo_path, optimize=True)
    print("wrote", logo_path, trimmed.size)

    # --- build/icon.png: square, evenly padded, on white -------------------
    content = img.crop(bbox)
    inner = ICON_SIZE - ICON_PADDING * 2
    ratio = min(inner / content.width, inner / content.height)
    content = content.resize(
        (round(content.width * ratio), round(content.height * ratio)), Image.LANCZOS
    )
    icon = Image.new("RGBA", (ICON_SIZE, ICON_SIZE), (255, 255, 255, 255))
    icon.paste(
        content,
        ((ICON_SIZE - content.width) // 2, (ICON_SIZE - content.height) // 2),
        content,
    )
    icon_path = os.path.join(APP, "build", "icon.png")
    icon.save(icon_path, optimize=True)
    print("wrote", icon_path, icon.size)


if __name__ == "__main__":
    main()
