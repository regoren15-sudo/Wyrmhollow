import { Structure } from '../world/types';
import { mulberry32 } from '../world/rng';
import { PAL } from './palette';
import { OUTLINE, Pix, RGB } from './pixel';

/** Pixel-art buildings, all drawn in code. Sprites are cached per kind + variant. */

type Rnd = () => number;
const ri = (r: Rnd, a: number, b: number) => a + Math.floor(r() * (b - a + 1));

const ROOFS: [RGB, RGB, RGB][] = [
  [[150, 36, 40], [204, 56, 52], [240, 120, 96]],
  [[40, 70, 150], [66, 112, 210], [130, 180, 250]],
  [[150, 90, 36], [204, 130, 50], [240, 180, 90]],
  [[40, 100, 60], [64, 140, 80], [120, 190, 120]],
  [[90, 60, 110], [130, 90, 160], [180, 140, 210]],
  [[96, 80, 70], [130, 112, 98], [170, 152, 136]],
];
const WALLS: [RGB, RGB][] = [
  [[232, 212, 170], [196, 172, 134]],
  [[220, 200, 180], [184, 160, 140]],
  [[200, 170, 130], [164, 132, 96]],
  [[176, 172, 180], [140, 136, 148]],
];
const TIMBER: RGB = [120, 78, 48];
const DOOR: RGB = [96, 60, 36], DOOR_L: RGB = [132, 86, 50];
const GLASS: RGB = [250, 214, 110], GLASS_L: RGB = [255, 250, 220];
const STONE = { l: [190, 190, 204] as RGB, m: [156, 154, 172] as RGB, d: [114, 112, 134] as RGB, k: [86, 84, 104] as RGB };

/** Shingled roof between rows y0..y1 shaped as a trapezoid. */
function roof(p: Pix, x0: number, x1: number, y0: number, y1: number, tone: [RGB, RGB, RGB], topInset: number): void {
  const [d, m, l] = tone;
  for (let y = y0; y <= y1; y++) {
    const t = (y - y0) / Math.max(1, y1 - y0);
    const inset = Math.round(topInset * (1 - t));
    const a = x0 + inset, b = x1 - inset;
    for (let x = a; x <= b; x++) {
      let c = x < a + 3 ? l : x > b - 4 ? d : m;
      if ((y - y0) % 3 === 2) c = d;
      else if ((y - y0) % 3 === 1 && (x + ((y - y0) / 3 | 0) * 2) % 5 === 0) c = d;
      p.set(x, y, c);
    }
  }
  for (let x = x0 + topInset; x <= x1 - topInset; x++) p.set(x, y0, l);
}

function windowAt(p: Pix, x: number, y: number, lit = true): void {
  p.rect(x, y, x + 4, y + 4, OUTLINE);
  p.rect(x + 1, y + 1, x + 3, y + 3, lit ? GLASS : [60, 80, 110]);
  p.set(x + 1, y + 1, lit ? GLASS_L : [120, 150, 190]);
}

function house(r: Rnd, wide: boolean): Pix {
  const W = wide ? 46 : 30, H = 33;
  const p = new Pix(W, H);
  const rt = ROOFS[ri(r, 0, ROOFS.length - 1)];
  const [wall, wallD] = WALLS[ri(r, 0, WALLS.length - 1)];
  const wy = 16;
  p.rect(2, wy, W - 3, H - 1, wall);
  p.rect(W - 9, wy, W - 3, H - 1, wallD);
  // timber frame
  p.rect(2, wy, 2, H - 1, TIMBER); p.rect(W - 3, wy, W - 3, H - 1, TIMBER); p.rect(2, wy + 7, W - 3, wy + 7, TIMBER);
  if (r() < 0.6) for (let x = 8; x < W - 6; x += 10) p.rect(x, wy, x, wy + 7, TIMBER);
  // door + windows
  const dx = wide ? 10 : Math.floor(W / 2) - 3;
  p.rect(dx, H - 10, dx + 5, H - 1, DOOR); p.rect(dx + 1, H - 9, dx + 4, H - 1, DOOR_L); p.rect(dx + 2, H - 8, dx + 2, H - 1, DOOR);
  p.set(dx + 4, H - 5, [250, 210, 80]);
  windowAt(p, 5, wy + 2);
  windowAt(p, W - 10, wy + 2);
  if (wide) { windowAt(p, 22, wy + 2); windowAt(p, 22, H - 8); windowAt(p, 32, H - 8); }
  // flower box
  p.rect(5, H - 2, 9, H - 1, [80, 150, 70]); p.set(6, H - 3, [240, 100, 130]); p.set(8, H - 3, [250, 220, 90]);
  // chimney + roof
  const cx = W - 12;
  p.rect(cx, 1, cx + 3, 9, STONE.m); p.rect(cx + 3, 1, cx + 3, 9, STONE.d); p.rect(cx, 1, cx + 3, 1, STONE.l);
  roof(p, 0, W - 1, 3, wy + 1, rt, 7);
  if (wide) {
    // hanging inn sign with a mug
    p.rect(W - 4, wy + 4, W - 1, wy + 4, TIMBER);
    p.rect(W - 4, wy + 5, W - 1, wy + 10, [196, 150, 90]);
    p.rect(W - 3, wy + 6, W - 2, wy + 9, [250, 210, 80]);
  }
  return p.outlined();
}

function castle(r: Rnd): Pix {
  const W = 62, H = 76;
  const p = new Pix(W, H);
  const roofTone = ROOFS[[1, 0, 4][ri(r, 0, 2)]];
  const stone = (x0: number, y0: number, x1: number, y1: number, shade: boolean) => {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const row = Math.floor((y - y0) / 5);
        let c = shade && x > x1 - 3 ? STONE.d : STONE.m;
        if ((y - y0) % 5 === 4) c = STONE.k;
        else if ((x + (row % 2 ? 5 : 0)) % 10 === 0) c = STONE.k;
        else if ((y - y0) % 5 === 0) c = shade && x > x1 - 3 ? STONE.m : STONE.l;
        p.set(x, y, c);
      }
  };
  const crenel = (x0: number, x1: number, y: number) => { for (let x = x0; x <= x1; x += 4) { p.rect(x, y, Math.min(x + 1, x1), y + 2, STONE.m); p.set(x, y, STONE.l); } };
  const cone = (cx: number, top: number, bot: number, half: number) => {
    for (let y = top; y <= bot; y++) {
      const hw = ((y - top) / (bot - top)) * half;
      for (let x = Math.floor(cx - hw); x <= Math.ceil(cx + hw); x++) {
        const dx = x - cx;
        let c = dx < -1 ? roofTone[2] : dx < 2 ? roofTone[1] : roofTone[0];
        if (y % 3 === 0) c = roofTone[0];
        p.set(x, y, c);
      }
    }
  };
  stone(6, 34, W - 7, H - 1, false); crenel(6, W - 7, 31);
  stone(20, 18, W - 21, 52, true); crenel(20, W - 21, 15);
  for (const tx of [0, W - 15]) {
    stone(tx, 26, tx + 14, H - 1, true);
    crenel(tx, tx + 14, 23);
    cone(tx + 7, 4, 24, 9);
    p.rect(tx + 6, 36, tx + 8, 42, OUTLINE); p.rect(tx + 7, 37, tx + 7, 41, GLASS);
    p.rect(tx + 7, 0, tx + 7, 4, OUTLINE);
  }
  cone(W / 2, 0, 16, 11);
  // flag on the keep
  p.rect(Math.floor(W / 2), 0, Math.floor(W / 2), 2, OUTLINE);
  p.rect(28, 26, 33, 32, OUTLINE); p.rect(29, 27, 32, 31, GLASS); p.set(29, 27, GLASS_L);
  // gate
  const gx = Math.floor(W / 2) - 7;
  p.rect(gx, H - 20, gx + 13, H - 1, OUTLINE);
  for (let y = H - 26; y < H - 19; y++) {
    const hw = Math.sqrt(Math.max(0, 49 - (y - (H - 19)) ** 2));
    for (let x = Math.round(gx + 7 - hw); x <= Math.round(gx + 6 + hw); x++) p.set(x, y, OUTLINE);
  }
  for (let x = gx + 1; x < gx + 13; x += 2) p.rect(x, H - 24, x, H - 1, [70, 64, 76]);
  for (let y = H - 22; y < H - 1; y += 3) p.rect(gx + 1, y, gx + 12, y, [70, 64, 76]);
  // banners
  for (const bx of [12, W - 17]) {
    p.rect(bx, 40, bx + 4, 52, [196, 40, 50]); p.rect(bx + 4, 40, bx + 4, 52, [140, 24, 36]);
    p.set(bx + 2, 45, [250, 210, 80]); p.set(bx + 2, 46, [250, 210, 80]);
  }
  return p.outlined();
}

function tower(dark: boolean): Pix {
  const W = 16, H = dark ? 50 : 42;
  const p = new Pix(W, H);
  const body: [RGB, RGB, RGB] = dark ? [[70, 50, 90], [96, 70, 120], [124, 96, 150]] : [STONE.d, STONE.m, STONE.l];
  const roofT: [RGB, RGB, RGB] = dark ? [[90, 20, 110], [130, 40, 150], [180, 90, 200]] : [[90, 60, 40], [130, 90, 60], [170, 130, 90]];
  const top = 14;
  for (let y = top; y < H; y++)
    for (let x = 2; x < W - 2; x++) {
      let c = x < 5 ? body[2] : x > W - 6 ? body[0] : body[1];
      if ((y - top) % 6 === 5) c = body[0];
      else if ((x + (Math.floor((y - top) / 6) % 2) * 3) % 6 === 0) c = body[0];
      p.set(x, y, c);
    }
  for (let x = 1; x < W - 1; x += 3) p.rect(x, top - 3, x + 1, top - 1, body[1]);
  for (let y = 0; y < top - 2; y++) {
    const hw = (y / (top - 3)) * 7.5;
    for (let x = Math.floor(8 - hw); x < Math.ceil(8 + hw); x++) p.set(x, y, x < 6 ? roofT[2] : x < 10 ? roofT[1] : roofT[0]);
  }
  p.rect(6, top + 6, 9, top + 11, OUTLINE); p.rect(7, top + 7, 8, top + 10, dark ? [200, 120, 255] : GLASS);
  if (dark) { p.rect(6, top + 20, 9, top + 24, OUTLINE); p.rect(7, top + 21, 8, top + 23, [200, 120, 255]); }
  p.rect(6, H - 7, 9, H - 1, OUTLINE); p.rect(7, H - 6, 8, H - 1, DOOR);
  return p.outlined();
}

function ruins(r: Rnd): Pix {
  const W = 46, H = 32;
  const p = new Pix(W, H);
  const moss: RGB = [96, 140, 70];
  const wall = (x0: number, x1: number, h: number) => {
    for (let x = x0; x <= x1; x++) {
      const hh = h - ((x * 7 + h) % 5 === 0 ? ri(r, 2, 6) : 0);
      for (let y = H - hh; y < H; y++) {
        let c = (y + (x % 4 < 2 ? 0 : 2)) % 4 === 0 ? STONE.k : x === x0 ? STONE.l : STONE.m;
        if (y === H - hh && r() < 0.5) c = moss;
        p.set(x, y, c);
      }
    }
  };
  wall(0, 13, ri(r, 16, 22));
  wall(30, 45, ri(r, 12, 18));
  // a broken arch in the middle
  for (let x = 15; x <= 28; x++) {
    const archTop = H - 26 + Math.round(Math.abs(x - 21.5) * 0.6);
    for (let y = archTop; y < archTop + 4; y++) p.set(x, y, (x + y) % 4 ? STONE.m : STONE.k);
  }
  for (const cx of [15, 27]) for (let y = H - 24; y < H; y++) { p.set(cx, y, STONE.l); p.set(cx + 1, y, STONE.m); p.set(cx + 2, y, STONE.d); }
  p.rect(20, H - 26, 23, H - 23, [0, 0, 0]); p.rect(20, H - 26, 23, H - 23, STONE.m); // keystone
  // rubble
  for (let i = 0; i < 7; i++) { const x = ri(r, 2, W - 4), y = H - ri(r, 1, 3); p.rect(x, y, x + 2, y + 1, STONE.d); p.set(x, y, STONE.l); }
  for (let i = 0; i < 6; i++) { const x = ri(r, 1, W - 2), y = ri(r, H - 18, H - 2); if (p.alpha(x, y)) p.set(x, y, moss); }
  return p.outlined();
}

function cave(): Pix {
  const p = new Pix(30, 24);
  p.ball(15, 18, 15, 15, PAL.r0, PAL.r1, PAL.r2);
  for (let x = 0; x < 30; x++) p.clear(x, 23);
  const mouth = (cx: number, cy: number, rx: number, ry: number, c: RGB) => {
    for (let y = 0; y < 24; y++) for (let x = 0; x < 30; x++) {
      const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - cy) / ry;
      if (y >= cy || nx * nx + ny * ny <= 1) if (Math.abs(nx) <= 1 && y < 23 && y >= cy - ry) p.set(x, y, c);
    }
  };
  mouth(15, 15, 8, 9, OUTLINE);
  mouth(15, 16, 6, 8, [10, 6, 14]);
  p.set(12, 16, [255, 70, 40]); p.set(18, 16, [255, 70, 40]);
  for (const [a, b] of [[4, 12], [24, 9], [26, 15], [7, 7]]) p.set(a, b, PAL.r3);
  return p.outlined();
}

function well(): Pix {
  const p = new Pix(16, 18);
  p.rect(2, 4, 3, 12, [120, 78, 48]); p.rect(12, 4, 13, 12, [120, 78, 48]);
  for (let y = 0; y < 6; y++) { const hw = 1 + y * 1.5; for (let x = Math.floor(7.5 - hw); x <= Math.ceil(7.5 + hw); x++) p.set(x, y, x < 8 ? [204, 56, 52] : [150, 36, 40]); }
  p.rect(1, 11, 14, 17, PAL.r2);
  for (let x = 1; x < 15; x += 3) p.rect(x, 11, x, 17, PAL.r1);
  p.rect(1, 14, 14, 14, PAL.r1); p.rect(1, 11, 14, 11, PAL.r3);
  p.rect(4, 9, 11, 11, PAL.w0); p.rect(7, 5, 7, 9, [90, 70, 50]);
  return p.outlined();
}

function windmill(): Pix {
  const W = 34, H = 50;
  const p = new Pix(W, H);
  for (let y = 18; y < H; y++) {
    const hw = 7 + (y - 18) * 0.12;
    for (let x = Math.floor(17 - hw); x <= Math.ceil(16 + hw); x++) {
      let c: RGB = x < 14 ? [236, 226, 206] : x > 20 ? [190, 176, 156] : [220, 208, 186];
      if ((y - 18) % 6 === 5) c = [170, 156, 136];
      p.set(x, y, c);
    }
  }
  for (let y = 12; y < 20; y++) { const hw = (y - 12) * 1.1 + 1; for (let x = Math.floor(17 - hw); x <= Math.ceil(16 + hw); x++) p.set(x, y, x < 16 ? [204, 130, 50] : [150, 90, 36]); }
  p.rect(14, H - 8, 19, H - 1, DOOR); p.rect(15, 28, 18, 32, OUTLINE); p.rect(16, 29, 17, 31, GLASS);
  // sails (an X)
  const hub = { x: 16.5, y: 16 };
  for (const [ax, ay] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    for (let k = 2; k < 16; k++) {
      const x = Math.round(hub.x + ax * k), y = Math.round(hub.y + ay * k);
      p.set(x, y, [110, 72, 44]);
      if (k > 4) { p.set(x + (ax > 0 ? 1 : -1) * (ay > 0 ? -1 : 1) * 0, y + (ay > 0 ? -1 : 1), [240, 236, 226]); p.set(x - ax, y, [240, 236, 226]); }
    }
  }
  p.rect(15, 15, 18, 17, [80, 52, 32]);
  return p.outlined();
}

function lighthouse(): Pix {
  const W = 16, H = 48;
  const p = new Pix(W, H);
  for (let y = 14; y < H; y++) {
    const hw = 4 + (y - 14) * 0.08;
    const red = Math.floor((y - 14) / 7) % 2 === 0;
    for (let x = Math.floor(8 - hw); x <= Math.ceil(7 + hw); x++) {
      const base: RGB = red ? [204, 56, 52] : [240, 240, 236];
      const shade: RGB = red ? [150, 36, 40] : [196, 196, 200];
      p.set(x, y, x > 9 ? shade : base);
    }
  }
  p.rect(3, 12, 12, 13, [60, 60, 70]);
  p.rect(5, 6, 10, 11, OUTLINE); p.rect(6, 7, 9, 10, [255, 236, 120]); p.set(6, 7, [255, 255, 230]);
  for (let y = 0; y < 6; y++) { const hw = y * 1.1; for (let x = Math.floor(7.5 - hw); x <= Math.ceil(7.5 + hw); x++) p.set(x, y, x < 8 ? [204, 56, 52] : [150, 36, 40]); }
  p.rect(6, H - 6, 9, H - 1, DOOR);
  return p.outlined();
}

function tent(r: Rnd): Pix {
  const tones: [RGB, RGB][] = [[[196, 170, 120], [150, 124, 84]], [[120, 140, 90], [84, 104, 64]], [[170, 90, 70], [120, 60, 50]]];
  const [l, d] = tones[ri(r, 0, 2)];
  const p = new Pix(18, 14);
  for (let y = 0; y < 14; y++) { const hw = 1 + y * 0.65; for (let x = Math.floor(9 - hw); x <= Math.ceil(8 + hw); x++) p.set(x, y, x < 9 ? l : d); }
  for (let y = 6; y < 14; y++) { const hw = (y - 6) * 0.35; for (let x = Math.floor(9 - hw); x <= Math.ceil(8 + hw); x++) p.set(x, y, OUTLINE); }
  return p.outlined();
}

function campfire(): Pix {
  return Pix.from([
    ".....Y......",
    "....YOY.....",
    "...YORrY....",
    "...ORRrO....",
    "..LOrRROL...",
    ".LLlLLlLLL..",
    "..LLlLLlL...",
  ], { Y: [255, 230, 120], O: [250, 150, 50], R: [230, 70, 40], r: [255, 200, 90], L: [120, 80, 50], l: [80, 50, 32] }).outlined();
}

function stall(r: Rnd): Pix {
  const p = new Pix(16, 18);
  const stripes: RGB[] = [[204, 56, 52], [66, 112, 210], [64, 140, 80]];
  const stripe = stripes[ri(r, 0, 2)];
  for (let x = 0; x < 16; x++) for (let y = 0; y < 5; y++) p.set(x, y, Math.floor(x / 3) % 2 ? stripe : [240, 236, 226]);
  for (let x = 0; x < 16; x += 3) p.set(x, 5, Math.floor(x / 3) % 2 ? stripe : [240, 236, 226]);
  p.rect(1, 5, 1, 17, TIMBER); p.rect(14, 5, 14, 17, TIMBER);
  p.rect(0, 11, 15, 13, [160, 110, 66]); p.rect(0, 13, 15, 13, TIMBER);
  const goods: RGB[] = [[230, 60, 60], [250, 200, 60], [120, 190, 80], [240, 140, 60]];
  for (let x = 2; x < 14; x += 2) p.set(x, 10, goods[(x / 2) % goods.length]);
  return p.outlined();
}

function sign(): Pix {
  return Pix.from([
    "WWWWWWWWWWW.",
    "WwwwwwwwwwWW",
    "WwkwkkwkwwWW",
    "WWWWWWWWWWW.",
    ".....PP.....",
    ".....PP.....",
    ".....PP.....",
    ".....PP.....",
  ], { W: [196, 140, 80], w: [226, 180, 116], k: [90, 56, 36], P: [120, 78, 48] }).outlined();
}

function fence(tiles: number): Pix {
  const W = tiles * 16;
  const p = new Pix(W, 9);
  for (let x = 0; x < W; x++) { p.set(x, 3, [176, 128, 78]); p.set(x, 6, [176, 128, 78]); }
  for (let x = 1; x < W; x += 7) { p.rect(x, 0, x + 1, 8, [196, 150, 96]); p.rect(x + 1, 1, x + 1, 8, [150, 104, 62]); }
  return p.outlined();
}

function boat(r: Rnd): Pix {
  const p = new Pix(26, 10);
  const woods: RGB[] = [[150, 100, 56], [120, 80, 46], [170, 120, 70]];
  const wood = woods[ri(r, 0, 2)];
  for (let y = 3; y < 10; y++) {
    const inset = Math.max(0, y - 6) * 2 + (y === 3 ? 0 : 0);
    for (let x = inset; x < 26 - inset; x++) p.set(x, y, y === 3 ? [200, 150, 90] : y < 6 ? wood : [96, 62, 36]);
  }
  p.rect(3, 4, 22, 5, [80, 52, 32]);
  p.rect(12, 0, 13, 3, [110, 72, 44]);
  return p.outlined();
}

// ------------------------------------------------------------------ registry
export class BuildingSprites {
  private cache = new Map<string, HTMLCanvasElement>();

  get(s: Structure): HTMLCanvasElement {
    const key = `${s.kind}:${s.kind === 'fence' ? s.w : s.variant}`;
    let c = this.cache.get(key);
    if (c) return c;
    const r = mulberry32(s.variant * 7919 + s.kind.length * 131);
    let p: Pix;
    switch (s.kind) {
      case 'house': p = house(r, false); break;
      case 'inn': p = house(r, true); break;
      case 'castle': p = castle(r); break;
      case 'tower': p = tower(false); break;
      case 'darktower': p = tower(true); break;
      case 'ruins': p = ruins(r); break;
      case 'cave': p = cave(); break;
      case 'well': p = well(); break;
      case 'windmill': p = windmill(); break;
      case 'lighthouse': p = lighthouse(); break;
      case 'tent': p = tent(r); break;
      case 'campfire': p = campfire(); break;
      case 'stall': p = stall(r); break;
      case 'sign': p = sign(); break;
      case 'fence': p = fence(s.w); break;
      case 'boat': p = boat(r); break;
    }
    c = p.toCanvas();
    this.cache.set(key, c);
    return c;
  }
}
