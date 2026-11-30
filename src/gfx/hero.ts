import { OUTLINE, Pix, RGB } from './pixel';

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
