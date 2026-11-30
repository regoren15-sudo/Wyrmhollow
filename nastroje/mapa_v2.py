import math, random
from PIL import Image, ImageDraw, ImageFont

import os
FONT = os.path.join(os.path.dirname(__file__), "..", "src", "assets", "PixelifySans.ttf")
S = 3                      # final upscale
OL = (20, 16, 28)
rng = random.Random(11)

def hn(x, y, s=0):
    v = (x * 374761393 + y * 668265263 + s * 2147483647) & 0xFFFFFFFF
    v = (v ^ (v >> 13)) * 1274126177 & 0xFFFFFFFF
    return (v ^ (v >> 16)) % 10000 / 10000

def new(w, h): return Image.new("RGBA", (w, h), (0, 0, 0, 0))

def outline(im, col=OL):
    w, h = im.size
    out = new(w + 2, h + 2); p = im.load(); o = out.load()
    for y in range(h):
        for x in range(w):
            if p[x, y][3]:
                for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    o[x + 1 + dx, y + 1 + dy] = col + (255,)
    out.alpha_composite(im, (1, 1))
    return out

def strings(rows, pal):
    im = new(len(rows[0]), len(rows)); p = im.load()
    for y, r in enumerate(rows):
        for x, c in enumerate(r):
            if c != '.': p[x, y] = pal[c] + (255,)
    return im

def ball(im, cx, cy, rx, ry, cols, dith=True):
    """3-tone shaded ellipse (light top-left)."""
    p = im.load(); dk, md, lt = cols
    for y in range(im.size[1]):
        for x in range(im.size[0]):
            nx, ny = (x + .5 - cx) / rx, (y + .5 - cy) / ry
            if nx * nx + ny * ny <= 1:
                s = nx * .55 + ny * .75 + (nx * nx + ny * ny) * .25
                if dith and (x + y) % 2: s += .08
                c = lt if s < -.3 else md if s < .38 else dk
                p[x, y] = c + (255,)

# ------------------------------------------------------------------ palette
G0, G1, G2, G3 = (46, 112, 62), (70, 150, 70), (96, 176, 78), (150, 210, 98)
D0, D1, D2 = (112, 72, 46), (172, 122, 74), (204, 160, 104)
W0, W1, W2, W3 = (30, 54, 116), (44, 90, 172), (74, 136, 214), (188, 230, 252)
R0, R1, R2, R3 = (62, 54, 70), (98, 88, 100), (136, 124, 128), (178, 168, 162)
SA, SB = (226, 200, 136), (200, 170, 108)
SN1, SN2 = (240, 246, 252), (182, 198, 226)

# ------------------------------------------------------------------ world grid (18 x 20 tiles)
G = [
    "MMMMMMMMMMMMMMMMMM",
    "MMMMMMMMMMMMMMMMMM",
    "MMMMMMMMMMMM~~~~MM",
    "PPMMMMMMMMMM~~~~~M",
    "PPPMM..#MMM~~~~~MM",
    "TPP....#.....~~..P",
    "TTP....#.....~~..P",
    "TTT....#.....~~...",
    "TTTT...#.....~~...",
    "TTTT...#.....~~...",
    "TTT....#.....~~...",
    "TTT....######==###",
    "TTT....#.....~~...",
    "TT.....#.....~~...",
    "TT.....#.....~~...",
    "TT.....#......~~..",
    "TT.....##.....~~..",
    "T~~.....#.....~~..",
    "~~~~....#.....~~SS",
    "~~~~~...#....~~SSS",
]
TW, TH, T = 18, 20, 16
MW, MH = TW * T, TH * T
def tt(x, y):
    if 0 <= x < TW and 0 <= y < TH: return G[y][x]
    return None
iswater = lambda c: c in ('~', '=')
ispath = lambda c: c in ('#', '=')

mp = Image.new("RGBA", (MW, MH)); P = mp.load()
for y in range(MH):
    for x in range(MW):
        c = G[y // T][x // T]
        if c == '~' or c == '=':
            col = W1
            n = math.sin(x * .09 + y * .05) + math.cos(y * .11 - x * .03)
            if n < -1.1 or (n < -.8 and (x + y) % 2): col = W0
        elif c == '#':
            col = D1
            h = hn(x, y, 3)
            if h < .05: col = D0
            elif h < .11: col = D2
        elif c == 'M':
            col = R1
            n = math.sin(x * .3 + math.sin(y * .2) * 2) + math.cos(y * .27)
            if n > .9 or (n > .5 and (x + y) % 2): col = R2
            if hn(x, y, 5) < .03: col = R0
        elif c == 'S':
            col = SA if not (hn(x, y, 6) < .12) else SB
        else:
            col = G1
            n = math.sin(x * .19 + math.sin(y * .13) * 2.2) + math.cos(y * .16 + x * .05)
            if n > 1.0 or (n > .65 and (x + y) % 2 == 0): col = G2
            elif n < -1.25 or (n < -.95 and (x + y) % 2): col = (60, 134, 66)
        P[x, y] = col + (255,)

d = ImageDraw.Draw(mp)
def px(x, y, c):
    if 0 <= x < MW and 0 <= y < MH: P[x, y] = c + (255,)

# water waves / sparkles
for ty in range(TH):
    for tx in range(TW):
        if G[ty][tx] != '~': continue
        X, Y = tx * T, ty * T
        for k in range(2):
            a, b = int(hn(tx, ty, k) * 10) + 2, int(hn(tx, ty, k + 9) * 11) + 3
            d.line([X + a, Y + b, X + a + 3, Y + b], fill=W2); px(X + a + 1, Y + b - 1, W2)
        if hn(tx, ty, 77) < .35: px(X + int(hn(tx, ty, 8) * 12) + 2, Y + int(hn(tx, ty, 4) * 12) + 2, W3)

# shorelines
for ty in range(TH):
    for tx in range(TW):
        c = G[ty][tx]; X, Y = tx * T, ty * T
        if c == '~':
            up, dn, lf, rt = tt(tx, ty - 1), tt(tx, ty + 1), tt(tx - 1, ty), tt(tx + 1, ty)
            if up and not iswater(up):
                bank = R0 if up == 'M' else D0
                d.line([X, Y, X + 15, Y], fill=OL)
                d.rectangle([X, Y + 1, X + 15, Y + 3], fill=bank)
                if up != 'M': d.line([X, Y + 1, X + 15, Y + 1], fill=D1)
                for i in range(16):
                    if i % 2 == 0: px(X + i, Y + 4, W3)
                    if (i + 1) % 3 == 0: px(X + i, Y + 5, W2)
            if dn and not iswater(dn):
                for i in range(16):
                    px(X + i, Y + 15, W3 if i % 3 else W2)
                    if i % 2: px(X + i, Y + 14, W2)
            if lf and not iswater(lf):
                d.line([X, Y, X, Y + 15], fill=OL)
                for i in range(16):
                    px(X + 1, Y + i, W3 if i % 3 else W2)
                    if i % 2: px(X + 2, Y + i, W2)
            if rt and not iswater(rt):
                d.line([X + 15, Y, X + 15, Y + 15], fill=OL)
                for i in range(16):
                    px(X + 14, Y + i, W3 if i % 3 else W2)
                    if i % 2: px(X + 13, Y + i, W2)
        elif c == 'M':
            dn = tt(tx, ty + 1)
            if dn and dn not in ('M', '~'):
                for yy in range(9, 16):
                    for xx in range(16):
                        col = R1
                        if (xx + (yy // 3)) % 4 == 0: col = R0
                        elif (xx + (yy // 3)) % 4 == 1: col = R2
                        px(X + xx, Y + yy, col)
                d.line([X, Y + 9, X + 15, Y + 9], fill=R3)
                d.line([X, Y + 15, X + 15, Y + 15], fill=OL)
                for xx in range(16):  # shadow on ground below
                    px(X + xx, Y + 16, G0 if dn != '#' else D0)
                    if xx % 2: px(X + xx, Y + 17, G0 if dn != '#' else D0)
        elif c == '#':
            for (dx, dy) in ((0, -1), (0, 1), (-1, 0), (1, 0)):
                n = tt(tx + dx, ty + dy)
                if n is None or ispath(n) or n == 'M': continue
                for i in range(16):
                    j = hn(tx * 16 + i, ty * 16 + dx * 3 + dy * 7, 2)
                    if dy == -1: ex, ey, ix, iy = X + i, Y, X + i, Y + 1
                    elif dy == 1: ex, ey, ix, iy = X + i, Y + 15, X + i, Y + 14
                    elif dx == -1: ex, ey, ix, iy = X, Y + i, X + 1, Y + i
                    else: ex, ey, ix, iy = X + 15, Y + i, X + 14, Y + i
                    if j < .4: px(ex, ey, G1); px(ix, iy, D0)
                    else: px(ex, ey, D0)
            # round outer corners
            for (dx, dy, cx, cy) in ((-1, -1, 0, 0), (1, -1, 15, 0), (-1, 1, 0, 15), (1, 1, 15, 15)):
                a, b = tt(tx + dx, ty), tt(tx, ty + dy)
                if a and b and not ispath(a) and not ispath(b) and a != 'M' and b != 'M':
                    sx, sy = (1 if cx == 0 else -1), (1 if cy == 0 else -1)
                    px(X + cx, Y + cy, G1); px(X + cx + sx, Y + cy, G1); px(X + cx, Y + cy + sy, G1)
                    px(X + cx + sx, Y + cy + sy, D0)
        elif c == '=':
            d.rectangle([X, Y + 2, X + 15, Y + 13], fill=OL)
            d.rectangle([X, Y + 3, X + 15, Y + 12], fill=(152, 102, 58))
            for xx in range(0, 16, 4): d.line([X + xx, Y + 4, X + xx, Y + 11], fill=(100, 62, 38))
            d.line([X, Y + 3, X + 15, Y + 3], fill=(206, 152, 92)); d.line([X, Y + 12, X + 15, Y + 12], fill=(206, 152, 92))
            for xx in range(2, 16, 8):
                d.rectangle([X + xx, Y, X + xx + 1, Y + 3], fill=(110, 70, 40)); d.rectangle([X + xx, Y + 12, X + xx + 1, Y + 15], fill=(110, 70, 40))

# grass tufts & flowers
occupied = set()
for ty in range(TH):
    for tx in range(TW):
        if G[ty][tx] != '.': continue
        X, Y = tx * T, ty * T
        for k in range(3):
            if hn(tx, ty, 20 + k) < .55:
                a, b = int(hn(tx, ty, 30 + k) * 12) + 2, int(hn(tx, ty, 40 + k) * 11) + 3
                px(X + a, Y + b, G0); px(X + a + 2, Y + b, G0); px(X + a + 1, Y + b + 1, G0)
                px(X + a, Y + b - 1, G3); px(X + a + 2, Y + b - 1, G3)
        if hn(tx, ty, 50) < .22:
            a, b = int(hn(tx, ty, 51) * 10) + 3, int(hn(tx, ty, 52) * 10) + 3
            fc = [(250, 220, 90), (240, 110, 140), (250, 250, 250), (150, 140, 240)][int(hn(tx, ty, 53) * 4)]
            for (u, v) in ((0, -1), (-1, 0), (1, 0), (0, 1)): px(X + a + u, Y + b + v, fc)
            px(X + a, Y + b, (250, 200, 60) if fc != (250, 220, 90) else (230, 120, 40))

# ------------------------------------------------------------------ sprites
def tree():
    im = new(16, 20)
    ball(im, 4.5, 10, 4.5, 4.5, ((26, 84, 48), (44, 124, 60), (78, 162, 74)))
    ball(im, 11.5, 10, 4.5, 4.5, ((26, 84, 48), (44, 124, 60), (78, 162, 74)))
    ball(im, 8, 6.5, 6.5, 6.2, ((26, 84, 48), (44, 124, 60), (78, 162, 74)))
    p = im.load()
    for (a, b) in ((5, 3), (6, 3), (5, 4), (3, 8)): p[a, b] = (130, 200, 100, 255)
    d2 = ImageDraw.Draw(im)
    d2.rectangle([7, 14, 9, 19], fill=(110, 72, 44)); d2.line([9, 14, 9, 19], fill=(76, 48, 32))
    d2.line([7, 14, 9, 14], fill=(26, 84, 48))
    return outline(im)

def pine():
    im = new(14, 22); p = im.load()
    for layer, (top, bot, hw) in enumerate(((0, 8, 4), (5, 13, 6), (10, 18, 7))):
        for y in range(top, bot):
            w = (y - top + 1) / (bot - top) * hw
            for x in range(14):
                dx = x + .5 - 7
                if abs(dx) <= w:
                    col = (40, 110, 70) if dx < -1 else (26, 80, 56) if dx < 2 else (18, 58, 44)
                    if y == bot - 1 and (x % 2): col = (18, 58, 44)
                    p[x, y] = col + (255,)
    for y in range(18, 22):
        p[6, y] = (110, 72, 44, 255); p[7, y] = (76, 48, 32, 255)
    return outline(im)

def mountain(w, h, r):
    im = new(w, h); p = im.load(); cx = w / 2; off = r.uniform(-3, 3)
    for y in range(h):
        t = (y + 1) / h; hw = t * w / 2
        for x in range(w):
            dx = x + .5 - cx
            if abs(dx) <= hw:
                ridge = cx + off * (1 - t) + math.sin(y * .6) * 1.4 * t
                left = x < ridge
                snow = h * .34 + math.sin(x * 1.1) * 2.2 + math.cos(x * .5) * 1.5
                if y < snow: col = SN1 if left else SN2
                else:
                    col = R2 if left else R0
                    if left and (x + y) % 2 and x > ridge - 3: col = R1
                    if left and (x * 3 + y) % 11 == 0: col = R3
                    if not left and (x - y) % 7 == 0: col = (46, 40, 54)
                p[x, y] = col + (255,)
    return outline(im)

def house(roof, roofd, roofl):
    im = new(30, 31); dd = ImageDraw.Draw(im); p = im.load()
    WALL, WALLD, TIM = (232, 212, 170), (196, 172, 134), (120, 78, 48)
    dd.rectangle([3, 15, 26, 30], fill=WALL)
    dd.rectangle([20, 15, 26, 30], fill=WALLD)
    dd.line([3, 15, 3, 30], fill=TIM); dd.line([26, 15, 26, 30], fill=TIM); dd.line([3, 22, 26, 22], fill=TIM)
    dd.line([14, 15, 14, 21], fill=TIM)
    dd.rectangle([12, 22, 17, 30], fill=(96, 60, 36)); dd.rectangle([13, 23, 16, 30], fill=(132, 86, 50))
    dd.line([14, 24, 14, 30], fill=(96, 60, 36)); p[16, 27] = (250, 210, 80, 255)
    for wx in (6, 20):
        dd.rectangle([wx, 17, wx + 4, 21], fill=OL); dd.rectangle([wx + 1, 18, wx + 3, 20], fill=(250, 214, 110))
        p[wx + 1, 18] = (255, 250, 220, 255)
    dd.rectangle([5, 29, 10, 30], fill=(80, 150, 70))  # flower box
    p[6, 28] = (240, 100, 130, 255); p[8, 28] = (250, 220, 90, 255)
    dd.rectangle([20, 2, 23, 9], fill=R2); dd.line([23, 2, 23, 9], fill=R0); dd.line([20, 2, 23, 2], fill=R3)
    for y in range(4, 17):
        hw = 6 + (y - 4) * 0.75 + (1 if y >= 15 else 0)
        for x in range(30):
            dx = x + .5 - 15
            if abs(dx) <= hw:
                col = roofl if dx < -hw + 3 else roof if dx < hw - 4 else roofd
                if (y - 4) % 3 == 2: col = roofd
                elif (x + (y // 3) * 2) % 5 == 0 and (y - 4) % 3 == 1: col = roofd
                p[x, y] = col + (255,)
    dd.line([9, 4, 20, 4], fill=roofl)
    return outline(im)

def castle():
    w, h = 48, 62; im = new(w, h); dd = ImageDraw.Draw(im); p = im.load()
    ST, STD, STL, STK = (156, 154, 172), (114, 112, 134), (190, 190, 204), (86, 84, 104)
    def stone(x0, y0, x1, y1, shade=False):
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                col = ST
                if shade and x > x1 - 3: col = STD
                if (y - y0) % 5 == 4: col = STK
                elif (x + (8 if ((y - y0) // 5) % 2 else 0)) % 9 == 0: col = STK
                elif (y - y0) % 5 == 0: col = STL if not (shade and x > x1 - 3) else ST
                p[x, y] = col + (255,)
    def crenel(x0, x1, y):
        for x in range(x0, x1 + 1, 4):
            dd.rectangle([x, y, min(x + 1, x1), y + 2], fill=ST); p[x, y] = STL + (255,)
    stone(5, 26, 42, 61); crenel(5, 42, 23)
    stone(16, 12, 31, 40, True); crenel(16, 31, 9)
    for tx in (0, 36):
        stone(tx, 20, tx + 11, 61, True)
        for y in range(4, 21):
            hw = (y - 4) / 16 * 7.5
            for x in range(tx, tx + 12):
                dx = x + .5 - (tx + 6)
                if abs(dx) <= hw:
                    col = (96, 118, 220) if dx < -1 else (64, 82, 178) if dx < 3 else (44, 56, 132)
                    if (y % 3 == 0): col = (44, 56, 132)
                    p[x, y] = col + (255,)
        dd.rectangle([tx + 4, 30, tx + 6, 35], fill=OL); dd.rectangle([tx + 5, 31, tx + 5, 34], fill=(250, 210, 90))
        dd.line([tx + 6, 0, tx + 6, 4], fill=OL)
    dd.rectangle([22, 18, 25, 23], fill=OL); dd.rectangle([23, 19, 24, 22], fill=(250, 210, 90))
    dd.line([23, 0, 23, 9], fill=OL)
    dd.polygon([(24, 0), (31, 2), (24, 5)], fill=(220, 50, 50)); dd.line([24, 4, 29, 3], fill=(160, 30, 40))
    # gate
    dd.rectangle([18, 46, 29, 61], fill=OL); dd.pieslice([18, 40, 29, 52], 180, 360, fill=OL)
    for x in range(19, 29, 2): dd.line([x, 45, x, 61], fill=(70, 64, 76))
    for y in range(47, 61, 3): dd.line([19, y, 28, y], fill=(70, 64, 76))
    for bx in (9, 34):
        dd.rectangle([bx, 30, bx + 4, 40], fill=(196, 40, 50)); dd.line([bx + 4, 30, bx + 4, 40], fill=(140, 24, 36))
        p[bx + 2, 34] = (250, 210, 80, 255); p[bx + 1, 41] = (196, 40, 50, 255); p[bx + 3, 41] = (196, 40, 50, 255)
    return outline(im)

def cave():
    im = new(30, 22)
    ball(im, 15, 16, 15, 14, (R0, R1, R2))
    dd = ImageDraw.Draw(im); p = im.load()
    dd.pieslice([7, 6, 22, 30], 180, 360, fill=OL); dd.rectangle([7, 18, 22, 21], fill=OL)
    dd.pieslice([9, 8, 20, 30], 180, 360, fill=(10, 6, 14)); dd.rectangle([9, 18, 20, 21], fill=(10, 6, 14))
    p[12, 15] = (255, 70, 40, 255); p[17, 15] = (255, 70, 40, 255)
    p[12, 14] = (255, 160, 60, 255); p[17, 14] = (255, 160, 60, 255)
    for (a, b) in ((4, 12), (24, 9), (26, 14)): p[a, b] = R3 + (255,)
    for x in range(9, 21, 3): p[x, 9 if 11 < x < 18 else 12] = R3 + (255,)  # teeth
    return outline(im)

def well():
    im = new(16, 18); dd = ImageDraw.Draw(im)
    dd.rectangle([2, 4, 3, 12], fill=(120, 78, 48)); dd.rectangle([12, 4, 13, 12], fill=(120, 78, 48))
    dd.polygon([(0, 5), (8, 0), (15, 5)], fill=(196, 56, 50)); dd.line([8, 0, 15, 5], fill=(140, 36, 40))
    dd.rectangle([1, 11, 14, 17], fill=R2)
    for x in range(1, 15, 3): dd.line([x, 11, x, 17], fill=R1)
    dd.line([1, 14, 14, 14], fill=R1); dd.line([1, 11, 14, 11], fill=R3)
    dd.rectangle([4, 9, 11, 11], fill=W0); dd.line([7, 5, 7, 9], fill=(90, 70, 50))
    return outline(im)

CHEST = strings([
    ".GGGGGGGGGG.",
    "GBBBBYYBBBBG",
    "GbbbbYYbbbbG",
    "GGGGGYYGGGGG",
    "GBBBBYyBBBBG",
    "GBBBBBBBBBBG",
    "GbbbbbbbbbbG",
    "GGGGGGGGGGGG"], {'G': (110, 70, 40), 'B': (196, 132, 64), 'b': (156, 98, 50), 'Y': (250, 210, 80), 'y': (180, 130, 40)})
SIGN = strings([
    "WWWWWWWWWWW.",
    "WwwwwwwwwwWW",
    "WwkwkkwkwwWW",
    "WWWWWWWWWWW.",
    ".....PP.....",
    ".....PP.....",
    ".....PP.....",
    ".....PP....."], {'W': (196, 140, 80), 'w': (226, 180, 116), 'k': (90, 56, 36), 'P': (120, 78, 48)})
FENCE = strings([
    ".P......P......P",
    "PpP....PpP....Pp",
    "RRRRRRRRRRRRRRRR",
    "PpP....PpP....Pp",
    "RRRRRRRRRRRRRRRR",
    "PpP....PpP....Pp",
    "PpP....PpP....Pp"], {'P': (196, 150, 96), 'p': (150, 104, 62), 'R': (176, 128, 78)})
BAT = strings([
    "W...........W.",
    "WW...e.e...WW.",
    "WWW..BBB..WWW.",
    "WWWWBrBrBWWWW.",
    ".WWWBBBBBWWW..",
    "..W.BwBwB.W...",
    ".....BBB......"], {'W': (110, 70, 140), 'B': (70, 46, 96), 'e': (70, 46, 96), 'r': (255, 70, 70), 'w': (250, 250, 250)})
BUBBLE = strings([
    ".WWWWW.",
    "WWWRWWW",
    "WWWRWWW",
    "WWWRWWW",
    "WWWWWWW",
    "WWWRWWW",
    ".WWWWW.",
    "...WW..",
    "...W..."], {'W': (250, 250, 250), 'R': (220, 50, 50)})
MARK = strings([
    "...Y...",
    "..YyY..",
    ".YyYyY.",
    "YyYOYyY",
    ".YYOYY.",
    "..YYY..",
    "...Y..."], {'Y': (250, 210, 80), 'y': (255, 244, 180), 'O': (200, 130, 30)})

def slime(cols):
    im = new(14, 12)
    ball(im, 7, 11.5, 7, 11, cols)
    p = im.load()
    for x in range(14): p[x, 11] = (0, 0, 0, 0) if p[x, 11][3] == 0 else cols[0] + (255,)
    for (a, b) in ((4, 6), (9, 6)):
        p[a, b] = OL + (255,); p[a, b + 1] = OL + (255,); p[a + 1, b] = OL + (255,); p[a + 1, b + 1] = OL + (255,)
        p[a, b] = (250, 250, 250, 255)
    p[3, 3] = (255, 255, 255, 255); p[4, 3] = (255, 255, 255, 255); p[3, 4] = (255, 255, 255, 255)
    return outline(im)

CH_PAL = {'S': (244, 196, 150), 's': (206, 150, 112), 'e': OL, 'K': (60, 44, 40), 'k': (40, 30, 30), 'W': (220, 224, 236), 'w': (150, 156, 176)}
def char(rows, extra):
    pal = dict(CH_PAL); pal.update(extra)
    return outline(strings(rows, pal))

KNIGHT = char([
    "...HHHHHH....",
    "..HhhhhhhH...",
    "..HhSSSSSh...",
    "..hSeSSeSS...",
    "...SSSSsS....",
    "..cAAAAAAc..W",
    ".cAAaAAaAAc.W",
    ".cSAAYYAASc.W",
    ".c.AAAAAA.cGG",
    "...BBBBBB..g.",
    "...BB..BB....",
    "..KKK..KKK..."], {'H': (124, 74, 38), 'h': (90, 52, 30), 'c': (196, 46, 50), 'A': (184, 190, 206), 'a': (130, 136, 160),
                      'Y': (250, 210, 80), 'B': (60, 80, 150), 'G': (200, 150, 60), 'g': (120, 80, 40)})
MAGE = char([
    ".....TT......",
    "....TTtT.....",
    "...TTTtTT....",
    ".TTTTTTTTTT..",
    "..hSSSSSSh...",
    "..hSeSSeSh...",
    "...SSSSsS..Y.",
    "..RRRRRRRR.w.",
    ".RRRrRRrRRRw.",
    ".RSRRYYRRSRw.",
    "..RRRRRRRR.w.",
    "..RRrRRrRR.w.",
    "..KKK..KKK..."], {'T': (92, 60, 170), 't': (250, 210, 80), 'h': (200, 200, 210), 'R': (110, 74, 190), 'r': (76, 50, 140),
                      'Y': (255, 230, 90), 'w': (140, 96, 56)})
HEALER = char([
    "...LLLLLL....",
    "..LLllllLL...",
    "..LlSSSSlL...",
    ".LLSeSSeSL...",
    ".L.SSSSsS.L..",
    "..UUUUUUUU...",
    ".UUuUUUUuUU..",
    ".USUUccUUSU..",
    "..UUUccUUU...",
    "..UUUUUUUU...",
    "..UuUUUUuU...",
    "...KK..KK...."], {'L': (250, 214, 110), 'l': (220, 170, 70), 'U': (90, 170, 230), 'u': (54, 116, 190), 'c': (250, 250, 250)})
RANGER = char([
    "...OOOOOO....",
    "..OOooooOO...",
    "..OoSSSSoO...",
    "..OSeSSeSO..b",
    "...SSSSsS..bb",
    "..OOVVVVOO.b.",
    ".OVVVVVVVVOb.",
    ".OSVVYYVVSOb.",
    "..VVVVVVVV.bb",
    "...BBBBBB...b",
    "...BB..BB....",
    "..KKK..KKK..."], {'O': (54, 120, 64), 'o': (36, 88, 50), 'V': (120, 90, 56), 'Y': (250, 210, 80), 'B': (80, 70, 60),
                      'b': (176, 124, 70)})

# ------------------------------------------------------------------ place map sprites
sprites = []  # (bottom_y, x, y, img, shadow)
def add(img, x, y, shadow=True):
    sprites.append((y + img.size[1], x, y, img, shadow))

r = random.Random(5)
# mountains
for ty in range(0, 5):
    for tx in range(TW):
        if G[ty][tx] != 'M': continue
        if 5 <= tx <= 9 and ty >= 2: continue
        if r.random() < (.7 if ty < 3 else .55):
            w = r.choice([26, 30, 34, 40, 44]); h = int(w * r.uniform(.75, .95))
            x = tx * T + 8 - w // 2 + r.randint(-4, 4); yb = ty * T + 12 + r.randint(-3, 3)
            add(mountain(w, h, r), x, yb - h, False)
for (x, yb, w) in ((70, 46, 40), (150, 44, 44), (110, 28, 34)):
    add(mountain(w, int(w * .85), r), x, yb - int(w * .85), False)
add(cave(), 7 * T - 7, 3 * T - 6, False)

TREE, PINE = tree(), pine()
for ty in range(TH):
    for tx in range(TW):
        c = G[ty][tx]
        if c == 'T': add(TREE, tx * T + r.randint(-2, 2) - 1, ty * T - 5 + r.randint(-2, 2))
        elif c == 'P': add(PINE, tx * T + 1 + r.randint(-1, 1), ty * T - 8 + r.randint(-1, 1))
for (tx, ty) in ((16, 7), (17, 13), (11, 18), (16, 16), (10, 4), (12, 8)):
    add(TREE, tx * T - 1, ty * T - 5)

add(castle(), 15 * T - 1, 11 * T - 63)
add(MARK.resize((7, 7)), 0, 0, False); sprites.pop()
add(outline(MARK), 16 * T + 4, 11 * T - 76, False)

RED = ((150, 36, 40), (204, 56, 52), (240, 120, 96))
BLUE = ((40, 70, 150), (66, 112, 210), (130, 180, 250))
add(house(RED[1], RED[0], RED[2]), 8 * T + 1, 10 * T - 15)
add(house(BLUE[1], BLUE[0], BLUE[2]), 4 * T - 2, 10 * T - 15)
add(house((204, 130, 50), (150, 90, 36), (240, 180, 90)), 9 * T, 14 * T - 15)
add(house(RED[1], RED[0], RED[2]), 3 * T + 4, 14 * T - 14)
add(well(), 5 * T + 4, 12 * T - 4)
add(outline(SIGN), 8 * T + 2, 5 * T + 4)
add(outline(CHEST), 3 * T + 1, 6 * T + 4)
add(outline(FENCE), 9 * T, 16 * T + 6, False)
add(outline(FENCE), 10 * T + 16, 16 * T + 6, False)

add(slime(((36, 110, 50), (70, 176, 70), (150, 230, 120))), 10 * T + 1, 6 * T + 3)
add(outline(BUBBLE), 10 * T + 5, 5 * T + 3, False)
add(slime(((40, 70, 150), (66, 120, 220), (150, 200, 255))), 11 * T + 1, 14 * T + 2)
add(slime(((110, 40, 130), (160, 70, 190), (214, 140, 240))), 16 * T + 1, 13 * T + 3)
add(slime(((150, 36, 40), (214, 60, 52), (250, 150, 110))), 3 * T + 1, 16 * T + 3)
add(outline(BAT), 5 * T, 6 * T - 2, False)

add(KNIGHT, 7 * T + 1, 8 * T)
add(RANGER, 6 * T - 3, 8 * T + 9)
add(HEALER, 8 * T + 4, 8 * T + 10)
add(MAGE, 7 * T, 9 * T + 6)

shadow_layer = new(MW, MH); sd = ImageDraw.Draw(shadow_layer)
for (yb, x, y, im, sh) in sprites:
    if sh:
        w = im.size[0]
        sd.ellipse([x + 2, yb - 4, x + w - 3, yb + 1], fill=(10, 20, 10, 70))
# bat shadow
sd.ellipse([5 * T + 3, 7 * T + 6, 5 * T + 12, 7 * T + 9], fill=(10, 20, 10, 70))
mp.alpha_composite(shadow_layer)
for (yb, x, y, im, sh) in sorted(sprites, key=lambda s: s[0]):
    mp.alpha_composite(im, (x, y))

# selection cursor around hero
cd = ImageDraw.Draw(mp)
cx0, cy0 = 7 * T - 1, 8 * T - 2
for (ax, ay, sx, sy) in ((0, 0, 1, 1), (17, 0, -1, 1), (0, 17, 1, -1), (17, 17, -1, -1)):
    for i in range(4):
        mp.putpixel((cx0 + ax + sx * i, cy0 + ay), (250, 220, 90, 255))
        mp.putpixel((cx0 + ax, cy0 + ay + sy * i), (250, 220, 90, 255))

# ------------------------------------------------------------------ UI canvas (base res)
BW, BH = 300, 560
ui = Image.new("RGBA", (BW, BH), (28, 25, 36, 255)); U = ImageDraw.Draw(ui)
for y in range(0, BH, 12):  # brick wall bg
    U.line([0, y, BW, y], fill=(20, 18, 27))
    off = 0 if (y // 12) % 2 else 19
    for x in range(off, BW, 38): U.line([x, y, x, y + 11], fill=(20, 18, 27))

texts = []
def text(x, y, s, col=(236, 230, 244), size=8, anchor="la"):
    texts.append((x, y, s, col, size, anchor))

def panel(x0, y0, x1, y1, fill=(44, 40, 56)):
    U.rectangle([x0, y0, x1, y1], fill=OL)
    U.rectangle([x0 + 1, y0 + 1, x1 - 1, y1 - 1], fill=fill)
    U.line([x0 + 1, y0 + 1, x1 - 1, y0 + 1], fill=(76, 70, 92)); U.line([x0 + 1, y0 + 1, x0 + 1, y1 - 1], fill=(76, 70, 92))
    U.line([x0 + 1, y1 - 1, x1 - 1, y1 - 1], fill=(30, 27, 38)); U.line([x1 - 1, y0 + 1, x1 - 1, y1 - 1], fill=(30, 27, 38))

def bar(x, y, w, h, frac, col, cold):
    U.rectangle([x, y, x + w, y + h], fill=OL)
    U.rectangle([x + 1, y + 1, x + w - 1, y + h - 1], fill=(12, 10, 16))
    fw = int((w - 2) * frac)
    if fw > 0:
        U.rectangle([x + 1, y + 1, x + fw, y + h - 1], fill=col)
        U.line([x + 1, y + h - 1, x + fw, y + h - 1], fill=cold)
        for sx in range(x + 6, x + fw, 6): U.line([sx, y + 1, sx, y + h - 1], fill=cold)

# top bar
panel(3, 3, 296, 27)
text(9, 7, "Wyrmhollow", (255, 214, 90), 11)
coin = new(7, 7); ball(coin, 3.5, 3.5, 3.5, 3.5, ((190, 120, 30), (250, 196, 60), (255, 240, 160)))
ui.alpha_composite(outline(coin), (176, 10))
text(187, 9, "1 250", (255, 230, 150), 8)
text(224, 9, "Den 3 · ráno", (190, 184, 210), 8)

# map frame
panel(3, 31, 296, 360, (20, 16, 28))
ui.alpha_composite(mp, (6, 36))
U.rectangle([5, 35, 294, 356], outline=OL)

def mini_label(x, y, s, col=(255, 236, 200), w=None):
    w = w or int(len(s) * 4.3) + 8
    x0 = x - w // 2
    panel(x0, y, x0 + w, y + 11, (36, 30, 46))
    text(x, y + 2, s, col, 7, "ma")
mini_label(6 + 7 * T + 8, 36 + 2 * T - 2, "Dračí sluj", (255, 150, 120))
mini_label(6 + 16 * T - 6, 36 + 11 * T + 3, "Hrad Korunov", (255, 236, 200))
mini_label(6 + 5 * T + 8, 36 + 15 * T + 10, "Lipová", (200, 240, 180))

# location banner (top-left of map)
panel(10, 40, 98, 66, (36, 30, 46))
text(15, 42, "Údolí Lipové", (255, 214, 90), 8)
text(15, 53, "Nebezpečí", (220, 200, 230), 7)
STAR = ["...Y...", "..YYY..", "YYYYYYY", ".YYYYY.", ".YY.YY.", "Y.....Y"]
for k in range(3):
    pal = {'Y': (250, 210, 80)} if k < 2 else {'Y': (80, 72, 96)}
    ui.alpha_composite(outline(strings(STAR, pal)), (60 + k * 10, 54))

# minimap (top-right)
mx0, my0 = 234, 40
panel(mx0, my0, mx0 + 56, my0 + 50, (24, 40, 80))
mm = Image.new("RGBA", (52, 46)); mmp = mm.load()
for y in range(46):
    for x in range(52):
        nx, ny = (x - 26) / 22, (y - 23) / 19
        n = .15 * math.sin(x * .5) + .12 * math.cos(y * .7 + x * .2)
        dist = nx * nx + ny * ny + n
        if dist > 1: col = W1 if (x + y) % 7 else W2
        elif dist > .85: col = SA
        elif y < 12 + math.sin(x * .4) * 2: col = SN1 if y < 6 else R2
        elif nx < -.25 and -0.5 < ny < .4: col = (36, 100, 56)
        elif nx > .25 and ny > .25: col = (78, 100, 66)
        else: col = G1
        if abs(x - 30) < 1 and 10 < y < 40: col = W2
        mmp[x, y] = col + (255,)
ui.alpha_composite(mm, (mx0 + 2, my0 + 2))
U.rectangle([mx0 + 14, my0 + 12, mx0 + 31, my0 + 31], outline=(250, 250, 250))
U.rectangle([mx0 + 21, my0 + 20, mx0 + 22, my0 + 21], fill=(255, 70, 60))
U.rectangle([mx0 + 41, my0 + 36, mx0 + 43, my0 + 38], fill=(160, 70, 200))  # tower

# encounter tooltip
panel(196, 36 + 4 * T + 10, 290, 36 + 4 * T + 34, (36, 30, 46))
text(201, 36 + 4 * T + 12, "Lesní sliz  Úr. 3", (150, 230, 120), 7)
text(201, 36 + 4 * T + 22, "Kontakt = tahový boj", (200, 190, 220), 7)

# log
panel(3, 364, 296, 396)
mk = outline(MARK); ui.alpha_composite(mk, (9, 368))
text(21, 368, "Úkol: Doruč královu pečeť na Hrad Korunov", (255, 214, 90), 7)
text(9, 382, "V Šerém hvozdu se rojí slizy. Buď opatrný!", (200, 194, 216), 7)

# party
text(6, 400, "Družina", (255, 214, 90), 10)
text(294, 403, "Úr. družiny 5", (190, 184, 210), 7, "ra")

ICONS = {
    'fire': strings(["...R...", "..RrR..", ".RrRRR.", "RrRRRRR", ".RRRRd.", "..RRd..", "...d..."],
                    {'R': (220, 56, 50), 'r': (255, 160, 130), 'd': (150, 30, 36)}),
    'bolt': strings([".YYYYY.", "YYYOYYY", "YYOOYYY", "YOOOOOY", "YYYOOYY", "YYYOYYY", ".YYYYY."],
                    {'Y': (250, 200, 60), 'O': (130, 80, 20)}),
    'water': strings(["...B...", "..BbB..", "..BbB..", ".BbBBB.", "BBBBBBB", "BBBBBdB", ".BBBdB."],
                     {'B': (60, 130, 230), 'b': (190, 230, 255), 'd': (30, 70, 160)}),
    'leaf': strings([".GGGGG.", "GgGGGGG", "GgGGGGG", "GGGGGGG", "GGGGGGd", "GGGGGdd", ".GGGdd."],
                    {'G': (60, 170, 70), 'g': (170, 240, 140), 'd': (30, 110, 50)}),
}
party = [
    ("Bořek", "Rytíř", KNIGHT, 'fire', (68, 34, 34), 48, 52, 8, 12, "Ohnivý sek"),
    ("Jiskra", "Mág", MAGE, 'bolt', (46, 40, 30), 30, 30, 18, 20, "Hromobití"),
    ("Rosa", "Léčitelka", HEALER, 'water', (30, 46, 72), 34, 36, 15, 16, "Pramen života"),
    ("Mech", "Hraničář", RANGER, 'leaf', (30, 60, 40), 38, 40, 6, 10, "Kořenová past"),
]
for i, (name, cls, spr, el, bgc, hp, hpm, mpv, mpm, skill) in enumerate(party):
    cx = 4 + (i % 2) * 148; cy = 414 + (i // 2) * 56
    panel(cx, cy, cx + 144, cy + 52)
    panel(cx + 4, cy + 4, cx + 39, cy + 47, (20, 16, 28))
    U.rectangle([cx + 6, cy + 38, cx + 37, cy + 45], fill=bgc)
    big = spr.resize((spr.size[0] * 2, spr.size[1] * 2), Image.NEAREST)
    ui.alpha_composite(big, (cx + 22 - big.size[0] // 2, cy + 44 - big.size[1]))
    ui.alpha_composite(outline(ICONS[el]), (cx + 44, cy + 5))
    text(cx + 55, cy + 4, name, (240, 236, 250), 9)
    text(cx + 140, cy + 6, cls, (160, 152, 184), 7, "ra")
    bar(cx + 44, cy + 17, 96, 9, hp / hpm, (70, 200, 80), (40, 140, 56))
    text(cx + 47, cy + 18, f"{hp} / {hpm}", (240, 255, 240), 7)
    bar(cx + 44, cy + 28, 96, 9, mpv / mpm, (70, 130, 230), (40, 86, 170))
    text(cx + 47, cy + 29, f"mana {mpv} / {mpm}", (230, 240, 255), 7)
    text(cx + 44, cy + 40, skill, (176, 168, 196), 7)

# buttons
for i, b in enumerate(["Družina", "Batoh", "Úkoly", "Menu"]):
    bx = 4 + i * 73
    panel(bx, 530, bx + 69, 550, (52, 46, 66))
    text(bx + 35, 534, b, (236, 230, 244), 8, "ma")

# ------------------------------------------------------------------ upscale + text
out = ui.resize((BW * S, BH * S), Image.NEAREST).convert("RGB")
D = ImageDraw.Draw(out); D.fontmode = "1"
fonts = {}
for (x, y, s, col, size, anchor) in texts:
    f = fonts.setdefault(size, ImageFont.truetype(FONT, int(size * S * 1.05)))
    D.text((x * S + S, y * S + S), s, font=f, fill=OL, anchor=anchor)
    D.text((x * S, y * S), s, font=f, fill=col, anchor=anchor)
out.save(os.path.join(os.path.dirname(__file__), "..", "navrhy", "mapa_v2.png"))
print(out.size)
