"""
Prepares the authorised signature for printing on invoices.

    pip install pillow
    python brand/make-signature.py "D:/path/to/raw-signature.png"

Reads the raw scan/export, trims the surrounding whitespace, knocks the white
background out to transparent so it sits on any surface, and writes
brand/authorised-signature.png ready to load with:

    npm run db:set-image -- signature "brand/authorised-signature.png"

Trimming matters: a signature exported with a wide white margin renders tiny
inside its box on the invoice, because the margin is scaled along with the ink.
"""

import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "authorised-signature.png")

# Anything at or above this on all channels is treated as page, not ink.
WHITE_CUTOFF = 225
# At or below this the pixel is solid ink and stays fully opaque. Between the
# two the alpha ramps, which keeps the anti-aliased stroke edges smooth without
# making the whole signature translucent.
INK_CUTOFF = 170
TARGET_WIDTH = 600


def main() -> None:
    src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "raw-signature.png")
    if not os.path.exists(src):
        raise SystemExit(f"Signature image not found: {src}")

    img = Image.open(src).convert("RGBA")
    pixels = img.load()

    # Bounding box of the ink.
    mask = Image.new("L", img.size, 0)
    mask_pixels = mask.load()
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, a = pixels[x, y]
            is_page = a < 128 or (r > WHITE_CUTOFF and g > WHITE_CUTOFF and b > WHITE_CUTOFF)
            if not is_page:
                mask_pixels[x, y] = 255
    bbox = mask.getbbox()
    if bbox is None:
        raise SystemExit("No signature ink found — is the image blank?")
    print(f"source {img.size}  ink bbox {bbox} -> {(bbox[2]-bbox[0], bbox[3]-bbox[1])}")

    signature = img.crop(bbox)

    # White to transparent, with a soft edge so the strokes do not look cut out:
    # alpha falls off with how close the pixel is to page white.
    sp = signature.load()
    for y in range(signature.height):
        for x in range(signature.width):
            r, g, b, a = sp[x, y]
            if a == 0:
                continue
            lightest = max(r, g, b)
            if lightest >= WHITE_CUTOFF:
                sp[x, y] = (r, g, b, 0)
            elif lightest <= INK_CUTOFF:
                # Solid ink stays fully opaque, so the signature prints as dark
                # as it was written rather than looking faded.
                sp[x, y] = (r, g, b, 255)
            else:
                ramp = (WHITE_CUTOFF - lightest) / (WHITE_CUTOFF - INK_CUTOFF)
                sp[x, y] = (r, g, b, max(0, min(255, int(255 * ramp))))

    if signature.width > TARGET_WIDTH:
        ratio = TARGET_WIDTH / signature.width
        signature = signature.resize(
            (TARGET_WIDTH, max(1, round(signature.height * ratio))), Image.LANCZOS
        )

    signature.save(OUT, optimize=True)
    print(f"wrote {OUT}  {signature.size}  {os.path.getsize(OUT)} bytes")


if __name__ == "__main__":
    main()
