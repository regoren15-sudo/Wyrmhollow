import { Biome, Deco } from '../world/types';
import { hash2, mulberry32 } from '../world/rng';
import { PAL } from './palette';
import { OUTLINE, Pix, RGB } from './pixel';

/**
 * All nature sprites (trees, rocks, mountains, small ground details).
 * Each kind is generated in several procedural variants so the world does not repeat itself.
 */

export type Tone = [RGB, RGB, RGB]; // dark, mid, light
type Rnd = () => number;

const lighten = (c: RGB, d = 40): RGB => [Math.min(255, c[0] + d), Math.min(255, c[1] + d * 0.85), Math.min(255, c[2] + d * 0.6)];
const ri = (r: Rnd, a: number, b: number) => a + Math.floor(r() * (b - a + 1));

// ------------------------------------------------------------------ palettes
export const LEAVES: Tone[] = [
  [[58, 96, 40], [102, 148, 52], [162, 198, 80]],   // sunny yellow-green
  [[41, 78, 49], [63, 115, 66], [97, 152, 86]],
  [[34, 65, 45], [52, 98, 61], [80, 131, 78]],
  [[56, 97, 55], [88, 141, 76], [136, 181, 103]],
  [[46, 84, 59], [68, 123, 86], [111, 167, 112]],
  [[66, 104, 44], [116, 162, 58], [184, 212, 94]],  // fresh spring green
];
const AUTUMN: Tone[] = [
  [[150, 60, 30], [212, 104, 40], [246, 164, 70]],
  [[140, 40, 40], [196, 66, 50], [236, 120, 80]],
  [[150, 110, 30], [214, 166, 50], [246, 214, 100]],
];
const BIRCH_LEAF: Tone[] = [
  [[75, 113, 59], [122, 162, 87], [180, 207, 129]],
  [[84, 122, 54], [142, 176, 86], [204, 220, 141]],
];
const PINES: Tone[] = [
  [[30, 54, 41], [41, 75, 54], [57, 103, 71]],
  [[16, 52, 52], [24, 76, 70], [57, 98, 84]],
  [[36, 62, 40], [51, 86, 54], [76, 120, 73]],
];
const ROCKS: Record<string, Tone> = {
  grey: [PAL.r0, PAL.r2, PAL.r3],
  moss: [[60, 66, 62], [110, 116, 104], [150, 160, 132]],
  sand: [[120, 90, 62], [184, 148, 104], [222, 196, 148]],
  snow: [[96, 104, 128], [160, 170, 190], [236, 242, 250]],
  dark: [[66, 62, 76], [108, 102, 114], [152, 146, 152]],
};
/** What grows or lies against the foot of a half-buried stone, per rock tone. */
const GROUND: Record<string, RGB[]> = {
  grey: [[72, 112, 52], [98, 140, 62], [84, 126, 58]],
  moss: [[60, 98, 50], [84, 124, 58], [70, 110, 54]],
  sand: [[212, 180, 118], [196, 162, 104], [226, 196, 134]],
  snow: [[236, 242, 250], [200, 212, 232], [246, 250, 255]],
  dark: [[96, 92, 100], [118, 112, 118], [82, 78, 88]],
};
export interface MountainPal { light: RGB; mid: RGB; dark: RGB; hi: RGB; crack: RGB; snowL: RGB; snowD: RGB }
export const MOUNTAIN_PALS: MountainPal[] = [
  { light: [150, 140, 146], mid: [112, 102, 112], dark: [70, 62, 78], hi: [186, 176, 172], crack: [46, 40, 54], snowL: [240, 246, 252], snowD: [182, 198, 226] },
  { light: [164, 136, 108], mid: [126, 100, 82], dark: [82, 64, 58], hi: [200, 174, 140], crack: [54, 40, 40], snowL: [246, 244, 240], snowD: [198, 196, 206] },
  { light: [140, 150, 170], mid: [100, 110, 134], dark: [60, 66, 92], hi: [184, 192, 210], crack: [38, 42, 62], snowL: [236, 244, 255], snowD: [170, 190, 226] },
  { light: [118, 112, 116], mid: [84, 80, 88], dark: [52, 48, 58], hi: [150, 144, 146], crack: [32, 28, 38], snowL: [240, 246, 252], snowD: [182, 198, 226] },
];

// ------------------------------------------------------------------ trees
/**
 * A leafy crown built from many round clumps, each lit from the top-left with a dark rim on its
 * lower-right side, so the crown reads as a mass of separate leaf bunches. Lower clumps are darker.
 */
function clumpCrown(p: Pix, cx: number, cy: number, rx: number, ry: number, leaf: Tone, r: Rnd, rMin: number, rMax: number): void {
  const hi: RGB = [Math.min(255, leaf[2][0] + 46), Math.min(255, leaf[2][1] + 38), Math.min(255, leaf[2][2] + 6)];
  const deep: RGB = [leaf[0][0] * 0.62, leaf[0][1] * 0.64, leaf[0][2] * 0.72];
  const pts: [number, number, number][] = [];
  const n = Math.max(5, Math.round((rx * ry * 3.2) / (rMin * rMax * 1.25)));
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 0.8;
    pts.push([cx + Math.cos(a) * rx * d, cy + Math.sin(a) * ry * d, rMin + r() * (rMax - rMin)]);
  }
  // a ring of clumps keeps the outline full and bumpy
  const ring = Math.max(6, Math.round((rx + ry) / (rMin * 0.9)));
  for (let k = 0; k < ring; k++) {
    const a = (k / ring) * Math.PI * 2 + r() * 0.3;
    const rr = rMin + r() * (rMax - rMin) * 0.7;
    pts.push([cx + Math.cos(a) * (rx - rr * 0.8), cy + Math.sin(a) * (ry - rr * 0.8), rr]);
  }
  pts.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const tint = (c: RGB, t: number): RGB => [Math.max(0, Math.min(255, c[0] + t * 1.2)), Math.max(0, Math.min(255, c[1] + t * 0.6)), Math.max(0, Math.min(255, c[2] - t * 0.4))];
  for (const [x0, y0, rr] of pts) {
    const depth = Math.max(0, Math.min(1, (y0 - (cy - ry)) / (2 * ry)));
    // each bunch of leaves is a slightly different green: some sunnier, some bluer
    const shift = (r() - 0.5) * 14;
    const tone: RGB[] = [tint(leaf[0], shift), tint(leaf[1], shift), tint(leaf[2], shift)];
    // leafy, scalloped edge instead of a perfect circle
    const lobes = 4 + Math.floor(r() * 3), ph = r() * 6.3;
    for (let y = Math.floor(y0 - rr * 1.2); y <= Math.ceil(y0 + rr * 1.2); y++)
      for (let x = Math.floor(x0 - rr * 1.2); x <= Math.ceil(x0 + rr * 1.2); x++) {
        const dx = (x + 0.5 - x0) / rr, dy = (y + 0.5 - y0) / rr;
        const bump = 1 + 0.13 * Math.sin(Math.atan2(dy, dx) * lobes + ph);
        const d2 = (dx * dx + dy * dy) / (bump * bump);
        if (d2 > 1) continue;
        const s = dx * 0.6 + dy * 0.8 + d2 * 0.25 + depth * 0.7 - 0.35 + ((x + y) & 1 ? 0.07 : 0);
        let c: RGB = s < -0.25 ? tone[2] : s < 0.4 ? tone[1] : tone[0];
        // sparkle of sunlit leaves only on the upper, light-facing bunches
        if (s < -0.72 && depth < 0.55 && ((x * 5 + y * 3) % 4 !== 0)) c = hi;
        // little leaf shapes: darker notches scattered through the lit half
        else if (s < 0.1 && s > -0.6 && ((x * 7 + y * 13 + Math.floor(ph * 10)) % 11 === 0)) c = tone[0];
        if (d2 > 0.62 && dx + dy > 0.2) c = deep; // shadowed rim separates the bunches
        else if (d2 > 0.8 && depth > 0.65) c = tone[0];
        p.set(x, y, c);
      }
  }
}

export function broadleaf(r: Rnd, leaf: Tone, opts: { w?: number; h?: number; fruit?: RGB; trunk?: RGB; /** finer art: leaf clumps keep their pixel size, so a bigger tree gains detail */ fine?: boolean } = {}): Pix {
  const w = opts.w ?? ri(r, 14, 18), h = opts.h ?? ri(r, 18, 22);
  const p = new Pix(w, h);
  const trunkH = Math.max(4, Math.round(h * 0.28));
  const canopyH = h - trunkH + 2;
  const cx = w / 2;
  // trunk with bark streaks, two limbs reaching into the crown, roots flaring at the foot
  const tw = opts.fine ? Math.max(4, Math.round(w * 0.1)) : w > 20 ? 3 : 2;
  const tx = Math.round(cx - tw / 2);
  const trunk = opts.trunk ?? PAL.trunk;
  for (let y = canopyH - 6; y < h; y++)
    for (let k = 0; k <= tw; k++) {
      let c: RGB = k === 0 ? lighten(trunk, 22) : k === tw ? PAL.trunkD : trunk;
      if (k > 0 && k < tw && r() < 0.18) c = PAL.trunkD;   // bark furrows
      if (y < canopyH - 2) c = [c[0] * 0.7, c[1] * 0.7, c[2] * 0.74]; // in the crown's shade
      p.set(tx + k, y, c);
    }
  for (const sgn of opts.fine ? [-1, 1, -1, 1] : [-1, 1]) {
    const len = Math.round(w * 0.22);
    for (let k = 1; k <= len; k++) p.set(tx + (sgn > 0 ? tw : 0) + sgn * k, canopyH - 4 - Math.round(k * 0.8), sgn < 0 ? trunk : PAL.trunkD);
  }
  p.set(tx - 1, h - 1, trunk); p.set(tx + tw + 1, h - 1, PAL.trunkD);
  if (w > 20) { p.set(tx - 2, h - 1, PAL.trunkD); p.set(tx - 1, h - 2, trunk); p.set(tx + tw + 2, h - 1, PAL.trunkD); }
  const rc = opts.fine ? 4 : Math.max(3, w * 0.15);
  clumpCrown(p, cx, canopyH * 0.5 + 0.5, w * 0.48, canopyH * 0.5, leaf, r, rc, opts.fine ? 7.5 : Math.max(rc + 1, w * 0.25));
  if (opts.fruit)
    for (let i = 0; i < (opts.fine ? 18 : 6); i++) {
      const x = ri(r, 2, w - 3), y = ri(r, 3, canopyH - 3);
      if (p.alpha(x, y)) p.set(x, y, opts.fruit);
    }
  return p.outlined();
}

/** A huge, gnarled old oak: a landmark several times the size of an ordinary tree. */
export function ancientOak(r: Rnd): Pix {
  const W = 66, H = 72;
  const p = new Pix(W, H);
  const leaf = LEAVES[0];
  const cx = W / 2;
  // thick trunk with spreading roots and two big limbs
  const bark: RGB = [96, 64, 42], barkL: RGB = [128, 90, 58], barkD: RGB = [64, 42, 30];
  for (let y = 30; y < H; y++) {
    const t = (y - 30) / (H - 30), hw = 5 + Math.pow(t, 3) * 9;
    for (let x = Math.floor(cx - hw); x <= Math.ceil(cx + hw); x++) {
      const f = (x - (cx - hw)) / (hw * 2);
      let c = f < 0.3 ? barkL : f > 0.7 ? barkD : bark;
      if ((x * 3 + y) % 7 === 0) c = barkD;
      p.set(x, y, c);
    }
  }
  for (const s of [-1, 1]) for (let k = 0; k < 16; k++) p.rect(Math.round(cx + s * (3 + k)), 40 - k, Math.round(cx + s * (3 + k)) + 2, 42 - k, s < 0 ? barkL : bark);
  clumpCrown(p, cx, 25, 32, 23, leaf, r, 6, 10);
  // dark hollow in the trunk
  p.rect(Math.round(cx) - 2, 56, Math.round(cx) + 1, 62, [40, 26, 20]);
  return p.outlined();
}

/** Low clump of flowering heather: short wiry stems with purple tips. */
function heather(r: Rnd): Pix {
  const W = ri(r, 11, 15), H = ri(r, 6, 8);
  const p = new Pix(W, H);
  const stem: RGB[] = [[58, 74, 50], [76, 92, 60]];
  const bloom: RGB[] = r() < 0.7 ? [[140, 84, 140], [176, 112, 168], [208, 150, 196]] : [[168, 100, 130], [200, 132, 160], [230, 174, 196]];
  const n = Math.round(W * 1.3);
  for (let i = 0; i < n; i++) {
    const x0 = ri(r, 1, W - 2), mid = Math.abs(x0 - W / 2) / (W / 2);
    const hh = Math.max(2, Math.round((H - 1) * (1 - mid * 0.6) - r() * 2));
    const lean = r() < 0.3 ? (x0 < W / 2 ? -1 : 1) : 0;
    for (let k = 0; k < hh; k++) {
      const x = x0 + (k > hh - 2 ? lean : 0), y = H - 1 - k;
      p.set(x, y, k >= hh - 2 ? bloom[Math.min(2, (k === hh - 1 ? 1 : 0) + (x < W / 2 ? 1 : 0))] : stem[(x + k) % 2]);
    }
  }
  return p.outlined();
}

function birch(r: Rnd): Pix {
  const w = ri(r, 15, 19), h = ri(r, 30, 38);
  const p = new Pix(w, h);
  const leaf = BIRCH_LEAF[ri(r, 0, BIRCH_LEAF.length - 1)];
  const tx = Math.floor(w / 2) - 1;
  for (let y = 6; y < h; y++) {
    p.set(tx, y, [236, 232, 220]); p.set(tx + 1, y, [196, 190, 180]);
    if ((y * 7 + tx) % 5 === 0) p.set(tx + (y % 2), y, [40, 34, 40]);
  }
  const top = h - 9;
  clumpCrown(p, w / 2, top / 2 + 1, w * 0.46, top / 2 + 1, leaf, r, 3, 4.5);
  // a glimpse of the white trunk between the leaves
  for (let y = Math.round(top * 0.55); y < top; y += 3) if (r() < 0.6) p.set(tx, y, [236, 232, 220]);
  return p.outlined();
}

function willow(r: Rnd): Pix {
  const w = ri(r, 24, 30), h = ri(r, 28, 32);
  const p = new Pix(w, h);
  const leaf: Tone = [[63, 91, 59], [98, 133, 83], [151, 180, 118]];
  const cx = w / 2;
  p.rect(Math.floor(cx) - 1, 8, Math.floor(cx), h - 1, [92, 72, 56]);
  p.ball(cx, 7, w * 0.46, 6.5, ...leaf);
  // drooping strands
  for (let x = 1; x < w - 1; x += 2) {
    const len = ri(r, 4, 10);
    for (let y = 9; y < Math.min(h - 2, 9 + len); y++) p.set(x, y, (x + y) % 3 ? leaf[1] : leaf[0]);
  }
  return p.outlined();
}

function palm(r: Rnd): Pix {
  const w = 26, h = ri(r, 32, 38);
  const p = new Pix(w, h);
  const lean = r() < 0.5 ? -1 : 1;
  let x = 11;
  for (let y = h - 1; y > 6; y--) {
    const k = h - 1 - y;
    if (k % 6 === 5) x += lean;
    p.set(x, y, (y % 3) ? [168, 124, 76] : [120, 86, 52]);
    p.set(x + 1, y, (y % 3) ? [132, 94, 58] : [100, 70, 44]);
  }
  const fx = x, fy = 6;
  const frond = (dx: number, dy: number) => {
    for (let i = 0; i < 9; i++) {
      const px = Math.round(fx + dx * i), py = Math.round(fy + dy * i + (i * i) / 14);
      p.set(px, py, [59, 111, 62]); p.set(px, py - 1, [106, 160, 85]);
      if (i % 2) p.set(px, py + 1, [46, 84, 52]);
    }
  };
  frond(-1, -0.4); frond(1, -0.4); frond(-1, 0.25); frond(1, 0.25); frond(-0.3, -0.7); frond(0.4, -0.65);
  p.set(fx, fy + 1, [110, 70, 40]); p.set(fx + 1, fy + 1, [90, 56, 34]); // coconuts
  return p.outlined();
}

function pine(r: Rnd, snow: boolean): Pix {
  const tone = PINES[ri(r, 0, PINES.length - 1)];
  const layers = ri(r, 4, 8);
  const w = Math.min(30, ri(r, 14, 18) + layers * 1.6) | 0;
  const h = 5 + layers * 6 + ri(r, 0, 3);
  const p = new Pix(w, h);
  const hw = w / 2;
  const hi = lighten(tone[2], 22), deep: RGB = [tone[0][0] * 0.7, tone[0][1] * 0.72, tone[0][2] * 0.8];
  const tx = Math.floor(hw) - 1;
  for (let y = h - 5; y < h; y++) { p.set(tx, y, PAL.trunk); p.set(tx + 1, y, PAL.trunkD); }
  for (let l = 0; l < layers; l++) {
    const top = l * 6, bot = top + 9;
    const lean = (r() - 0.5) * 1.2; // tiers are never perfectly centred
    const maxW = (hw - 1) * ((l + 1.6) / (layers + 0.6)) * (0.9 + r() * 0.15);
    for (let y = top; y < bot && y < h - 3; y++) {
      const t = (y - top + 1) / (bot - top);
      const ww = t * maxW + 0.5;
      for (let x = 0; x < w; x++) {
        const dx = x + 0.5 - hw - lean * t;
        // the tier's lower edge droops at the tips and is ragged
        const tipDrop = Math.abs(dx) > ww - 2 ? 1 : 0;
        if (Math.abs(dx) > ww || (y === bot - 1 && tipDrop === 0 && (x + l) % 3 === 0)) continue;
        if (y > bot - 2 - tipDrop && Math.abs(dx) < ww - 3) continue;
        const sh = dx / Math.max(1, ww); // -1 lit side .. +1 shade side
        let c: RGB = sh < -0.45 ? tone[2] : sh < 0.25 ? tone[1] : tone[0];
        // needle strokes: short diagonal marks, lighter on the lit side, darker in the shade
        const k = (x * 3 + y * 5 + l * 7) % 9;
        if (k === 0) c = sh < 0 ? hi : tone[1];
        else if (k === 4) c = sh < 0 ? tone[1] : deep;
        // each tier casts a shadow on the one below
        if (y < top + 2 && l > 0) c = [c[0] * 0.8, c[1] * 0.82, c[2] * 0.86];
        if (snow && y < top + 3 && sh < 0.4) c = y === top || (x + y) % 2 ? PAL.sn1 : PAL.sn2;
        p.set(x, y, c);
      }
    }
  }
  p.set(Math.floor(hw), 0, snow ? PAL.sn1 : hi);
  return p.outlined();
}

function deadTree(r: Rnd): Pix {
  const w = 15, h = ri(r, 20, 26);
  const p = new Pix(w, h);
  const bark: RGB = [92, 74, 60], barkL: RGB = [124, 104, 84];
  for (let y = 4; y < h; y++) { p.set(6, y, barkL); p.set(7, y, bark); }
  const branch = (x: number, y: number, dx: number, len: number) => {
    for (let i = 0; i < len; i++) { x += dx; y -= i % 2 ? 1 : 0; p.set(x, y, bark); }
    p.set(x, y - 1, bark);
  };
  branch(6, ri(r, 7, 10), -1, ri(r, 3, 5));
  branch(7, ri(r, 5, 8), 1, ri(r, 3, 5));
  if (r() < 0.6) branch(6, ri(r, 11, 13), -1, 3);
  for (let y = 0; y < 4; y++) p.set(6 + (y % 2), y, bark);
  p.set(5, h - 1, bark); p.set(8, h - 1, bark);
  return p.outlined();
}

function bush(r: Rnd, leaf: Tone, berry?: RGB): Pix {
  const w = ri(r, 10, 14), h = ri(r, 8, 10);
  const p = new Pix(w, h);
  clumpCrown(p, w / 2, h * 0.55, w / 2 - 0.5, h * 0.45, leaf, r, 2.5, 3.6);
  if (berry) for (let i = 0; i < 4; i++) { const x = ri(r, 1, w - 2), y = ri(r, 1, h - 3); if (p.alpha(x, y)) p.set(x, y, berry); }
  return p.outlined();
}

function cactus(r: Rnd): Pix {
  if (r() < 0.35) {
    const p = new Pix(10, 9);
    p.ball(5, 5, 5, 4.5, [55, 94, 59], [88, 141, 80], [146, 191, 116]);
    for (let x = 0; x < 10; x++) p.clear(x, 8);
    p.set(5, 0, [240, 110, 150]); p.set(4, 1, [240, 110, 150]); p.set(6, 1, [240, 110, 150]);
    return p.outlined();
  }
  const h = ri(r, 12, 16);
  const p = new Pix(10, h);
  const G: RGB = [88, 141, 80], g: RGB = [146, 191, 116], d: RGB = [55, 94, 59];
  for (let y = 1; y < h; y++) { p.set(3, y, G); p.set(4, y, g); p.set(5, y, G); p.set(6, y, d); }
  p.set(4, 0, G); p.set(5, 0, G);
  const armL = ri(r, 4, 7), armR = ri(r, 3, 6);
  for (let y = armL; y < armL + 4; y++) p.set(0, y, G);
  p.set(1, armL + 3, G); p.set(2, armL + 3, G);
  for (let y = armR; y < armR + 3; y++) p.set(9, y, d);
  p.set(8, armR + 2, d); p.set(7, armR + 2, d);
  return p.outlined();
}

// ------------------------------------------------------------------ rocks & ground details
/**
 * A rock with a broken, faceted shape: an irregular outline with a flat base, split into facets
 * that meet at a peak up and to the left. Each facet is lit by how much it faces the light
 * (top-left), so the stone reads as a solid chunk rather than a smooth ball.
 */
function rockBody(r: Rnd, tone: Tone, w: number, h: number, moss = false): Pix {
  const p = new Pix(w, h);
  const cx = w / 2 + (r() - 0.5) * w * 0.06, cy = h * 0.55;
  const rx = w / 2 - 0.3, ry = h * 0.6;
  const n = ri(r, 6, 8);
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (r() - 0.5) * 0.5;
    const k = 0.9 + r() * 0.14;
    let x = cx + Math.cos(a) * rx * k, y = cy + Math.sin(a) * ry * k;
    if (Math.sin(a) > 0.35) y = h - 0.5 - r() * 0.6; // flat base where it sits on the ground
    pts.push([Math.max(0.2, Math.min(w - 0.2, x)), Math.max(0.2, Math.min(h - 0.2, y))]);
  }
  const inside = (x: number, y: number) => {
    let c = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  };
  // a flat top plane in the middle, bevelled facets round the rim; each lit by where it faces
  const top: [number, number] = [cx - rx * 0.12, cy - ry * 0.3];
  const L = [-0.6, -0.8];
  const edgeShade: number[] = [], edgeAng: number[] = [];
  for (let i = 0; i < n; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % n];
    let nx = by - ay, ny = -(bx - ax);
    const mx = (ax + bx) / 2 - top[0], my = (ay + by) / 2 - top[1];
    if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; }
    const len = Math.hypot(nx, ny) || 1;
    edgeShade.push(((nx / len) * L[0] + (ny / len) * L[1]) * 0.75 + (r() - 0.5) * 0.2);
    edgeAng.push(Math.atan2(my, mx));
  }
  const facetAt = (x: number, y: number) => {
    const a = Math.atan2(y - top[1], x - top[0]);
    let best = 0, bd = Infinity;
    for (let i = 0; i < n; i++) { const d = Math.abs(Math.atan2(Math.sin(a - edgeAng[i]), Math.cos(a - edgeAng[i]))); if (d < bd) { bd = d; best = i; } }
    return best;
  };
  const hi = lighten(tone[2], 22);
  const deep: RGB = [tone[0][0] * 0.82, tone[0][1] * 0.82, tone[0][2] * 0.88];
  const topShade = 0.3 + (r() - 0.5) * 0.15;
  const fid = new Int16Array(w * h).fill(-1);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!inside(x + 0.5, y + 0.5)) continue;
      // how far from the top plane towards the rim (0 centre .. 1 rim)
      const t = Math.min(1, Math.hypot((x + 0.5 - top[0]) / rx, (y + 0.5 - top[1]) / ry) * 1.25);
      const f = facetAt(x + 0.5, y + 0.5);
      const onRim = t > (w < 13 ? 0.82 : 0.68);
      fid[y * w + x] = onRim ? f : n;
      let v = onRim ? edgeShade[f] : topShade;
      v -= Math.max(0, (y - h * 0.72) / h) * 1.1; // darker towards the ground
      p.set(x, y, v > 0.55 ? hi : v > 0.18 ? tone[2] : v > -0.22 ? tone[1] : v > -0.6 ? tone[0] : deep);
    }
  // ridges where planes meet: lit edge on the brighter side, a dark seam on the other
  const shadeOf = (f: number) => (f === n ? topShade : edgeShade[f]);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const f = fid[y * w + x];
      if (f < 0) continue;
      const fr = fid[y * w + x + 1], fd = fid[(y + 1) * w + x];
      const other = fr >= 0 && fr !== f ? fr : fd >= 0 && fd !== f ? fd : -1;
      if (other < 0 || w < 13) continue; // small stones: no seams, they would just look dirty
      const diff = shadeOf(f) - shadeOf(other);
      if (diff > 0.12) p.set(x, y, lighten(tone[2], 8));       // a catch-light along the edge
      else if (diff < -0.45) p.set(x, y, tone[0]);             // a real fold: dark seam
    }
  // a crack or two
  for (let k = 0; k < (w > 14 ? 2 : 1); k++) {
    let x = ri(r, Math.floor(w * 0.3), Math.floor(w * 0.7)), y = ri(r, 1, Math.floor(h * 0.4));
    for (let s = 0; s < ri(r, 2, Math.max(3, Math.floor(h * 0.5))); s++) {
      if (fid[y * w + x] >= 0) p.set(x, y, deep);
      y++; if (r() < 0.45) x += r() < 0.5 ? -1 : 1;
      if (y >= h - 1 || x < 1 || x >= w - 1) break;
    }
  }
  // a cap of moss on the top of grey and mossy stones
  if (moss) {
    const ph = r() * 10;
    for (let x = 0; x < w; x++) {
      let top = -1;
      for (let y = 0; y < h; y++) if (p.alpha(x, y)) { top = y; break; }
      if (top < 0) continue;
      const depth = Math.round(1 + (Math.sin(x * 0.7 + ph) + 1) * (h > 10 ? 1.6 : 0.8));
      for (let k = 0; k < depth; k++) if (p.alpha(x, top + k)) p.set(x, top + k, k === 0 ? (x < w / 2 ? [146, 180, 82] : [118, 152, 66]) : (x + k) % 3 ? [96, 128, 58] : [78, 108, 52]);
      if (r() < 0.2 && p.alpha(x, top + depth + 1)) p.set(x, top + depth, [96, 128, 58]); // drips
    }
  }
  return p;
}

/** A loose stone or boulder sitting on the ground. */
function rock(r: Rnd, tone: Tone, w: number, h: number, moss = false): Pix {
  return rockBody(r, tone, w, h, moss).outlined();
}

/**
 * A stone half sunk into the ground: only the upper part of a bigger boulder shows, cut along an
 * uneven line with grass (or sand, snow...) growing against it.
 */
function sunkRock(r: Rnd, tone: Tone, w: number, fullH: number, moss: boolean, ground: RGB[]): Pix {
  // only a part of the stone shows: from a low hump barely breaking the turf to most of it
  const show = 0.22 + r() * 0.5;
  const h = Math.max(3, Math.round(fullH * show));
  const full = rockBody(r, tone, w, fullH, moss);
  const p = new Pix(w, h);
  const cut: number[] = [];
  for (let x = 0; x < w; x++) cut.push(h - 1 - Math.round((Math.sin(x * 0.9 + r() * 2) + 1) * 0.8));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (y > cut[x]) continue;
      const i = (y * w + x) * 4;
      if (!full.data[i + 3]) continue;
      let c: RGB = [full.data[i], full.data[i + 1], full.data[i + 2]];
      if (y >= cut[x] - 1) c = [c[0] * 0.72, c[1] * 0.72, c[2] * 0.76]; // damp, dark where it meets the soil
      p.set(x, y, c);
    }
  const o = p.outlined();
  // soil and tufts lapping over the bottom edge (drawn after the outline so it hides it)
  for (let x = 0; x < o.w; x++) {
    let bottom = -1;
    for (let y = o.h - 1; y >= 0; y--) if (o.alpha(x, y)) { bottom = y; break; }
    if (bottom < 0) continue;
    o.set(x, bottom, ground[(x * 7) % ground.length]);
    if (r() < 0.45) o.set(x, bottom - 1, ground[(x * 3 + 1) % ground.length]);
    if (r() < 0.15) o.set(x, bottom - 2, ground[0]);
  }
  return o;
}


/** Tall, slender spikes of purple (sometimes pink or white) lupins over a tuft of leaves. */
function lupin(r: Rnd): Pix {
  const W = ri(r, 7, 10), H = ri(r, 9, 11);
  const p = new Pix(W, H);
  const pal: RGB[][] = [[[104, 70, 160], [150, 106, 204], [200, 166, 240]], [[170, 76, 132], [212, 116, 172], [244, 176, 214]], [[190, 186, 204], [226, 222, 234], [252, 252, 254]]];
  const [d, m, l] = pal[r() < 0.7 ? 0 : r() < 0.6 ? 1 : 2];
  const leaf: RGB[] = [[62, 108, 48], [92, 142, 60], [130, 176, 74]];
  const spikes = ri(r, 2, 3);
  for (let k = 0; k < spikes; k++) {
    const x = Math.round(1 + (k + 0.5) * ((W - 3) / spikes) + (r() - 0.5));
    const top = ri(r, 0, 2), bot = H - 4 - ri(r, 0, 1);
    for (let y = top; y <= bot; y++) {
      const t = (y - top) / Math.max(1, bot - top);
      const wide = t > 0.15 && t < 0.85;
      // florets: lit on the left, shaded on the right, little gaps between rows
      if ((y - top) % 2 === 0) { p.set(x, y, l); if (wide) p.set(x + 1, y, m); }
      else { p.set(x, y, m); if (wide) p.set(x + 1, y, d); }
    }
    for (let y = bot + 1; y < H - 2; y++) p.set(x, y, leaf[0]); // stalk
  }
  // palm-shaped leaves at the foot
  for (let x = 0; x < W; x++) {
    const hgt = 1 + ((x * 5) % 3);
    for (let k = 0; k < hgt; k++) p.set(x, H - 1 - k, k === hgt - 1 ? leaf[2] : (x + k) % 2 ? leaf[1] : leaf[0]);
  }
  return p.outlined();
}

/** A low round shrub covered in blossom: yellow broom, white elder, orange... */
function flowerBush(r: Rnd): Pix {
  const W = ri(r, 9, 12), H = ri(r, 7, 8);
  const p = new Pix(W, H);
  clumpCrown(p, W / 2, H * 0.55, W / 2 - 0.5, H * 0.45, LEAVES[0], r, 2, 2.8);
  const pal: [RGB, RGB][] = [[[250, 214, 70], [220, 160, 40]], [[248, 246, 236], [210, 206, 200]], [[250, 150, 60], [214, 100, 40]], [[230, 60, 60], [170, 40, 40]]];
  const [l, d] = pal[Math.floor(r() * pal.length)];
  for (let i = 0; i < W * 1.2; i++) {
    const x = ri(r, 1, W - 2), y = ri(r, 0, H - 3);
    if (!p.alpha(x, y)) continue;
    p.set(x, y, l);
    if (r() < 0.5 && p.alpha(x + 1, y + 1)) p.set(x + 1, y + 1, d);
  }
  return p.outlined();
}

function pebbles(r: Rnd, tone: Tone): Pix {
  const p = new Pix(12, 8);
  for (let i = 0; i < 3; i++) {
    const x = ri(r, 0, 8), y = ri(r, 2, 5), s = ri(r, 2, 3);
    p.rect(x, y, x + s, y + s - 1, tone[1]);
    p.set(x, y, tone[2]);
    p.rect(x, y + s - 1, x + s, y + s - 1, tone[0]);
  }
  return p.outlined();
}

function mushrooms(r: Rnd): Pix {
  const red = r() < 0.5;
  const cap: RGB = red ? [214, 48, 52] : [176, 120, 72], capL: RGB = red ? [250, 110, 100] : [214, 164, 110];
  const p = new Pix(11, 8);
  const one = (x: number, h: number) => {
    p.rect(x + 1, 7 - h + 2, x + 2, 7, [236, 228, 210]);
    p.rect(x, 7 - h, x + 3, 7 - h + 1, cap);
    p.set(x + 1, 7 - h, capL);
    if (red) p.set(x + 2, 7 - h + 1, [255, 255, 255]);
  };
  one(0, ri(r, 4, 5)); one(5, ri(r, 3, 4)); if (r() < 0.5) one(7, 3);
  return p.outlined();
}

function stump(): Pix {
  return Pix.from([
    ".dddddd.",
    "dRrRrrRd",
    "dRrrrRmd",
    "TtTTtTmM",
    "TtTfTTTm",
    "TTffTTtT",
  ], { d: [100, 68, 42], R: [190, 150, 100], r: [150, 112, 72], T: [112, 76, 48], t: [84, 54, 34], m: [96, 132, 60], M: [132, 170, 76], f: [226, 200, 150] }).outlined();
}

function log(): Pix {
  return Pix.from([
    "..........b.........",
    "..mMmm...bb..mMm....",
    "..TMmTTmTTTTmMmTmm..",
    ".dTtTTTTtTTTTtTTTTTm",
    "dRrRtTTTTTTtTTTTTtTT",
    "dRrRTTTtTTTTTTTTfTTT",
    ".dTTTTTTTTTtTTTffTTT",
    "..TTTTTTTTTTTTTTTTT.",
  ], { d: [100, 68, 42], R: [196, 156, 104], r: [160, 120, 76], T: [112, 76, 48], t: [76, 48, 30], m: [96, 132, 60], M: [132, 170, 76], b: [100, 70, 44], f: [226, 200, 150] }).outlined();
}

function fern(r: Rnd): Pix {
  const p = new Pix(13, 9);
  const c1: RGB = [70, 120, 68], c2: RGB = [113, 161, 93];
  const frond = (dx: number) => {
    for (let i = 0; i < 6; i++) {
      const x = Math.round(6 + dx * i), y = 8 - i + (Math.abs(dx) > 0.9 ? Math.floor(i / 2) : 0);
      p.set(x, y, c1); if (i % 2) p.set(x, y - 1, c2);
    }
  };
  frond(-1); frond(1); frond(-0.5); frond(0.5); if (r() < 0.5) frond(0);
  return p.outlined();
}

function tallGrass(r: Rnd, dry: boolean): Pix {
  const W = ri(r, 12, 16), H = ri(r, 11, 15);
  const p = new Pix(W, H);
  const dark: RGB = dry ? [128, 116, 66] : [56, 97, 55], mid: RGB = dry ? [170, 154, 90] : [81, 131, 72], tip: RGB = dry ? [214, 198, 126] : [140, 187, 109];
  const blades = ri(r, 9, 14);
  for (let i = 0; i < blades; i++) {
    const x0 = ri(r, 1, W - 2), hh = ri(r, Math.round(H * 0.45), H - 1);
    const lean = r() < 0.5 ? -1 : 1, bend = ri(r, 2, 5);
    for (let k = 0; k < hh; k++) {
      const x = x0 + (k > hh - bend ? lean : 0) + (k > hh - 2 ? lean : 0);
      p.set(x, H - 1 - k, k > hh - 3 ? tip : k < 3 ? dark : i % 3 === 0 ? dark : mid);
    }
  }
  // seed heads / tiny flowers
  for (let i = 0; i < 3; i++) if (r() < (dry ? 0.7 : 0.35)) { const x = ri(r, 1, W - 2), y = ri(r, 1, Math.round(H * 0.4)); if (p.alpha(x, y)) p.set(x, y, dry ? [230, 214, 150] : r() < 0.5 ? [250, 240, 140] : [240, 160, 200]); }
  return p;
}

function bones(): Pix {
  return Pix.from([
    ".WWW........",
    "WeWeW....W..",
    "WWWWW...WWW.",
    ".WwW...WW...",
    "......WW....",
    "...WWWW.....",
    "..W....W....",
  ], { W: [236, 230, 210], w: [190, 180, 160], e: OUTLINE }).outlined();
}

// ------------------------------------------------------------------ mountains
/** Procedural mountain: 1-3 summits with a jagged ridge, lit from the left, optional snow caps. */
function mountain(r: Rnd, w: number, h: number, pal: MountainPal, snowAmt: number): Pix {
  const p = new Pix(w, h);
  const peaks: { c: number; H: number; s: number }[] = [];
  const mainC = w * (0.4 + r() * 0.2);
  peaks.push({ c: mainC, H: h, s: h / (w * (0.42 + r() * 0.12)) });
  const extra = ri(r, 0, w > 34 ? 2 : 1);
  for (let i = 0; i < extra; i++) {
    const side = r() < 0.5 ? -1 : 1;
    const c = mainC + side * w * (0.22 + r() * 0.12);
    const H = h * (0.5 + r() * 0.28);
    peaks.push({ c, H, s: H / (w * (0.25 + r() * 0.1)) });
  }
  // keep every slope inside the sprite so mountains never get a sliced edge
  for (const pk of peaks) {
    pk.c = Math.min(w - 3, Math.max(3, pk.c));
    pk.s = Math.max(pk.s, pk.H / (Math.min(pk.c, w - pk.c) - 0.5));
  }
  const jag = Array.from({ length: w }, () => (r() < 0.25 ? 1 : 0));
  const top = new Array<number>(w);
  const dom = new Array<number>(w);
  for (let x = 0; x < w; x++) {
    let best = Infinity, bi = 0;
    peaks.forEach((pk, i) => {
      const y = h - pk.H + Math.abs(x + 0.5 - pk.c) * pk.s;
      if (y < best) { best = y; bi = i; }
    });
    top[x] = Math.round(best) + jag[x];
    dom[x] = bi;
  }
  const drip = Array.from({ length: w }, () => (r() < 0.18 ? ri(r, 1, 3) : 0));
  for (let x = 0; x < w; x++) {
    const pk = peaks[dom[x]];
    const lit = x + 0.5 < pk.c;
    const fromRidge = Math.abs(x + 0.5 - pk.c);
    const snowLine = h - pk.H + pk.H * snowAmt + Math.sin(x * 0.9 + pk.c) * 1.2 + drip[x];
    for (let y = Math.max(0, top[x]); y < h; y++) {
      let c: RGB;
      if (y < snowLine) c = lit ? pal.snowL : pal.snowD;
      else if (lit) {
        c = fromRidge < 1.5 ? pal.mid : pal.light;
        if (r() < 0.05) c = r() < 0.5 ? pal.hi : pal.mid;
      } else {
        // dark face, slightly lighter right under the ridge (bounce light)
        c = fromRidge < 2 && (x + y) % 2 ? pal.mid : pal.dark;
        if (r() < 0.05) c = pal.crack;
      }
      if (y > h - 3 && (x + y) % 2) c = lit ? pal.mid : pal.crack;
      if (y === top[x] && y >= snowLine) c = lit ? pal.hi : pal.mid; // rim light on the ridge
      p.set(x, y, c);
    }
  }
  return p.outlined();
}

/** Rock colour family of a mountain region (shared by ground, cliffs and crags). */
export function mountainPal(tx: number, ty: number, seed: number): MountainPal {
  return MOUNTAIN_PALS[Math.floor(hash2(tx >> 5, ty >> 5, seed, 300) * MOUNTAIN_PALS.length)];
}

/**
 * A rock outcrop in 3/4 view: two or three tapered, faceted spires with a lit left face,
 * a shaded right face split by a ridge, cracks, strata and a jagged lit top.
 */
/**
 * A rock outcrop: several broken blocks piled together - a tall slab at the back, lower chunks
 * leaning against it, a few half-buried stones in front - all faceted and lit from the top-left.
 */
function crag(r: Rnd, pal: MountainPal, w: number, h: number, snow: boolean): Pix {
  const p = new Pix(w, h);
  const tone: Tone = [pal.dark, pal.mid, pal.light];
  const paste = (q: Pix, ox: number, oy: number) => {
    for (let y = 0; y < q.h; y++) for (let x = 0; x < q.w; x++) {
      const i = (y * q.w + x) * 4;
      if (q.data[i + 3]) p.set(ox + x, oy + y, [q.data[i], q.data[i + 1], q.data[i + 2]]);
    }
  };
  // back slab: tall but blunt, never a sharp spire
  const bw = Math.round(w * (0.5 + r() * 0.15)), bh = Math.round(h * (0.8 + r() * 0.15));
  const bx = Math.round((w - bw) / 2 + (r() - 0.5) * w * 0.2);
  const parts: [Pix, number, number][] = [[rockBody(r, tone, bw, bh), bx, h - bh]];
  // side chunks, lower and wider
  for (const side of [-1, 1]) {
    if (r() < 0.25) continue;
    const cw = Math.round(w * (0.35 + r() * 0.15)), ch = Math.round(h * (0.4 + r() * 0.2));
    const cx = side < 0 ? ri(r, 0, 2) : w - cw - ri(r, 0, 2);
    parts.push([rockBody(r, tone, cw, ch), cx, h - ch]);
  }
  // small stones in front
  for (let k = 0; k < ri(r, 1, 3); k++) {
    // stones in front, mostly buried: only their tops show
    const sw = ri(r, 5, Math.max(6, Math.round(w * 0.3))), sh = Math.max(3, Math.round(sw * 0.7));
    const body = rockBody(r, tone, sw, sh), cut = Math.max(2, Math.round(sh * (0.3 + r() * 0.3)));
    const top = new Pix(sw, cut);
    for (let y = 0; y < cut; y++) for (let x = 0; x < sw; x++) { const i = (y * sw + x) * 4; if (body.data[i + 3]) top.set(x, y, [body.data[i], body.data[i + 1], body.data[i + 2]]); }
    parts.push([top, ri(r, 0, w - sw), h - cut]);
  }
  for (const [q, x, y] of parts) paste(q, x, y);
  // snow caps the upward-facing surfaces; strata lines across the big slab
  for (let x = 0; x < w; x++) {
    let top = -1;
    for (let y = 0; y < h; y++) if (p.alpha(x, y)) { top = y; break; }
    if (top < 0) continue;
    if (snow) { const d = 1 + ((x * 5) % 3); for (let k = 0; k < d; k++) p.set(x, top + k, k === d - 1 ? pal.snowD : pal.snowL); }
  }
  // the outcrop's foot is buried: soil and tufts against the bottom rows
  for (let x = 0; x < w; x++) for (let k = 0; k < 2; k++) if (p.alpha(x, h - 1 - k) && (k === 0 || r() < 0.4)) p.set(x, h - 1 - k, k ? pal.mid : pal.dark);
  for (let y = h - bh + 4; y < h - 3; y += ri(r, 4, 6))
    for (let x = bx + 1; x < bx + bw - 1; x++) if (p.alpha(x, y) && r() < 0.6) { const i = (y * w + x) * 4; p.set(x, y, [p.data[i] * 0.82, p.data[i + 1] * 0.82, p.data[i + 2] * 0.86]); }
  return p.outlined();
}

// ------------------------------------------------------------------ registry
export interface Pick { img: HTMLCanvasElement; shadow: boolean; dy: number; tall: boolean }

const variants = (n: number, seed: number, f: (r: Rnd, i: number) => Pix) =>
  Array.from({ length: n }, (_, i) => f(mulberry32(seed * 977 + i * 131), i).toCanvas());

export class NatureSprites {
  private trees: HTMLCanvasElement[];
  private fruit: HTMLCanvasElement[];
  private bigOaks: HTMLCanvasElement[];
  private autumn: HTMLCanvasElement[];
  private birches: HTMLCanvasElement[];
  private willows: HTMLCanvasElement[];
  private palms: HTMLCanvasElement[];
  private pines: HTMLCanvasElement[];
  private snowPines: HTMLCanvasElement[];
  private deadTrees: HTMLCanvasElement[];
  private bushes: HTMLCanvasElement[];
  private cacti: HTMLCanvasElement[];
  private rocks = new Map<string, { small: HTMLCanvasElement[]; mid: HTMLCanvasElement[]; big: HTMLCanvasElement[]; pebbles: HTMLCanvasElement[] }>();
  private mush: HTMLCanvasElement[];
  private ferns: HTMLCanvasElement[];
  private grass: HTMLCanvasElement[];
  private dryGrass: HTMLCanvasElement[];
  private heather: HTMLCanvasElement[];
  private lupins: HTMLCanvasElement[];
  private flowerBushes: HTMLCanvasElement[];
  private misc: { stump: HTMLCanvasElement; log: HTMLCanvasElement; bones: HTMLCanvasElement };
  /** mountains[sizeClass][palette][variant] */
  private mountains: HTMLCanvasElement[][][];
  /** crags[palette][snow?1:0][variant] */
  private crags: HTMLCanvasElement[][][];
  readonly shadow: HTMLCanvasElement;

  constructor() {
    // four size classes so a forest is not a grid of identical crowns
    // trees are two to three times as tall as a person
    const SIZES: [number, number][] = [[18, 24], [20, 28], [22, 30], [24, 33], [27, 37], [30, 41]];
    this.trees = variants(18, 1, (r, i) => {
      const [w, h] = SIZES[i % SIZES.length];
      return broadleaf(r, LEAVES[i % LEAVES.length], { w: w + ri(r, -1, 1), h: h + ri(r, -1, 2), fruit: i % 9 === 7 ? [230, 60, 60] : undefined });
    });
    // orchard trees: low, round crowns heavy with apples, pears or plums
    this.fruit = variants(8, 9, (r, i) => broadleaf(r, LEAVES[i % LEAVES.length], { w: ri(r, 17, 21), h: ri(r, 22, 26), fruit: ([[226, 58, 50], [236, 196, 70], [128, 70, 150], [240, 120, 60]] as RGB[])[i % 4] }));
    this.bigOaks = variants(5, 2, (r, i) => broadleaf(r, LEAVES[i % 2], { w: ri(r, 34, 42), h: ri(r, 42, 50), trunk: [100, 66, 40] }));
    this.autumn = variants(9, 3, (r, i) => { const [w, h] = SIZES[(i * 2) % SIZES.length]; return broadleaf(r, AUTUMN[i % AUTUMN.length], { w, h }); });
    this.birches = variants(5, 4, (r) => birch(r));
    this.willows = variants(3, 5, (r) => willow(r));
    this.palms = variants(4, 6, (r) => palm(r));
    this.pines = variants(14, 7, (r) => pine(r, false));
    this.snowPines = variants(10, 8, (r) => pine(r, true));
    this.deadTrees = variants(4, 9, (r) => deadTree(r));
    const berries: (RGB | undefined)[] = [undefined, [230, 60, 70], [90, 110, 230], undefined, [250, 180, 220]];
    // a couple of them half dried-out
    const DRY: Tone = [[104, 92, 50], [146, 126, 68], [184, 162, 94]];
    this.bushes = variants(10, 10, (r, i) => bush(r, i >= 8 ? DRY : LEAVES[i % LEAVES.length], i >= 8 ? undefined : berries[i % berries.length]));
    this.cacti = variants(5, 11, (r) => cactus(r));
    Object.entries(ROCKS).forEach(([name, tone], k) => {
      this.rocks.set(name, {
        // most stones sit deep in the ground, each showing a different amount; a few lie on top
        small: variants(8, 20 + k, (r, i) => i % 5 === 4 ? rock(r, tone, ri(r, 7, 9), ri(r, 5, 7), name === 'moss') : sunkRock(r, tone, ri(r, 7, 11), ri(r, 7, 9), name === 'moss', GROUND[name])),
        mid: variants(8, 30 + k, (r, i) => i % 5 === 4 ? rock(r, tone, ri(r, 11, 14), ri(r, 8, 10), name === 'moss') : sunkRock(r, tone, ri(r, 11, 17), ri(r, 10, 13), name !== 'sand' && name !== 'snow' && i % 2 === 0, GROUND[name])),
        big: variants(8, 40 + k, (r, i) => i % 4 === 3 ? rock(r, tone, ri(r, 18, 24), ri(r, 13, 17), name === 'grey' || name === 'moss') : sunkRock(r, tone, ri(r, 18, 28), ri(r, 16, 22), name !== 'sand' && name !== 'snow', GROUND[name])),
        pebbles: variants(3, 50 + k, (r) => pebbles(r, tone)),
      });
    });
    this.mush = variants(4, 12, (r) => mushrooms(r));
    this.ferns = variants(3, 13, (r) => fern(r));
    this.grass = variants(8, 14, (r) => tallGrass(r, false));
    this.dryGrass = variants(6, 15, (r) => tallGrass(r, true));
    this.heather = variants(6, 16, (r) => heather(r));
    this.lupins = variants(8, 17, (r) => lupin(r));
    this.flowerBushes = variants(8, 18, (r) => flowerBush(r));
    this.misc = { stump: stump().toCanvas(), log: log().toCanvas(), bones: bones().toCanvas() };
    const sizes: [number, number, number, number, number][] = [
      // [wMin, wMax, hRatioMin, hRatioMax, snow]
      [22, 32, 0.5, 0.7, 0],
      [30, 42, 0.55, 0.75, 0.32],
      [40, 58, 0.6, 0.8, 0.42],
    ];
    this.crags = MOUNTAIN_PALS.map((pal, pi) => [false, true].map((snow) =>
      variants(9, 200 + pi * 2 + (snow ? 1 : 0), (r, i) => {
        const size = [[18, 14], [22, 20], [28, 24], [34, 30], [40, 34]][i % 5];
        return crag(r, pal, size[0] + ri(r, -1, 2), size[1] + ri(r, -2, 3), snow);
      })));
    this.mountains = sizes.map(([a, b, hr0, hr1, snow], cls) =>
      MOUNTAIN_PALS.map((pal, pi) =>
        variants(8, 100 + cls * 10 + pi, (r) => {
          const w = ri(r, a, b);
          const sn = cls === 0 ? (r() < 0.3 ? 0.18 : 0) : snow * (0.7 + r() * 0.6);
          return mountain(r, w, Math.round(w * (hr0 + r() * (hr1 - hr0))), pal, sn);
        }),
      ),
    );
    const sh = new Pix(14, 5);
    for (let y = 0; y < 5; y++)
      for (let x = 0; x < 14; x++) {
        const nx = (x + 0.5 - 7) / 7, ny = (y + 0.5 - 2.5) / 2.5;
        if (nx * nx + ny * ny <= 1) sh.set(x, y, [10, 20, 10], 70);
      }
    this.shadow = sh.toCanvas();
  }

  private rockTone(biome: number): string {
    switch (biome) {
      case Biome.Forest: case Biome.Swamp: return 'moss';
      case Biome.Desert: case Biome.Sand: return 'sand';
      case Biome.Snow: return 'snow';
      case Biome.Mountain: return 'dark';
      default: return 'grey';
    }
  }

  /** Choose the sprite for a decoration on a tile. */
  pick(deco: number, biome: number, elevation: number, tx: number, ty: number, seed: number): Pick | null {
    const h = hash2(tx, ty, seed, 200);
    const one = (list: HTMLCanvasElement[]) => list[Math.floor(h * list.length)];
    const tall = (img: HTMLCanvasElement, dy = 0): Pick => ({ img, shadow: true, dy, tall: true });
    const flat = (img: HTMLCanvasElement, dy = -1, shadow = false): Pick => ({ img, shadow, dy, tall: false });
    const rocks = this.rocks.get(this.rockTone(biome))!;
    switch (deco) {
      case Deco.Tree: return tall(one(this.trees));
      case Deco.FruitTree: return tall(one(this.fruit));
      case Deco.BigOak: return tall(one(this.bigOaks));
      case Deco.AutumnTree: return tall(one(this.autumn));
      case Deco.Birch: return tall(one(this.birches));
      case Deco.Willow: return tall(one(this.willows));
      case Deco.Palm: return tall(one(this.palms));
      case Deco.Pine: return tall(one(this.pines));
      case Deco.SnowPine: return tall(one(this.snowPines));
      case Deco.DeadTree: return tall(one(this.deadTrees));
      case Deco.Cactus: return tall(one(this.cacti), -1);
      case Deco.Bush: return flat(one(this.bushes), -1, true);
      case Deco.Rock: return flat(one(rocks.mid), -1, true);
      case Deco.Boulder: return tall(one(rocks.big), -1);
      case Deco.SmallRock: return flat(h < 0.5 ? one(rocks.small) : one(rocks.pebbles), -2);
      case Deco.Mushrooms: return flat(one(this.mush), -2);
      case Deco.Fern: return flat(one(this.ferns), -2);
      case Deco.TallGrass: return flat(one(biome === Biome.Hills || biome === Biome.Desert ? this.dryGrass : this.grass), -2);
      case Deco.Stump: return flat(this.misc.stump, -2, true);
      case Deco.Log: return flat(this.misc.log, -2, true);
      case Deco.Bones: return flat(this.misc.bones, -3);
      case Deco.Heather: return flat(one(this.heather), -2);
      case Deco.Lupin: return flat(one(this.lupins), -2);
      case Deco.FlowerBush: return flat(one(this.flowerBushes), -1, true);
      case Deco.Crag: {
        const pi = biome === Biome.Mountain ? MOUNTAIN_PALS.indexOf(mountainPal(tx, ty, seed)) : biome === Biome.Desert || biome === Biome.Sand ? 1 : 0;
        const all = this.crags[pi][elevation > 0.88 || biome === Biome.Snow ? 1 : 0];
        // outcrops on open ground stay smaller than mountain spires
        const list = biome === Biome.Mountain ? all : all.filter((_, i) => i % 5 < 3);
        return { img: list[Math.floor(hash2(tx, ty, seed, 201) * list.length)], shadow: true, dy: 1, tall: true };
      }
      case Deco.Peak: {
        const cls = elevation > 0.9 ? 2 : elevation > 0.8 ? (h < 0.5 ? 2 : 1) : elevation > 0.76 ? 1 : 0;
        // one palette per region so a whole range shares its rock colour
        const pal = Math.floor(hash2(tx >> 5, ty >> 5, seed, 300) * MOUNTAIN_PALS.length);
        const list = this.mountains[cls][pal];
        return { img: list[Math.floor(hash2(tx, ty, seed, 201) * list.length)], shadow: false, dy: 2 + Math.floor(h * 4) - 2, tall: true };
      }
    }
    return null;
  }
}
