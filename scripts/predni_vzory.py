#!/usr/bin/env python3
"""
Front-view references for buildings of different sizes (author tool, needs Pillow).

  python scripts/predni_vzory.py

From mapa/zdroje/vzor-perspektivy.png (a strict front view: front wall and roof, no side wall at all) each
building gets its own silhouette on a 256x256 canvas, its foot on the same line (y = 250), stretched to the
building's proportions (a barn wide and tall, a shed small). These are only img2img starts for
scripts/comfy_variants.py (--ref mapa/zdroje/vzory/predni/<name>.png): the generator repaints them, so the
stretched pixels do not survive, only the view, the size and the light.
"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'mapa/zdroje/vzor-perspektivy.png'
OUT = ROOT / 'mapa/zdroje/vzory/predni'
CANVAS, FOOT = 256, 250

# name: (width, height) of the whole object in pixels (vzor at 256 px is about 209 x 192)
SIZES = {
    'chalupa': (176, 168),      # a small cottage
    'dlouhy-dum': (240, 160),   # long and low
    'stodola': (244, 200),      # the biggest: wide, a tall roof
    'kovarna': (188, 172),
    'kulna': (120, 112),        # a shed, half a house
    'hospoda': (212, 214),      # two storeys and a tall roof
}


def main():
    im = Image.open(SRC).convert('RGBA')
    im = im.crop(im.getbbox())
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (w, h) in SIZES.items():
        obj = im.resize((w, h), Image.NEAREST)
        out = Image.new('RGBA', (CANVAS, CANVAS), (0, 0, 0, 0))
        out.alpha_composite(obj, ((CANVAS - w) // 2, FOOT - h))
        out.save(OUT / f'{name}.png')
        print(f'{name}: {w}x{h}')


if __name__ == '__main__':
    main()
