import { OUTLINE, Pix, RGB, makeCanvas } from './pixel';

/**
 * Characters are painted from layered ASCII templates: body, clothes, hair and an optional hat.
 * The same builder makes the hero and every villager (and later the hero's equipment).
 */

export type Hat = 'none' | 'straw' | 'helmet' | 'beanie' | 'souwester' | 'cap' | 'guard';

export interface Look {
  skin: RGB;
  hair: RGB;
  top: RGB;
  pants: RGB;
  boots: RGB;
  belt?: RGB;
  /** Hero cape / sleeves colour. Defaults to a darker top. */
  cape?: RGB;
  hat?: Hat;
  hatColor?: RGB;
  longHair?: boolean;
}

const dk = (c: RGB, f = 0.74): RGB => [c[0] * f, c[1] * f, c[2] * f];
const lt = (c: RGB, d = 40): RGB => [Math.min(255, c[0] + d), Math.min(255, c[1] + d), Math.min(255, c[2] + d)];

const BODY_DOWN = [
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
const BODY_UP = [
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
const BODY_SIDE = [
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

/** Hat rows replace the top three rows of the body: [front, back, side]. */
const HATS: Record<Exclude<Hat, 'none'>, [string[], string[], string[]]> = {
  straw: [
    ["...wwwwww...", ".WwwwwwwwwW.", "..HhSSSSSh.."],
    ["...wwwwww...", ".WwwwwwwwwW.", "..HhhhhhhH.."],
    ["...wwwww....", "WwwwwwwwwW..", "..hhhSSSS..."],
  ],
  helmet: [
    ["...wwwwww...", "..wwwLLwww..", "..WWWWWWWW.."],
    ["...wwwwww...", "..wwwwwwww..", "..WWWWWWWW.."],
    ["...wwwww....", "..wwwwwwLL..", "..WWWWWSS..."],
  ],
  beanie: [
    ["....wWw.....", "..wwwwwwww..", "..WWWWWWWW.."],
    ["....wWw.....", "..wwwwwwww..", "..WWWWWWWW.."],
    ["...wWw......", "..wwwwwww...", "..WWWWWSS..."],
  ],
  souwester: [
    ["...wwwwww...", "..wwwwwwww..", ".WWhSSSShWW."],
    ["...wwwwww...", "..wwwwwwww..", ".WWWWWWWWWW."],
    ["...wwwww....", "..wwwwwww...", "WWWhhSSSS..."],
  ],
  cap: [
    ["...wwwwww...", "..wwwwwwww..", "..HhWWWWWh.."],
    ["...wwwwww...", "..wwwwwwww..", "..HhhhhhhH.."],
    ["...wwwww....", "..wwwwwwwWW.", "..hhhSSSS..."],
  ],
  guard: [
    ["....wLw.....", "..wwwwwwww..", "..WSSSSSSW.."],
    ["....wLw.....", "..wwwwwwww..", "..WWWWWWWW.."],
    ["....wL......", "..wwwwwww...", "..WWWSSSS..."],
  ],
};

function withHat(body: string[], hat: Hat, view: 0 | 1 | 2): string[] {
  if (hat === 'none') return body;
  const rows = HATS[hat][view];
  return [...rows, ...body.slice(3)];
}

function withLongHair(body: string[], view: 0 | 1 | 2): string[] {
  const b = [...body];
  if (view === 0) { b[4] = "..HSSSSsSH.."; b[5] = "..HAAAAAAH.."; }
  if (view === 1) { b[4] = "..HhhhhhhH.."; b[5] = "..HHHHHHHH.."; b[6] = ".cHHHHHHHHc."; }
  if (view === 2) { b[4] = "..HhSSSSs..."; b[5] = "..HcAAAA...."; }
  return b;
}

/** 16x16 frames: [down x3, up x3, right x3, left x3]. Frame 0 of each direction is idle. */
export function buildCharSheet(look: Look): HTMLCanvasElement {
  const pal: Record<string, RGB> = {
    H: look.hair, h: dk(look.hair), S: look.skin, s: dk(look.skin, 0.85), e: OUTLINE,
    c: look.cape ?? dk(look.top, 0.82), A: look.top, a: dk(look.top), Y: look.belt ?? dk(look.pants, 0.7),
    B: look.pants, K: look.boots,
    w: look.hatColor ?? [200, 170, 100], W: dk(look.hatColor ?? [200, 170, 100], 0.78), L: [255, 250, 210],
  };
  if (look.hat === 'straw') pal.W = lt(look.hatColor ?? [214, 180, 100], 10);
  const hat = look.hat ?? 'none';
  const frames: Pix[] = [];
  const make = (body: string[], legs: string[], bob: number) => {
    const sp = Pix.from([...body, ...legs], pal).outlined();
    const f = new Pix(16, 16);
    for (let y = 0; y < sp.h; y++)
      for (let x = 0; x < sp.w; x++) {
        const i = (y * sp.w + x) * 4;
        if (sp.data[i + 3]) f.set(x + 1, y + 2 - bob, [sp.data[i], sp.data[i + 1], sp.data[i + 2]]);
      }
    return f;
  };
  const views: [string[], 0 | 1 | 2][] = [[BODY_DOWN, 0], [BODY_UP, 1]];
  for (const [body, v] of views) {
    let b = look.longHair ? withLongHair(body, v) : body;
    b = withHat(b, hat, v);
    for (let k = 0; k < 3; k++) frames.push(make(b, LEGS_FRONT[k], k ? 1 : 0));
  }
  let side = look.longHair ? withLongHair(BODY_SIDE, 2) : BODY_SIDE;
  side = withHat(side, hat, 2);
  const sideFrames = [0, 1, 2].map((k) => make(side, LEGS_SIDE[k], k ? 1 : 0));
  frames.push(...sideFrames, ...sideFrames.map((s) => s.flipped()));
  const c = makeCanvas(16 * frames.length, 16);
  const ctx = c.getContext('2d')!;
  frames.forEach((f, i) => ctx.drawImage(f.toCanvas(), i * 16, 0));
  return c;
}

export const HERO_LOOK: Look = {
  skin: [244, 196, 150], hair: [124, 74, 38], top: [184, 190, 206], pants: [60, 80, 150], boots: [60, 44, 40],
  belt: [250, 210, 80], cape: [196, 46, 50],
};

export function buildHeroSheet(): HTMLCanvasElement {
  return buildCharSheet(HERO_LOOK);
}
