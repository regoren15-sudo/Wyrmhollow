#!/usr/bin/env python3
"""
Import a generated or hand-drawn image as a clean Wyrmhollow sprite (author tool, needs Pillow + numpy).

  python3 scripts/import_sprite.py vstup.png public/assets/test/dum-ext.png \
      --width 136 --canvas 202x264 --anchor 35,255 [--bg auto|#ff00ff] [--no-palette] [--no-outline]

What it does, in order:
  1. background: the image's own alpha, or a flat background colour (taken from the border, or --bg)
     removed by flood fill from the edges, so holes inside the object stay intact;
  2. crop to the object;
  3. scale: if the image is already pixel art drawn big (blocks of n×n equal pixels), it is reduced by
     n exactly; otherwise it is reduced to --width (the width of the object's walls/body in game pixels)
     by averaging, then cleaned below;
  4. alpha made binary (no half-transparent edges), lone stray pixels replaced by their neighbours;
  5. colours snapped to the game palette (src/gfx/hd/palette.ts), no dithering;
  6. a 1 px dark selective outline (like the game's own sprites);
  7. placed on the canvas so the object's lowest row and horizontal centre sit on the anchor
     (by default the bottom centre of the canvas), and written with a JSON beside it (anchor, size).
"""
import argparse, json, re, sys
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent


def palette():
    src = (ROOT / 'src/gfx/hd/palette.ts').read_text()
    body = src[src.index('export const R = {'):src.index('};', src.index('export const R = {'))]
    cols = [tuple(map(int, m)) for m in re.findall(r'\[(\d+),\s*(\d+),\s*(\d+)\]', body)]
    return np.array(sorted(set(cols)), dtype=np.float32)


def remove_background(a, bg, tol=38.0):
    h, w, _ = a.shape
    if bg is None:
        border = np.concatenate([a[0, :, :3], a[-1, :, :3], a[:, 0, :3], a[:, -1, :3]])
        vals, counts = np.unique(border.reshape(-1, 3), axis=0, return_counts=True)
        bg = vals[counts.argmax()]
    near = np.linalg.norm(a[:, :, :3].astype(np.float32) - np.array(bg, np.float32), axis=2) < tol
    seen = np.zeros((h, w), bool)
    stack = [(y, x) for x in range(w) for y in (0, h - 1)] + [(y, x) for y in range(h) for x in (0, w - 1)]
    while stack:
        y, x = stack.pop()
        if y < 0 or x < 0 or y >= h or x >= w or seen[y, x] or not near[y, x]:
            continue
        seen[y, x] = True
        stack += [(y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)]
    a = a.copy()
    a[seen, 3] = 0
    # the soft fringe where the object was blended into the background goes too (two passes)
    for _ in range(2):
        clear = a[:, :, 3] == 0
        touch = np.zeros_like(clear)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            touch |= np.roll(np.roll(clear, dy, 0), dx, 1)
        fringe = touch & ~clear & (np.linalg.norm(a[:, :, :3].astype(np.float32) - np.array(bg, np.float32), axis=2) < tol * 3)
        a[fringe, 3] = 0
    return a


def block_size(a):
    """Size of the pixel blocks if the image is pixel art drawn big (1 if not)."""
    rgb = a[:, :, :3].astype(np.int32)
    runs = []
    for row in rgb[:: max(1, rgb.shape[0] // 64)]:
        change = np.any(row[1:] != row[:-1], axis=1)
        idx = np.flatnonzero(change)
        if len(idx) > 1:
            runs += list(np.diff(idx))
    if not runs:
        return 1
    vals, counts = np.unique(runs, return_counts=True)
    n = int(vals[counts.argmax()])
    return n if n >= 2 and counts.max() > len(runs) * 0.25 else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src'); ap.add_argument('dst')
    ap.add_argument('--width', type=int, help='width of the whole object (its widest point, eaves included) in game pixels')
    ap.add_argument('--canvas', default=None, help='WxH of the output canvas, e.g. 202x264')
    ap.add_argument('--anchor', default=None, help='x,y on the canvas where the object\'s bottom centre goes')
    ap.add_argument('--bg', default='auto'); ap.add_argument('--no-palette', action='store_true'); ap.add_argument('--no-outline', action='store_true')
    o = ap.parse_args()

    img = Image.open(o.src).convert('RGBA')
    a = np.array(img)
    if a[:, :, 3].min() == 255:
        bg = None if o.bg == 'auto' else tuple(int(o.bg.lstrip('#')[i:i + 2], 16) for i in (0, 2, 4))
        a = remove_background(a, bg)
    ys, xs = np.nonzero(a[:, :, 3] > 127)
    a = a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    n = block_size(a)
    im = Image.fromarray(a)
    if n > 1 and not o.width:
        im = im.resize((im.width // n, im.height // n), Image.NEAREST)
    elif o.width:
        im = im.resize((o.width, max(1, round(im.height * o.width / im.width))), Image.BOX)
    a = np.array(im).astype(np.float32)
    alpha = a[:, :, 3] > 127
    rgb = a[:, :, :3]
    if not o.no_palette:
        pal = palette()
        d = ((rgb[:, :, None, :] - pal[None, None, :, :]) * np.array([2, 4, 3], np.float32)) ** 2
        rgb = pal[d.sum(3).argmin(2)]
    # lone stray pixels: a colour none of its four neighbours share takes the most common neighbour colour
    h, w = alpha.shape
    out = rgb.copy()
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            if not alpha[y, x]:
                continue
            nb = [tuple(rgb[y + dy, x + dx]) for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)) if alpha[y + dy, x + dx]]
            if len(nb) == 4 and tuple(rgb[y, x]) not in nb:
                out[y, x] = max(set(nb), key=nb.count)
    rgb = out
    res = np.zeros((h + 2, w + 2, 4), np.uint8)
    res[1:-1, 1:-1, :3] = rgb.astype(np.uint8)
    res[1:-1, 1:-1, 3] = alpha * 255
    if not o.no_outline:
        A = res[:, :, 3] > 0
        edge = np.zeros_like(A)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            edge |= np.roll(np.roll(A, dy, 0), dx, 1)
        edge &= ~A
        src = np.zeros_like(res[:, :, :3], dtype=np.float32)
        cnt = np.zeros(A.shape, np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            m = np.roll(np.roll(A, dy, 0), dx, 1)
            src += np.roll(np.roll(res[:, :, :3].astype(np.float32), dy, 0), dx, 1) * m[:, :, None]
            cnt += m
        col = src / np.maximum(cnt, 1)[:, :, None] * np.array([0.3, 0.28, 0.34]) + np.array([6, 4, 10])
        res[edge, :3] = np.clip(col[edge], 0, 255).astype(np.uint8)
        res[edge, 3] = 255
    out = Image.fromarray(res)
    if o.canvas:
        cw, ch = map(int, o.canvas.lower().split('x'))
        ax, ay = map(int, o.anchor.split(',')) if o.anchor else (cw // 2, ch - 2)
        if out.width > cw or out.height > ch - (ch - ay - 1):
            print(f'warning: the object ({out.width}x{out.height}) does not fit the canvas above the anchor; use a smaller --width', file=sys.stderr)
        canvas = Image.new('RGBA', (cw, ch), (0, 0, 0, 0))
        canvas.paste(out, (ax - out.width // 2, ay - out.height + 1), out)
        out = canvas
        anchor = [ax, ay]
    else:
        anchor = [out.width // 2, out.height - 2]
    Path(o.dst).parent.mkdir(parents=True, exist_ok=True)
    out.save(o.dst)
    Path(o.dst).with_suffix('.json').write_text(json.dumps({'image': Path(o.dst).name, 'size': [out.width, out.height], 'anchor': anchor, 'source': Path(o.src).name, 'pixelBlock': n}, indent=1))
    print(f'{o.dst}: {out.width}x{out.height}, anchor {anchor}, source pixel block {n}')


if __name__ == '__main__':
    sys.exit(main())
