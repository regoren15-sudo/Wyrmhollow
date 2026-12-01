/// <reference types="node" />
/**
 * One medieval dwelling, composed by hand rather than mapped from a 3D model: a timber-framed
 * cottage with its thatched gable towards us, drawn element by element the way a pixel artist would
 * build it (roof courses and bundles, verge roll, ridge, chimney, frame, panels, window, door, canopy,
 * wear placed where weather and use put it). Written as PNG sprites, exactly like external art.
 *
 * Three art directions of the same house (same geometry and size, 32 px tiles):
 *  A "temný realismus": dark ink outline, five tones, deep shade, the most grime;
 *  B "malířský": colour outlines, warmer light, warm bounce light in the shade, softer wear;
 *  C "čistý ilustrativní": three tones per material, ink lines between all parts, clean surfaces.
 *
 *   npx vite-node scripts/dum.ts      → public/assets/test/dum-a|b|c.png + dum.json
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { Pix, RGB } from '../src/gfx/pixel';
import { R } from '../src/gfx/hd/palette';
import { png } from './png';

type Style = 'a' | 'b' | 'c' | 'm';

// ---- hand-designed textures for 'm' (procedural geometry + designed surfaces): one letter = one pixel.
// thatch: a..g = seven tones dark → light; a course runs left to right from its lit lip to the shade under the next
const THATCH = [
  'gfeddeddddcddeddcbba', 'fedddddcdddedddcccba', 'gedcddedddddcddedcba', 'feddddddcdeddddddcba', 'geddeddddddddcdedcba',
  'fdddcddeddcdddddddba', 'gedddddddedddedcdcba', 'feddedcddddddddddcba', 'gddddddeddcdeddedcba', 'fedcddddddddddcddcba',
];
// plaster: p..t = -2..+2; calm, a few hand-placed blemishes
const PLASTER = ['rrrrrrrrrrrrrrrr', 'rrrrsrrrrrrrrrrr', 'rrrrrrrrrrqrrrrr', 'rrrrrrrrrrrrrrrr', 'rrqrrrrrrrrrrsrr', 'rrrrrrrrrrrrrrrr', 'rrrrrrrsrrrrrrrr', 'rrrrrrrrrrrrrrqr',
  'rrrrrrrrrrrrrrrr', 'rsrrrrrrrqrrrrrr', 'rrrrrrrrrrrrrrrr', 'rrrrrrrrrrrrrrrr', 'rrrrrqrrrrrrsrrr', 'rrrrrrrrrrrrrrrr', 'rrrrrrrrrrrrrrrr', 'rrrrrrrrrrrrrrrr'];
// plinth stones: A..G = stone -3..+3 (A = mortar)
const PLINTH = ['FEEEEEEDAFEEEEEEEEDAFEEDAFEEEEEDA', 'EDDDDDDCAEDDDDDDDDCAEDDCAEDDDDDCA', 'EDDDDDDCAEDDDDDDDDCAEDDCAEDDDDDCA', 'EDDCDDDCAEDDDDDCDDCAEDDCAEDDCDDCA', 'EDDDDDDCAEDDDDDDDDCAEDDCAEDDDDDCA', 'DCCCCCCBADCCCCCCCCBADCCBADCCCCCBA', 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'];
// the door, composed row by row: 1..7 = wood -3..+3, k = ink-dark gap, i/I = iron, dark/lit
const PLANKS = '6443k6443k6343k6443k6433k6';
const DOOR_ROWS: string[] = [
  ...Array(4).fill('11111111111111111111111111'), // shade of the reveal
  ...Array(6).fill(PLANKS),
  'IIIIIIIIIIIIIIIIIIII4k6443', 'iiiiiiiiiiiiiiiiiiik4k6443', // upper strap hinge
  ...Array(11).fill(PLANKS),
  '6443k6443k6343k6443kIIIk6', '6443k6443k6343k6443kIkIk6', '6443k6443k6343k6443kIIIk6', // the ring
  ...Array(8).fill(PLANKS),
  'IIIIIIIIIIIIIIIIIIII4k6443', 'iiiiiiiiiiiiiiiiiiik4k6443', // lower strap hinge
  ...Array(5).fill(PLANKS),
  '5332k5332k5232k5332k5322k5', '4221k4221k4121k4221k4211k4', // kicked and damp at the foot
];

const OUT = 'public/assets/test';
const CW = 200, CH = 262;
// the house in sprite pixels: front wall x0..x1 standing on yG, wall top yT, gable apex (xA, yA), depth D (foreshortened)
const x0 = 34, x1 = 166, xA = 100, yG = 254, yT = 196, yA = 120, D = 70, OV = 11;

const hq = (a: number, b: number, s = 0) => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(s, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// parts, for outlines between them
const enum P { None, Roof, Ridge, Verge, Wall, Timber, Plaster, Stone, Glass, Door, Iron, Chimney, Flower, Canopy }

function house(style: Style): Pix {
  const p = new Pix(CW, CH), id = new Uint8Array(CW * CH);
  // colour by material and tone (0 = base); each direction treats light and colour its own way
  const mats: Record<string, readonly RGB[]> = { thatch: R.thatch, wood: R.wood, plaster: R.plaster, stone: R.stone, glass: R.glass, iron: R.iron, moss: R.oak, flower: R.flower, cloth: R.cloth, ink: R.ink, skin: R.skin, dirt: R.dirt };
  const base: Record<string, number> = { thatch: 3, wood: 2, plaster: 4, stone: 4, glass: 1, iron: 1, moss: 3, cloth: 2, dirt: 3 };
  const col = (m: string, t: number): RGB => {
    const r = mats[m];
    const st = style === 'm' ? 'a' : style;
    let i = (base[m] ?? 2) + t;
    if (st === 'c') i = (base[m] ?? 2) + (t >= 1 ? 1 : t <= -2 ? -2 : t <= -1 ? -1 : 0); // three tones
    if (st === 'a') i -= t < 0 ? 0.5 : 0; // deeper shade
    const c = r[Math.max(0, Math.min(r.length - 1, Math.round(i)))];
    if (st === 'b') {
      // painterly: warm light, cool but luminous shade, colour kept alive in the dark
      const warm = t > 0 ? 16 : t < -1 ? -6 : 6, cool = t < -1 ? 10 : 0;
      return [Math.min(255, c[0] * 1.05 + warm), Math.min(255, c[1] * 1.05 + warm * 0.55), Math.min(255, c[2] * 1.02 - warm * 0.3 + cool)];
    }
    if (st === 'c') return [Math.min(255, c[0] * 1.1 + 8), Math.min(255, c[1] * 1.1 + 8), Math.min(255, c[2] * 1.06 + 6)];
    // dark realism: heavier, a touch desaturated, deep cold shade
    const g = (c[0] + c[1] + c[2]) / 3, k = t < 0 ? 0.8 : 0.9;
    return [(c[0] * 0.85 + g * 0.15) * k, (c[1] * 0.85 + g * 0.15) * k, (c[2] * 0.85 + g * 0.15) * k * (t < 0 ? 1.08 : 1)];
  };
  const put = (x: number, y: number, part: P, m: string, t: number) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= CW || y >= CH) return; p.set(x, y, col(m, t)); id[y * CW + x] = part; };
  const rect = (ax: number, ay: number, bx: number, by: number, part: P, m: string, t: (x: number, y: number) => number) => { for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) put(x, y, part, m, t(x, y)); };
  const grime = style === 'a' || style === 'm' ? 1 : style === 'b' ? 0.6 : 0;
  const tone = (ch: string, from: string) => ch.charCodeAt(0) - from.charCodeAt(0) - 3;

  // ---- the roof: two slopes seen from above, courses of thatch bundles running along the eaves
  const front = (v: number) => yT + 4 + (yA - 6 - (yT + 4)) * v; // the gable verge line on a slope
  const NC = 9;
  for (const side of [-1, 1]) {
    const xe = side < 0 ? x0 - OV : x1 + OV;
    for (let x = Math.min(xe, xA); x <= Math.max(xe, xA); x++) {
      const v = (x - xe) / (xA - xe), yf = front(v);
      for (let y = Math.round(yf - D); y <= yf; y++) {
        const u = (yf - y) / D;
        // straw runs down the slope (across the screen here), in soft streaks broken along their length
        const run = Math.floor((y + x * 0.25 * side) / 2), seg = Math.floor(v * 7 + hq(run, 3) * 2);
        const sv = hq(run, seg, 5);
        let t = side < 0 ? 1 : -1;
        if (sv < 0.22) t -= 1; else if (sv > 0.86 && side < 0) t += 1;
        // the courses only whisper: a faint step every so often
        const c = v * NC + Math.sin(u * 9 + side) * 0.15;
        if (c - Math.floor(c) < 0.07) t -= 1;
        // rounder near the ridge and along the gable, weather and moss low down by the eaves
        if (v > 0.9) t += 1;
        if (u < 0.08) t += 1;
        let m = 'thatch';
        if (v < 0.22) { t -= 1; if (grime && hq(run >> 1, seg, 7) < 0.3 * grime && v < 0.15) m = 'moss'; }
        if (side < 0 && u > 0.42 && u < 0.62 && v > 0.38 && v < 0.6 && style !== 'c') t += 1; // a patch of new straw
        // the eave: a thick ragged fringe, lit on top, its cut ends dark below
        const fr = Math.abs(x - xe) - (hq(y >> 1, side, 8) < 0.4 ? 1 : 0);
        if (fr < 5) t = fr < 1.5 ? -3 : fr < 3 ? (side < 0 ? 0 : -2) : side < 0 ? 2 : 0;
        if (style === 'm' && fr >= 5) {
          // designed thatch tile laid along the slope, shifted per course so no seam repeats
          const vp = Math.abs(x - xe), up = Math.round(yf - y), row = THATCH[(up + Math.floor(vp / 20) * 3) % THATCH.length];
          t = tone(row[vp % 20], 'a') + 2 + (side < 0 ? 0 : -2) + (v < 0.2 ? -1 : 0);
          m = v < 0.15 && grime && THATCH[(up + 5) % 10][(vp + 7) % 20] === 'c' ? 'moss' : 'thatch';
        }
        put(x, y, P.Roof, m, t);
      }
    }
  }
  // the ridge: a roll of straw bound with crossed hazel spars, from the front apex back
  for (let y = Math.round(yA - 10 - D); y <= yA - 2; y++)
    for (let x = xA - 4; x <= xA + 4; x++) {
      const k = (y + (x - xA) * 2) % 8, k2 = (y - (x - xA) * 2) % 8;
      let t = x < xA - 1 ? 1 : x > xA + 2 ? -2 : 0;
      if (k === 0 || k2 === 0) t -= 1;
      put(x, y, P.Ridge, 'thatch', t + 1);
    }
  // the chimney: stone stack through the shaded slope near the ridge, its top black with soot
  const chx = 126, chy = 84, chw = 14, chh = 32;
  for (let y = chy - chh; y <= chy + 4; y++)
    for (let x = chx; x < chx + chw; x++) {
      const course = Math.floor((y - chy + chh) / 4), off = course % 2 ? 3 : 0, k = (x - chx + off) % 7;
      let t = x < chx + 4 ? 1 : x > chx + chw - 4 ? -2 : 0;
      if ((y - chy + chh) % 4 === 0 || k === 0) t = -3;
      if (y < chy - chh + 3) t = y === chy - chh ? 2 : x < chx + chw - 3 ? 1 : -1;
      put(x, y, P.Chimney, 'stone', t - (y > chy ? 1 : 0));
    }
  rect(chx + 2, chy - chh - 1, chx + chw - 3, chy - chh, P.Chimney, 'ink', () => 0);

  // ---- the gable wall: plinth, frame, panels, openings
  const inGable = (x: number, y: number) => y >= yT || (y >= yA + 6 && Math.abs(x - xA) <= ((y - (yA + 6)) / (yT - (yA + 6))) * (xA - x0));
  // plaster everywhere first, weathered: a damp splash band with a ragged top, a long crack, lath showing where it fell
  for (let y = yA + 6; y < yG; y++)
    for (let x = x0; x <= x1; x++) {
      if (!inGable(x, y)) continue;
      let t = 0;
      const splash = yG - 22 + Math.round(Math.sin(x * 0.31) * 2 + Math.sin(x * 0.11) * 2);
      if (y > splash) t -= grime > 0 ? 1 : 0;
      if (grime && hq(x >> 2, y >> 2, 3) < 0.06 * grime) t -= 1;
      if (style === 'm') t += tone(PLASTER[y % 16][x % 16], 'p') + 1;
      put(x, y, P.Plaster, 'plaster', t);
    }
  // wattle showing through fallen plaster: woven rods, in the left panel and high in the gable
  const wattle = (ax: number, ay: number, w: number, h: number) => {
    for (let y = ay; y < ay + h; y++) for (let x = ax; x < ax + w; x++) {
      const e = ((x - ax) / w - 0.5) ** 2 * 4 + ((y - ay) / h - 0.5) ** 2 * 4;
      if (e > 1 - hq(x, y, 9) * 0.25) continue;
      const weave = ((x + (Math.floor(y / 3) % 2) * 3) % 6) < 3;
      put(x, y, P.Plaster, 'wood', weave ? (y % 3 === 0 ? 2 : 1) : -1);
    }
  };
  if (style !== 'c') { wattle(x0 + 10, yT + 14, 14, 9); wattle(xA + 14, yA + 52, 10, 7); }
  // a crack from the window corner
  if (grime) for (let k = 0; k < 9; k++) put(53 - k * 0.7 - (k % 3 === 0 ? 1 : 0), yT + 8 - k, P.Plaster, 'plaster', -3);
  // stone plinth: hand-laid stones of different sizes, lit on top, dark joints
  if (style === 'm') for (let y = yG - 7; y < yG; y++) for (let x = x0; x <= x1; x++) put(x, y, P.Stone, 'stone', tone(PLINTH[y - yG + 7][(x - x0) % PLINTH[y - yG + 7].length], 'A'));
  let sx = style === 'm' ? x1 + 1 : x0;
  for (let k = 0; sx <= x1; k++) {
    const w = 9 + Math.floor(hq(k, 4) * 8);
    for (let y = yG - 7; y < yG; y++) for (let x = sx; x < Math.min(x1 + 1, sx + w); x++) {
      const edge = x === sx || y === yG - 7;
      put(x, y, P.Stone, 'stone', edge ? (y === yG - 7 ? 1 : -3) : y >= yG - 2 ? -2 : hq(k, 5) < 0.3 ? -1 : 0);
    }
    sx += w;
  }
  // timber: sill, head beam, corner posts, posts beside the openings, the gable's collar, king post and braces
  const beam = (ax: number, ay: number, bx: number, by: number, w: number) => {
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) * 1.4);
    for (let k = 0; k <= n; k++) for (let j = 0; j < w; j++) {
      const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n;
      const vert = Math.abs(bx - ax) < Math.abs(by - ay);
      const xx = vert ? x + j : x, yy = vert ? y : y + j;
      if (!inGable(Math.round(xx), Math.round(yy)) && yy < yT) continue;
      const lit = j === 0, dark = j === w - 1;
      const knot = grime && hq(Math.round(xx) >> 1, Math.round(yy) >> 2, 11) < 0.03;
      put(xx, yy, P.Timber, 'wood', (lit ? 2 : dark ? -1 : 0) + (knot ? -1 : 0) + (hq(Math.round(xx), Math.round(yy) >> 3, 12) < 0.15 ? 1 : 0));
    }
  };
  beam(x0, yG - 11, x1, yG - 11, 4); // sill
  beam(x0, yT, x1, yT, 5); // head beam (wall plate)
  beam(x0, yT, x0, yG - 8, 6); beam(x1 - 5, yT, x1 - 5, yG - 8, 6); // corner posts
  beam(84, yT + 4, 84, yG - 8, 5); beam(100, yT + 4, 100, yG - 8, 4); // posts by the window and the door
  beam(x0 + 6, yG - 28, 84, yG - 28, 3); // middle rail under the window
  beam(x0 + 6, yG - 12, x0 + 20, yG - 27, 3); beam(x1 - 6, yG - 12, x1 - 18, yG - 26, 3); // foot braces
  const collarY = yT - 28;
  beam(x0 + Math.round(((yT - collarY) / (yT - yA - 6)) * (xA - x0)) - 2, collarY, x1 - Math.round(((yT - collarY) / (yT - yA - 6)) * (xA - x0)) + 2, collarY, 4);
  beam(xA - 2, yA + 8, xA - 2, collarY, 4); // king post
  beam(x0 + 22, yT, xA - 16, collarY + 3, 3); beam(x1 - 22, yT, xA + 16, collarY + 3, 3); // gable braces

  // ---- the window: deep reveal, frame, leaded panes with the sky in them, sill, open shutters, flower box
  const wx = 52, wy = yT + 8, ww = 26, wh = 22;
  for (let y = wy; y < wy + wh; y++) for (let x = wx; x < wx + ww; x++) {
    const fx = x - wx, fy = y - wy;
    if (fx < 2 || fx >= ww - 2 || fy < 2 || fy >= wh - 2 || fx === (ww >> 1) || fy === (wh >> 1)) { put(x, y, P.Timber, 'wood', fx < 2 || fy < 2 ? 1 : -1); continue; }
    const lead = (fx + fy) % 5 === 0 || (fx - fy + 40) % 5 === 0;
    let t = lead ? -2 : 1;
    if (!lead && fx + fy < 14 && fx + fy > 9 && fx < ww / 2) t = 3; // the sky's glint across the upper left panes
    if (fy < 5) t -= 1; // the reveal shades the top
    put(x, y, P.Glass, lead ? 'iron' : 'glass', t);
  }
  rect(wx - 2, wy + wh, wx + ww + 1, wy + wh + 2, P.Stone, 'stone', (_x, y) => (y === wy + wh ? 2 : -1)); // sill
  for (const sxx of [wx - 9, wx + ww + 1]) // shutters, boards and a Z of battens
    for (let y = wy - 1; y < wy + wh + 1; y++) for (let x = sxx; x < sxx + 8; x++) {
      const fx = x - sxx, fy = y - wy + 1, z = fy === 3 || fy === wh - 2 || Math.abs(fx - (fy - 3) * 8 / (wh - 5)) < 0.8;
      put(x, y, P.Timber, 'cloth', z ? 1 : fx % 3 === 2 ? -2 : fx === 0 ? 1 : 0);
    }
  // flower box with geraniums
  rect(wx - 1, wy + wh + 3, wx + ww, wy + wh + 7, P.Timber, 'wood', (x, y) => (y === wy + wh + 3 ? 2 : x === wx - 1 ? 1 : 0));
  for (let k = 0; k < 9; k++) {
    const fx = wx + 1 + k * 3, fy = wy + wh + 2 - (k % 2);
    put(fx, fy, P.Flower, 'moss', 1); put(fx + 1, fy, P.Flower, 'moss', 0); put(fx, fy + 1, P.Flower, 'moss', -1);
    if (k % 2 === 0) { put(fx, fy - 1, P.Flower, 'flower', 3 - 3); put(fx + 1, fy - 2, P.Flower, 'cloth', 3); put(fx, fy - 2, P.Flower, 'cloth', 2); }
  }

  // ---- the door: recessed planks, strap hinges, ring, a stone step, a little canopy over it
  const dx = 106, dw = 26, dy = yT + 5;
  for (let y = dy; y < yG - 4; y++) for (let x = dx; x < dx + dw; x++) {
    const fx = x - dx, fy = y - dy;
    let t = fx % 5 === 4 ? -2 : fx % 5 === 0 ? 1 : 0;
    if (fy < 4 || fx < 3) t -= 2; // the reveal's shade
    if (grime && fy > yG - 4 - dy - 10 && hq(fx, fy >> 1, 13) < 0.2 * grime) t -= 1; // kicked and wet at the foot
    put(x, y, P.Door, 'wood', t + 1);
  }
  if (style === 'm') for (let y = dy; y < yG - 4; y++) for (let x = dx; x < dx + dw; x++) {
    const rw = DOOR_ROWS[Math.min(DOOR_ROWS.length - 1, y - dy)], ch = rw[Math.min(rw.length - 1, x - dx)];
    if (ch === 'k') put(x, y, P.Door, 'ink', 1); else if (ch === 'i' || ch === 'I') put(x, y, P.Iron, 'iron', ch === 'I' ? 2 : 0); else put(x, y, P.Door, 'wood', +ch - 4 + (x - dx < 3 ? -1 : 0));
  }
  if (style !== 'm') for (const hy of [dy + 10, yG - 18]) for (let x = dx + 1; x < dx + 19; x++) { put(x, hy, P.Iron, 'iron', 2); put(x, hy + 1, P.Iron, 'iron', 0); if (x % 6 === 2) put(x, hy, P.Iron, 'iron', 3); }
  if (style !== 'm') for (let a = 0; a < 12; a++) put(dx + dw - 6 + Math.round(Math.cos((a / 12) * Math.PI * 2) * 2), yT + 34 + Math.round(Math.sin((a / 12) * Math.PI * 2) * 2), P.Iron, 'iron', a < 6 ? 0 : 2);
  rect(dx - 4, yG - 4, dx + dw + 3, yG, P.Stone, 'stone', (x, y) => (y === yG - 4 ? 2 : x < dx + 4 ? 1 : y === yG ? -2 : 0)); // the step
  // canopy over the door: a pent roof of boards on two brackets
  for (let y = yT - 6; y < yT + 2; y++) for (let x = dx - 6; x < dx + dw + 6; x++) {
    const fy = y - yT + 6;
    put(x, y, P.Canopy, 'wood', fy === 0 ? 3 : fy >= 6 ? -3 : (x + fy) % 6 === 0 ? -1 : 1);
  }
  beam(dx - 3, yT + 2, dx - 1, yT + 10, 2); beam(dx + dw + 1, yT + 2, dx + dw - 1, yT + 10, 2);

  // ---- the verge: the thatch's thickness along the gable, rounded, dark underneath; shade under it on the wall
  for (let x = x0 - OV; x <= x1 + OV; x++) {
    const v = x <= xA ? (x - (x0 - OV)) / (xA - (x0 - OV)) : ((x1 + OV) - x) / ((x1 + OV) - xA);
    const yf = Math.round(front(v));
    // a thick roll, its straw ends hanging unevenly below
    const len = 9 + (hq(x >> 1, 1, 14) < 0.45 ? 1 : 0) + (hq(x, 2, 14) < 0.2 ? 1 : 0);
    for (let k = 0; k < len; k++) put(x, yf + k, P.Verge, 'thatch', k === 0 ? 2 : k < 3 ? 1 : k < 6 ? 0 : k < len - 2 ? -1 : -3);
    for (let k = len; k < len + 8; k++) { const yy = yf + k, i = yy * CW + x; if (yy < CH && (id[i] === P.Plaster || id[i] === P.Timber)) { const c = p.data.subarray(i * 4, i * 4 + 3); const kk = k < len + 4 ? 0.6 : 0.8; p.set(x, yy, [c[0] * kk, c[1] * kk, c[2] * kk * 1.05]); } }
  }
  // shade of the canopy on the door
  for (let y = yT + 2; y < yT + 8; y++) for (let x = dx; x < dx + dw; x++) { const i = (y * CW + x) * 4; p.set(x, y, [p.data[i] * 0.6, p.data[i + 1] * 0.6, p.data[i + 2] * 0.66]); }
  // the foot of the wall sits in the ground: a soft contact shade
  for (let x = x0; x <= x1; x++) for (const [yy, k] of [[yG - 1, 0.7], [yG - 2, 0.82]] as const) { const i = (yy * CW + x) * 4; if (p.data[i + 3]) p.set(x, yy, [p.data[i] * k, p.data[i + 1] * k, p.data[i + 2] * k]); }
  // B: warm light bounced from the ground into the lower shade
  if (style === 'b') for (let y = yG - 16; y < yG - 7; y++) for (let x = x0; x <= x1; x++) { const i = (y * CW + x) * 4; if (p.data[i + 3] && id[y * CW + x] === P.Plaster) p.set(x, y, [Math.min(255, p.data[i] + 10), Math.min(255, p.data[i + 1] + 5), p.data[i + 2]]); }

  // ---- outlines
  const ink = col('ink', -9);
  if (style === 'b') return p.outlined();
  const o = p.outlined(ink);
  if (style === 'c') {
    // ink lines between parts: the roof from the wall, timber from plaster, the openings from their frames
    for (let y = 1; y < CH - 1; y++) for (let x = 1; x < CW - 1; x++) {
      const a = id[y * CW + x], b = id[(y + 1) * CW + x], c = id[y * CW + x + 1];
      if (!a) continue;
      const pair = (q: number) => q && q !== a && !(q === P.Roof && a === P.Ridge) && !(a === P.Roof && q === P.Ridge);
      if (pair(b) || pair(c)) o.set(x + 1, y + 1, ink);
    }
  }
  return o;
}

mkdirSync(OUT, { recursive: true });
for (const s of ['a', 'b', 'c', 'm'] as Style[]) writeFileSync(`${OUT}/dum-${s}.png`, png(house(s)));
// anchor = the front-left ground corner of the wall (+1 for the outline); footprint of the walls in pixels
writeFileSync(`${OUT}/dum.json`, JSON.stringify({ variants: { a: 'dum-a.png', b: 'dum-b.png', c: 'dum-c.png' }, anchor: [x0 + 1, yG + 1], footprint: [x1 - x0 + 1, D], door: [106 + 13 - x0, 0] }, null, 1));
console.log('house variants written to', OUT);
