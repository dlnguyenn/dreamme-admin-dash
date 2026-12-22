"""Day-0 protein tiles for the trial emails (eggs, yogurt, salmon, chicken).

The app's own food art (app repo, assets/images/foods/*.webp) on a round tile,
the same shape as the day-1 mood tiles. One set for the blue theme, one for lux.

usage: python scripts/make-trial-email-foods.py <dir with the webp files> public/email
"""
import sys

from PIL import Image, ImageDraw

SRC, OUT = sys.argv[1], sys.argv[2]
BG = {"blue": "#B8E4F0", "lux": "#E6DCCF"}

for theme, bg in BG.items():
    for name in ("eggs", "yogurt", "salmon", "chicken"):
        big = Image.new("RGBA", (640, 640), (0, 0, 0, 0))
        ImageDraw.Draw(big).ellipse([0, 0, 639, 639], fill=bg)
        tile = big.resize((160, 160), Image.LANCZOS)
        art = Image.open(f"{SRC}/{name}.webp").convert("RGBA")
        art = art.crop(art.getchannel("A").getbbox())
        art.thumbnail((112, 112), Image.LANCZOS)
        tile.alpha_composite(art, ((160 - art.width) // 2, (160 - art.height) // 2))
        tile.save(f"{OUT}/food-{name}-{theme}.png", optimize=True)
print("ok")
