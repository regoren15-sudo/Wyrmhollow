import { OUTLINE, Pix, RGB } from './pixel';

/** Small animated ambient sprites. Each entry is a list of frames (same size). */
export interface FrameSet { key: string; frames: Pix[] }

const W: RGB = [255, 255, 255];
const FOAM: RGB = [210, 240, 255];

function frames(key: string, list: string[][], pal: Record<string, RGB>, outline = false): FrameSet {
  return { key, frames: list.map((rows) => { const p = Pix.from(rows, pal); return outline ? p.outlined() : p; }) };
}

export function buildCritters(): FrameSet[] {
  const sets: FrameSet[] = [];

  sets.push(frames('sparkle', [
    [".....", "..w..", "....."],
    [".....", ".wWw.", "....."],
    ["..w..", "wWWWw", "..w.."],
    [".....", "w.W.w", "....."],
    [".....", "w...w", "....."],
  ], { w: [170, 214, 250], W }));

  sets.push(frames('foam', [
    ["..........", "...ff.....", ".........."],
    ["..........", "..ffff.f..", "...f......"],
    [".f........", ".ffffffff.", "..f..f.f.."],
    ["f..f..f..f", ".f.f..f.f.", ".........."],
  ], { f: FOAM }));

  // butterflies: wings open / closed, several colours
  const fly = (c: RGB, d: RGB) => frames(`fly-${c.join('-')}`, [
    ["cc.cc", "ccbcc", ".d.d."],
    ["..c..", ".cbc.", "..d.."],
  ], { c, d, b: OUTLINE });
  sets.push(fly([250, 250, 250], [200, 200, 220]), fly([250, 220, 70], [220, 160, 40]), fly([240, 140, 60], [200, 90, 40]), fly([120, 170, 250], [70, 110, 210]));

  sets.push(frames('dragonfly', [
    ["ww.ww", ".bBB.", "ww.ww"],
    [".w.w.", "wbBBw", ".w.w."],
  ], { w: [200, 240, 255], b: [40, 90, 200], B: [60, 160, 220] }));

  sets.push(frames('bird', [
    ["k.....k", ".k...k.", "..kbk..", "...k..."],
    ["...k...", "..kbk..", ".k...k.", "k.....k"],
    [".......", "kkkbkkk", "...k...", "......."],
  ], { k: [40, 34, 48], b: [70, 60, 80] }));
  sets.push(frames('birdshadow', [["sssssss", ".sssss."]], { s: [0, 0, 0] }));

  // rabbit (facing right): sit, ear twitch, hop up, land
  const rabbit = (key: string, F: RGB, f: RGB) => frames(key, [
    ["....ee..", "....ee..", "...FFFF.", "..FFFeF.", ".FFFFFF.", "tFFFfFF.", ".FF.FF.."],
    ["....e.e.", "....e.e.", "...FFFF.", "..FFFeF.", ".FFFFFF.", "tFFFfFF.", ".FF.FF.."],
    ["...ee...", "...ee...", "..FFFFe.", ".FFFFFF.", "tFFFFF..", ".FfFF...", "F....F.."],
    ["........", "....ee..", "...FFFFe", "..FFFFF.", ".FFFFFF.", "tFFfFFF.", "FF...FF."],
  ], { F, f, e: F, t: [250, 250, 250] }, true);
  sets.push(rabbit('rabbit-brown', [176, 132, 92], [140, 100, 70]), rabbit('rabbit-grey', [160, 156, 164], [120, 116, 128]), rabbit('rabbit-white', [244, 244, 250], [200, 204, 220]));

  // deer (facing right): standing, grazing, two walking steps. Stags carry antlers.
  const deer = (key: string, antlers: boolean, B: RGB, b: RGB, L: RGB) => {
    const A = (row: string) => (antlers ? row : row.replace(/a/g, '.'));
    const head = [
      A(".................a.a.."),
      A("................aa.aa."),
      A(".................aaa.."),
      "...............eHHe...",
      "................HHHH..",
      "................HoHHH.",
      "................HHHHHn",
      "...............BBH....",
      "..............BBB.....",
    ];
    const body = [
      ".wLLLLLLLLLLLBBB......",
      "wwBBBBBBBBBBBBBB......",
      "wwBBBBBBBBBBBBBB......",
      ".BBBBBBBBBBBBBBb......",
      "..bbbbbBBBBbbbbb......",
    ];
    const blank = "......................";
    const grazeBody = [
      ".wLLLLLLLLLLLLL.......",
      "wwBBBBBBBBBBBBBBB.....",
      "wwBBBBBBBBBBBBBBBB....",
      ".BBBBBBBBBBBBBbbBB....",
      A("..bbbbbBBBBbbbbb.BHa.."),
    ];
    const grazeLegs = [
      "..gg.g.......gg.gHHe..",
      "..g..g.......g..gHoHH.",
      "..g..g.......g..g.HHHn",
      "..g..g.......g..g.....",
      "..k..k.......k..k.....",
    ];
    const legs = {
      stand: ["..gg.g.......gg.g.....", "..g..g.......g..g.....", "..g..g.......g..g.....", "..g..g.......g..g.....", "..k..k.......k..k....."],
      a: ["..g.g........g.g......", "..g..g......g...g.....", "..g...g.....g....g....", "..g...g....g.....g....", "..k...k....k.....k...."],
      b: ["...gg.........gg......", "...gg.........gg......", "..g..g.......g..g.....", ".g....g.....g....g....", ".k....k.....k....k...."],
    };
    return frames(key, [
      [...head, ...body, ...legs.stand],
      [...Array(9).fill(blank), ...grazeBody, ...grazeLegs],
      [...head, ...body, ...legs.a],
      [...head, ...body, ...legs.b],
    ], { a: [226, 210, 176], H: B, B, b, L, w: [246, 242, 232], e: b, o: [20, 16, 20], n: [40, 30, 28], g: b, k: [34, 26, 24] }, true);
  };
  sets.push(deer('deer-stag', true, [150, 96, 56], [104, 66, 40], [182, 126, 78]), deer('deer-doe', false, [178, 124, 76], [128, 86, 54], [206, 156, 104]));

  sets.push(frames('leaf-green', [["gG", "G."], [".G", "gG"]], { g: [77, 122, 69], G: [126, 171, 96] }));
  sets.push(frames('leaf-autumn', [["oO", "O."], [".O", "oO"]], { o: [200, 90, 40], O: [246, 170, 70] }));
  sets.push(frames('leaf-birch', [["yY", "Y."], [".Y", "yY"]], { y: [157, 174, 84], Y: [220, 220, 110] }));
  // flakes get a soft blue rim so they still read on white snow
  sets.push(frames('snow', [["W", "b"]], { W, b: [150, 170, 210] }));
  sets.push(frames('snowbig', [[".W.", "WWW", "bWb", ".b."]], { W, b: [150, 170, 210] }));

  sets.push(frames('dust', [
    ["....", ".dd.", "...."],
    [".d..", "dDDd", "..d."],
    ["d..d", ".dd.", "d..d"],
    ["d...", "....", "...d"],
  ], { d: [214, 196, 160], D: [236, 222, 190] }));

  sets.push(frames('fish', [
    [".......", ".......", "...ff..", "..ffff."],
    [".......", "..ff...", ".ffffF.", "......."],
    ["...ff..", "..ffffF", ".......", "......."],
    [".......", "....ff.", ".Fffff.", "......."],
    [".......", ".......", "....ff.", "...ffff"],
  ], { f: [170, 190, 210], F: [230, 240, 250] }, true));
  sets.push(frames('splash', [
    [".......", "...w...", "..w.w.."],
    ["..w.w..", ".w...w.", "w.....w"],
    [".......", "w.....w", ".w...w."],
  ], { w: FOAM }));

  return sets;
}

/** Soft pixel cloud shadow: dithered blob so it stays crisp when zoomed. */
export function cloudShadow(seed: number): Pix {
  const w = 120, h = 64;
  const p = new Pix(w, h);
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const blobs = Array.from({ length: 6 }, () => [20 + rnd() * 80, 18 + rnd() * 28, 14 + rnd() * 18, 10 + rnd() * 10]);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (const [cx, cy, rx, ry] of blobs) {
        const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
        if (d < 1) v = Math.max(v, 1 - d);
      }
      // ordered dither: denser in the middle, sparse at the rim
      const bayer = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]][y & 3][x & 3] / 16;
      if (v > 0.05 && v * 1.6 > bayer) p.set(x, y, [10, 14, 30]);
    }
  return p;
}
