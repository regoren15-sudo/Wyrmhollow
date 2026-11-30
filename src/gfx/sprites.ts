import { Deco } from '../world/types';
import { mulberry32 } from '../world/rng';
import { OUTLINE, Pix, RGB } from './pixel';

export const PAL = {
  g0: [46, 112, 62], g1: [70, 150, 70], g2: [96, 176, 78], g3: [150, 210, 98],
  d0: [112, 72, 46], d1: [172, 122, 74], d2: [204, 160, 104],
  w0: [30, 54, 116], w1: [44, 90, 172], w2: [74, 136, 214], w3: [188, 230, 252],
  r0: [62, 54, 70], r1: [98, 88, 100], r2: [136, 124, 128], r3: [178, 168, 162],
  sa: [226, 200, 136], sb: [200, 170, 108],
  sn1: [240, 246, 252], sn2: [182, 198, 226],
  trunk: [110, 72, 44], trunkD: [76, 48, 32],
} satisfies Record<string, RGB>;

const LEAF: [RGB, RGB, RGB] = [[26, 84, 48], [44, 124, 60], [78, 162, 74]];

const LEAF_DARK: [RGB, RGB, RGB] = [[20, 70, 46], [34, 106, 58], [62, 140, 70]];
const LEAF_LIGHT: [RGB, RGB, RGB] = [[40, 104, 50], [70, 150, 64], [120, 190, 86]];

function tree(leaf: [RGB, RGB, RGB] = LEAF, fruit?: RGB): Pix {
  const p = new Pix(16, 20);
  p.ball(4.5, 10, 4.5, 4.5, ...leaf);
  p.ball(11.5, 10, 4.5, 4.5, ...leaf);
  p.ball(8, 6.5, 6.5, 6.2, ...leaf);
  for (const [a, b] of [[5, 3], [6, 3], [5, 4], [3, 8]]) p.set(a, b, shadeLight(leaf[2]));
  if (fruit) for (const [a, b] of [[4, 6], [10, 4], [12, 10], [6, 11], [9, 8]]) p.set(a, b, fruit);
  p.rect(7, 14, 9, 19, PAL.trunk);
  p.rect(9, 14, 9, 19, PAL.trunkD);
  p.rect(7, 14, 9, 14, leaf[0]);
  return p.outlined();
}

function smallTree(leaf: [RGB, RGB, RGB]): Pix {
  const p = new Pix(12, 16);
  p.ball(6, 6, 5.5, 5.5, ...leaf);
  p.set(4, 3, shadeLight(leaf[2])); p.set(4, 4, shadeLight(leaf[2]));
  p.rect(5, 11, 6, 15, PAL.trunk);
  p.rect(6, 11, 6, 15, PAL.trunkD);
  return p.outlined();
}

function shadeLight(c: RGB): RGB {
  return [Math.min(255, c[0] + 50), Math.min(255, c[1] + 40), Math.min(255, c[2] + 26)];
}

function pine(snow: boolean): Pix {
  const p = new Pix(14, 22);
  const layers: [number, number, number][] = [[0, 8, 4], [5, 13, 6], [10, 18, 7]];
  for (const [top, bot, hw] of layers)
    for (let y = top; y < bot; y++) {
      const w = ((y - top + 1) / (bot - top)) * hw;
      for (let x = 0; x < 14; x++) {
        const dx = x + 0.5 - 7;
        if (Math.abs(dx) > w) continue;
        let c: RGB = dx < -1 ? [40, 110, 70] : dx < 2 ? [26, 80, 56] : [18, 58, 44];
        if (y === bot - 1 && x % 2) c = [18, 58, 44];
        if (snow && y < top + 3 && dx < 1.5) c = y === top ? PAL.sn1 : (x + y) % 2 ? PAL.sn1 : PAL.sn2;
        p.set(x, y, c);
      }
    }
  for (let y = 18; y < 22; y++) { p.set(6, y, PAL.trunk); p.set(7, y, PAL.trunkD); }
  return p.outlined();
}

function rock(): Pix {
  const p = new Pix(12, 9);
  p.ball(6, 6, 6, 5.5, PAL.r0, PAL.r2, PAL.r3);
  for (let x = 0; x < 12; x++) p.clear(x, 8);
  p.set(4, 4, PAL.r1); p.set(5, 5, PAL.r1); p.set(8, 3, [210, 204, 196]);
  return p.outlined();
}

function bush(): Pix {
  const p = new Pix(12, 9);
  p.ball(4, 5.5, 4, 3.8, ...LEAF);
  p.ball(8, 5.5, 4, 3.8, ...LEAF);
  p.ball(6, 4, 4, 3.8, ...LEAF);
  p.set(4, 4, [230, 60, 70]); p.set(8, 6, [230, 60, 70]); p.set(7, 2, [230, 60, 70]);
  return p.outlined();
}

function cactus(): Pix {
  return Pix.from([
    "....GG....",
    "...GgGG...",
    "...GgGd...",
    "G..GgGd...",
    "Gg.GgGd..G",
    "GgGGgGd.GG",
    ".GGGgGdGGd",
    "...GgGdGd.",
    "...GgGd...",
    "...GgGd...",
    "...GgGd...",
    "...GGGd...",
  ], { G: [70, 150, 70], g: [130, 200, 100], d: [40, 100, 56] }).outlined();
}

function deadTree(): Pix {
  return Pix.from([
    "b.......b..",
    "bb..b..bb..",
    ".bb.b.bb...",
    "..bbbbb..b.",
    "...bBb..bb.",
    "...bBbbbb..",
    "...bBb.....",
    "...bBb.....",
    "...bBb.....",
    "..bbBbb....",
    ".bb.B.bb...",
  ], { b: [92, 74, 60], B: [120, 100, 80] }).outlined();
}

/** Snow-capped mountain of the given size. */
function peak(w: number, h: number, seed: number): Pix {
  const rnd = mulberry32(seed);
  const p = new Pix(w, h);
  const cx = w / 2, off = rnd() * 6 - 3;
  for (let y = 0; y < h; y++) {
    const t = (y + 1) / h, hw = (t * w) / 2;
    for (let x = 0; x < w; x++) {
      const dx = x + 0.5 - cx;
      if (Math.abs(dx) > hw) continue;
      const ridge = cx + off * (1 - t) + Math.sin(y * 0.6) * 1.4 * t;
      const left = x < ridge;
      const snow = h * 0.34 + Math.sin(x * 1.1) * 2.2 + Math.cos(x * 0.5) * 1.5;
      let c: RGB;
      if (y < snow) c = left ? PAL.sn1 : PAL.sn2;
      else {
        c = left ? PAL.r2 : PAL.r0;
        if (left && (x + y) % 2 && x > ridge - 3) c = PAL.r1;
        if (left && (x * 3 + y) % 11 === 0) c = PAL.r3;
        if (!left && (x - y) % 7 === 0) c = [46, 40, 54];
      }
      p.set(x, y, c);
    }
  }
  return p.outlined();
}

export interface SpriteSet {
  /** Object sprites indexed by Deco; Peak has several variants. */
  deco: Map<number, HTMLCanvasElement[]>;
  shadow: HTMLCanvasElement;
}

export function buildSprites(): SpriteSet {
  const deco = new Map<number, HTMLCanvasElement[]>();
  deco.set(Deco.Tree, [tree(), tree(), tree(LEAF_DARK), tree(LEAF_LIGHT), tree(LEAF, [230, 60, 60]), smallTree(LEAF), smallTree(LEAF_LIGHT)].map((t) => t.toCanvas()));
  deco.set(Deco.Pine, [pine(false).toCanvas()]);
  deco.set(Deco.SnowPine, [pine(true).toCanvas()]);
  deco.set(Deco.Rock, [rock().toCanvas()]);
  deco.set(Deco.Bush, [bush().toCanvas()]);
  deco.set(Deco.Cactus, [cactus().toCanvas()]);
  deco.set(Deco.DeadTree, [deadTree().toCanvas()]);
  deco.set(Deco.Peak, [[26, 22], [30, 26], [34, 30], [40, 34], [44, 40], [36, 34]].map(([w, h], i) => peak(w, h, i * 7 + 3).toCanvas()));
  const sh = new Pix(14, 5);
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < 14; x++) {
      const nx = (x + 0.5 - 7) / 7, ny = (y + 0.5 - 2.5) / 2.5;
      if (nx * nx + ny * ny <= 1) sh.set(x, y, [10, 20, 10], 70);
    }
  return { deco, shadow: sh.toCanvas() };
}

// ------------------------------------------------------------------ hero

const HERO_PAL: Record<string, RGB> = {
  H: [124, 74, 38], h: [90, 52, 30], S: [244, 196, 150], s: [206, 150, 112], e: OUTLINE,
  c: [196, 46, 50], A: [184, 190, 206], a: [130, 136, 160], Y: [250, 210, 80], B: [60, 80, 150], K: [60, 44, 40],
};

const HERO_DOWN = [
  "...HHHHHH...",
  "..HhhhhhhH..",
  "..HhSSSSSh..",
  "..hSeSSeSh..",
  "...SSSSsS...",
  "..cAAAAAAc..",
  ".cAAaAAaAAc.",
  ".cSAAYYAASc.",
  ".c.AAAAAA.c.",
  "...BBBBBB...",
];
const HERO_UP = [
  "...HHHHHH...",
  "..HhhhhhhH..",
  "..HhhhhhhH..",
  "..hHHHHHHh..",
  "...hSSSSh...",
  "..cccccccc..",
  ".cccccccccc.",
  ".cSccccccSc.",
  ".cccccccccc.",
  "...BBBBBB...",
];
const HERO_SIDE = [
  "...HHHHH....",
  "..HhhhhhH...",
  "..hhhSSSS...",
  "..hhSSSeS...",
  "...hSSSSs...",
  "...cAAAA....",
  "..ccAAaAA...",
  "..ccAASSA...",
  "..cc.AAAA...",
  "....BBBB....",
];
const LEGS_FRONT = [
  ["...BB..BB...", "..KKK..KKK.."],
  ["...BB..BB...", "..KKK...KK.."],
  ["...BB..BB...", "...KK..KKK.."],
];
const LEGS_SIDE = [
  ["....BB.B....", "...KKK.KK..."],
  ["...BB...B...", "..KKK...KK.."],
  ["....BBB.....", "....KKK....."],
];

/** 16x16 hero frames: [down x3, up x3, right x3, left x3]. Frame 0 is idle. */
export function buildHeroSheet(): HTMLCanvasElement {
  const frames: Pix[] = [];
  const make = (body: string[], legs: string[], bob: number) => {
    const sp = Pix.from([...body, ...legs], HERO_PAL).outlined();
    const f = new Pix(16, 16);
    for (let y = 0; y < sp.h; y++)
      for (let x = 0; x < sp.w; x++) {
        const i = (y * sp.w + x) * 4;
        if (sp.data[i + 3]) f.set(x + 1, y + 2 - bob, [sp.data[i], sp.data[i + 1], sp.data[i + 2]]);
      }
    return f;
  };
  for (const body of [HERO_DOWN, HERO_UP]) for (let k = 0; k < 3; k++) frames.push(make(body, LEGS_FRONT[k], k ? 1 : 0));
  const side = [0, 1, 2].map((k) => make(HERO_SIDE, LEGS_SIDE[k], k ? 1 : 0));
  frames.push(...side, ...side.map((s) => s.flipped()));
  const c = document.createElement('canvas');
  c.width = 16 * frames.length; c.height = 16;
  const ctx = c.getContext('2d')!;
  frames.forEach((f, i) => ctx.drawImage(f.toCanvas(), i * 16, 0));
  return c;
}
