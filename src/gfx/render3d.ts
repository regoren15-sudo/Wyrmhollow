import { FORE, type Model, type Opening, type Roof, type Vol } from '../world/arch';
import { mulberry32 } from '../world/rng';
import { Pix, RGB } from './pixel';

/**
 * A tiny software rasteriser that turns a parametric building (world/arch.ts) into pixel art.
 *
 * Projection = the game camera: screen x = world x, screen y = world y - height (an oblique view
 * from the south, looking down). Faces turned away from that view are culled, the rest are
 * filled with a depth buffer. Every pixel knows its face and its (u, v) position on that face in
 * pixels, so planks, stones, tiles, windows and doors are drawn in the face's own plane and follow
 * the building's turn. Light comes from the top left (west, north, above) for every face.
 */

type V3 = [number, number, number];
type UV = [number, number];
type Surf = 'wall' | 'roof' | 'top';
interface Face { p: V3[]; uv: UV[]; surf: Surf; vol: number; face: number; slant: number; n: V3; light: number }

const LIGHT: V3 = (() => { const l: V3 = [-0.6, -0.45, 0.66]; const k = Math.hypot(...l); return [l[0] / k, l[1] / k, l[2] / k]; })();
const hh = (x: number, y: number, s = 0): number => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const dk = (c: RGB, f: number): RGB => [c[0] * f, c[1] * f, c[2] * f];
const lt = (c: RGB, d: number): RGB => [Math.min(255, c[0] + d), Math.min(255, c[1] + d), Math.min(255, c[2] + d * 0.8)];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ------------------------------------------------------------------ geometry
function wallQuad(faces: Face[], vol: number, face: number, a: [number, number], b: [number, number], z0: number, z1: number): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  faces.push({ p: [[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]], uv: [[0, 0], [len, 0], [len, z1 - z0], [0, z1 - z0]], surf: 'wall', vol, face, slant: 0, n: [0, 0, 0], light: 1 });
}

/** A gable end (or any wall triangle): bottom edge a-b at z0, apex over point c at z1. */
function wallTri(faces: Face[], vol: number, a: [number, number], b: [number, number], c: [number, number], z0: number, z1: number): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const uc = ((c[0] - a[0]) * (b[0] - a[0]) + (c[1] - a[1]) * (b[1] - a[1])) / len;
  faces.push({ p: [[a[0], a[1], z0], [b[0], b[1], z0], [c[0], c[1], z1]], uv: [[0, z0], [len, z0], [uc, z1]], surf: 'wall', vol, face: -1, slant: 0, n: [0, 0, 0], light: 1 });
}

/** A roof plane: points given with their (u along the eave, v up the slope). */
function roofFace(faces: Face[], vol: number, p: V3[], uv: UV[], slant: number): void {
  faces.push({ p, uv, surf: 'roof', vol, face: -1, slant, n: [0, 0, 0], light: 1 });
}

/** Build a roof in a canonical frame (ridge along x / low side south) and map it onto the volume. */
function roof(faces: Face[], vi: number, v: Vol, rf: Roof): void {
  const z = v.z + v.h, o = rf.over;
  // canonical dims and mapping to local coordinates
  let W = v.w, D = v.d;
  let map = (cx: number, cy: number): [number, number] => [v.x + cx, v.y + cy];
  const orient = rf.kind === 'shed' ? rf.axis : rf.axis === 1 ? 1 : 0;
  if (orient === 1) { W = v.d; D = v.w; map = (cx, cy) => [v.x + cy, v.y + v.d - cx]; }
  else if (orient === 2) map = (cx, cy) => [v.x + v.w - cx, v.y + v.d - cy];
  else if (orient === 3) { W = v.d; D = v.w; map = (cx, cy) => [v.x + v.w - cy, v.y + cx]; }
  const P = (cx: number, cy: number, zz: number): V3 => { const [x, y] = map(cx, cy); return [x, y, zz]; };
  if (rf.kind === 'flat' || rf.rise <= 0) {
    faces.push({ p: [P(0, 0, z), P(W, 0, z), P(W, D, z), P(0, D, z)], uv: [[0, 0], [W, 0], [W, D], [0, D]], surf: 'top', vol: vi, face: -1, slant: D, n: [0, 0, 0], light: 1 });
    return;
  }
  if (rf.kind === 'shed') {
    const zAt = (cy: number) => z + (rf.rise * (D - cy)) / D;
    const sl = Math.hypot(D + 2 * o, rf.rise * (D + 2 * o) / D);
    roofFace(faces, vi, [P(-o, D + o, zAt(D + o)), P(W + o, D + o, zAt(D + o)), P(W + o, -o, zAt(-o)), P(-o, -o, zAt(-o))], [[0, 0], [W + 2 * o, 0], [W + 2 * o, sl], [0, sl]], sl);
    if (v.round) return;
    const tri = (cx: number) => { const a = map(cx, 0), b = map(cx, D), c = map(cx, 0); wallTri(faces, vi, a, b, c, z, z + rf.rise); };
    tri(0); tri(W);
    const a = map(W, 0), b = map(0, 0);
    wallQuad(faces, vi, -1, a, b, z, z + rf.rise);
    return;
  }
  const half = D / 2;
  const zE = z - (rf.rise * o) / half, zR = z + rf.rise;
  const sl = Math.hypot(half + o, rf.rise + (rf.rise * o) / half);
  if (rf.kind === 'gable') {
    roofFace(faces, vi, [P(-o, D + o, zE), P(W + o, D + o, zE), P(W + o, half, zR), P(-o, half, zR)], [[0, 0], [W + 2 * o, 0], [W + 2 * o, sl], [0, sl]], sl);
    roofFace(faces, vi, [P(W + o, -o, zE), P(-o, -o, zE), P(-o, half, zR), P(W + o, half, zR)], [[0, 0], [W + 2 * o, 0], [W + 2 * o, sl], [0, sl]], sl);
    wallTri(faces, vi, map(0, 0), map(0, D), map(0, half), z, zR);
    wallTri(faces, vi, map(W, D), map(W, 0), map(W, half), z, zR);
    return;
  }
  // hip and pyramid: four planes meeting along a (possibly zero-length) ridge
  const r0 = Math.min(half, W / 2), r1 = Math.max(W - half, W / 2);
  roofFace(faces, vi, [P(-o, D + o, zE), P(W + o, D + o, zE), P(r1, half, zR), P(r0, half, zR)], [[0, 0], [W + 2 * o, 0], [r1 + o, sl], [r0 + o, sl]], sl);
  roofFace(faces, vi, [P(W + o, -o, zE), P(-o, -o, zE), P(r0, half, zR), P(r1, half, zR)], [[0, 0], [W + 2 * o, 0], [W - r0 + o, sl], [W - r1 + o, sl]], sl);
  const slE = Math.hypot(r0 + o, rf.rise + (rf.rise * o) / half);
  roofFace(faces, vi, [P(-o, -o, zE), P(-o, D + o, zE), P(r0, half, zR)], [[0, 0], [D + 2 * o, 0], [half + o, slE]], slE);
  roofFace(faces, vi, [P(W + o, D + o, zE), P(W + o, -o, zE), P(r1, half, zR)], [[0, 0], [D + 2 * o, 0], [half + o, slE]], slE);
}

function boxFaces(faces: Face[], vi: number, v: Vol): void {
  const { x, y, w, d } = v, z0 = v.z, z1 = v.z + v.h;
  wallQuad(faces, vi, 0, [x, y + d], [x + w, y + d], z0, z1);
  wallQuad(faces, vi, 1, [x + w, y + d], [x + w, y], z0, z1);
  wallQuad(faces, vi, 2, [x + w, y], [x, y], z0, z1);
  wallQuad(faces, vi, 3, [x, y], [x, y + d], z0, z1);
  if (v.roof) roof(faces, vi, v, v.roof);
  else faces.push({ p: [[x, y, z1], [x + w, y, z1], [x + w, y + d, z1], [x, y + d, z1]], uv: [[0, 0], [w, 0], [w, d], [0, d]], surf: 'top', vol: vi, face: -1, slant: d, n: [0, 0, 0], light: 1 });
}

function roundFaces(faces: Face[], vi: number, v: Vol): void {
  const N = v.round!, rad = v.w / 2, cx = v.x + rad, cy = v.y + rad, z0 = v.z, z1 = v.z + v.h;
  const pt = (k: number, r: number): [number, number] => { const a = (k / N) * Math.PI * 2; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; };
  const seg = (2 * Math.PI * rad) / N;
  for (let k = 0; k < N; k++) {
    const a = pt(k, rad), b = pt(k + 1, rad);
    faces.push({ p: [[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]], uv: [[k * seg, 0], [(k + 1) * seg, 0], [(k + 1) * seg, v.h], [k * seg, v.h]], surf: 'wall', vol: vi, face: 100, slant: 0, n: [0, 0, 0], light: 1 });
  }
  const rf = v.roof;
  if (rf && (rf.kind === 'cone' || rf.kind === 'pyramid')) {
    const o = rf.over, zE = z1 - (rf.rise * o) / rad, apex: V3 = [cx, cy, z1 + rf.rise];
    const sl = Math.hypot(rad + o, rf.rise + (rf.rise * o) / rad);
    for (let k = 0; k < N; k++) {
      const a = pt(k, rad + o), b = pt(k + 1, rad + o);
      roofFace(faces, vi, [[a[0], a[1], zE], [b[0], b[1], zE], apex], [[k * seg, 0], [(k + 1) * seg, 0], [(k + 0.5) * seg, sl]], sl);
    }
  } else {
    const ring: V3[] = [], uv: UV[] = [];
    for (let k = 0; k < N; k++) { const a = pt(k, rad); ring.push([a[0], a[1], z1]); uv.push([a[0] - v.x, a[1] - v.y]); }
    faces.push({ p: ring, uv, surf: 'top', vol: vi, face: -1, slant: v.d, n: [0, 0, 0], light: 1 });
  }
}

/** Merlons along the top edge of a wall or tower. */
function merlons(vols: Vol[], v: Vol): Vol[] {
  const out: Vol[] = [];
  const top = v.z + v.h;
  if (v.round) {
    const rad = v.w / 2, n = Math.max(6, Math.round((Math.PI * 2 * rad) / 7));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      out.push({ x: v.x + rad + Math.cos(a) * (rad - 2) - 2, y: v.y + rad + Math.sin(a) * (rad - 2) - 2, z: top, w: 4, d: 4, h: 5, wall: v.wall, tint: v.tint, roof: null, open: true });
    }
    return out;
  }
  for (let x = v.x; x + 4 <= v.x + v.w; x += 7) { out.push({ x, y: v.y + v.d - 3, z: top, w: 4, d: 3, h: 5, wall: v.wall, tint: v.tint, roof: null, open: true }); out.push({ x, y: v.y, z: top, w: 4, d: 3, h: 5, wall: v.wall, tint: v.tint, roof: null, open: true }); }
  for (let y = v.y + 4; y + 4 <= v.y + v.d - 3; y += 7) { out.push({ x: v.x, y, z: top, w: 3, d: 4, h: 5, wall: v.wall, tint: v.tint, roof: null, open: true }); out.push({ x: v.x + v.w - 3, y, z: top, w: 3, d: 4, h: 5, wall: v.wall, tint: v.tint, roof: null, open: true }); }
  void vols;
  return out;
}

// ------------------------------------------------------------------ materials
/**
 * Pattern sizes are given in face units (pixels on the wall); su/sv say how many face units one
 * screen pixel spans here. Joints are made at least one screen pixel wide and blocks at least a
 * few pixels long, so a wall turned away from us keeps crisp, readable courses instead of noise.
 */
function wallColor(v: Vol, u: number, vv: number, seed: number, wear: number, su: number, sv: number): RGB {
  const base = v.tint as RGB;
  const U = Math.floor(u), Vv = Math.floor(vv);
  const jw = Math.max(1, Math.ceil(su - 0.15)), jh = Math.max(1, Math.ceil(sv - 0.15));
  const blk = (n: number) => Math.max(n, Math.ceil(n * su * 0.8)); // block length in face units
  const mod = (a: number, n: number) => ((a % n) + n) % n;
  let c: RGB = base;
  switch (v.wall) {
    case 'plank': case 'painted': {
      const rh = Math.max(3, Math.ceil(3 * sv)), row = Math.floor(Vv / rh), ly = mod(Vv, rh);
      const len = blk(9 + Math.floor(hh(row, 1, seed) * 10)), shift = Math.floor(hh(row, 0, seed) * 17);
      const board = Math.floor((U + shift) / len), bx = mod(U + shift, len);
      c = dk(base, 0.93 + hh(board, row, seed + 3) * 0.1);
      if (ly < jh) c = dk(base, 0.72); else if (ly === rh - 1) c = lt(c, 8);
      if (bx < jw) c = dk(base, 0.8);
      if (v.wall === 'painted' && hh(U >> 2, Vv >> 2, seed + 9) < 0.03) c = mix(c, [150, 120, 96], 0.4);
      break;
    }
    case 'log': {
      const rh = Math.max(4, Math.ceil(4 * sv)), ly = mod(Vv, rh);
      c = ly === rh - 1 ? lt(base, 24) : ly < jh ? dk(base, 0.68) : dk(base, 0.94 + hh(Math.floor(Vv / rh), 2, seed) * 0.1);
      break;
    }
    case 'stone': case 'brick': case 'forge': {
      const brick = v.wall === 'brick';
      const rh = Math.max(brick ? 3 : 4, Math.ceil((brick ? 3 : 4) * sv));
      const row = Math.floor(Vv / rh), ly = mod(Vv, rh);
      const shift = Math.floor(hh(row, 7, seed) * 9), bw = blk(brick ? 6 : 5 + Math.floor(hh(row, 8, seed) * 4));
      const col = Math.floor((U + shift) / bw), lx = mod(U + shift, bw);
      c = dk(base, 0.9 + hh(col, row, seed + 1) * 0.16);
      if (ly < jh || lx < jw) c = dk(base, 0.7);
      else if (ly === rh - 1) c = lt(c, 12); // lit top edge of each stone
      if (v.wall === 'forge' && Vv >= v.h - 3) c = (U + Vv) % 3 ? [255, 150, 50] : [255, 220, 120];
      break;
    }
    case 'adobe': c = dk(base, 0.96 + hh(U >> 3, Vv >> 2, seed) * 0.06); break;
    case 'wood': c = mod(U, blk(3)) < jw ? dk(base, 0.78) : base; break;
    case 'canvas': c = base; break;
    default: { // timber frame: plaster between dark beams, the beams with a lit edge
      c = dk(base, 0.97 + hh(U >> 2, Vv >> 2, seed) * 0.04);
      const beam: RGB = [104, 70, 46], beamL: RGB = [140, 98, 64];
      const bay = blk(12 + Math.floor(hh(0, 0, seed) * 6)), bw2 = Math.max(2, jw + 1);
      const ub = mod(U, bay);
      const beamV = Vv <= 2 || Vv >= v.h - 2 || (v.h >= 40 && Math.abs(Vv - 21) <= 1);
      if (ub < bw2) c = ub === 0 ? beamL : beam;
      else if (beamV) c = Vv === v.h - 2 || Vv === 22 ? beamL : beam;
      else if (Math.floor(U / bay) % 3 === 1 && Math.abs((ub / bay) * 18 - ((Vv - 3) % 18)) < 1.2 * Math.max(1, su)) c = beam;
    }
  }
  // stone footing under wooden and plastered walls, damp low down
  if (Vv < 3 && v.wall !== 'stone' && v.wall !== 'brick' && v.wall !== 'log' && v.wall !== 'wood' && v.wall !== 'canvas') c = Vv === 2 ? [176, 172, 176] : [146, 142, 150];
  if (Vv < 3 + wear * 3 && v.wall !== 'canvas') c = dk(c, 0.84 + (Vv / 8) * 0.16);
  return c;
}

function roofColor(rf: Roof, u: number, v: number, slant: number, seed: number, wear: number, snow: boolean, su: number, sv: number): RGB {
  const base = rf.tint as RGB;
  const U = Math.floor(u), V = Math.floor(v);
  const t = Math.max(0, Math.min(1, v / Math.max(1, slant)));
  const mod = (a: number, n: number) => ((a % n) + n) % n;
  const jw = Math.max(1, Math.ceil(su - 0.15)), jh = Math.max(1, Math.ceil(sv - 0.15));
  // courses at least 3 screen pixels apart, however steeply the slope is seen
  const course = (n: number) => Math.max(n, Math.ceil(3 * sv));
  const across = (n: number) => Math.max(n, Math.ceil(n * su * 0.8));
  let c = mix(dk(base, 0.9), lt(base, 16), t); // lighter towards the ridge
  switch (rf.mat) {
    case 'tile': {
      const rh = course(4), row = Math.floor(V / rh), tw = across(4), off = row % 2 ? Math.floor(tw / 2) : 0, ly = mod(V, rh);
      c = dk(c, 0.95 + hh(Math.floor((U + off) / tw), row, seed) * 0.08);
      if (ly < jh) c = dk(c, 0.72); else if (mod(U + off, tw) < jw) c = dk(c, 0.86); else if (ly === rh - 1) c = lt(c, 14);
      break;
    }
    case 'slate': case 'lead': {
      const rh = course(3), row = Math.floor(V / rh), off = Math.floor(hh(row, 0, seed) * 6), w = across(5 + Math.floor(hh(row, 1, seed) * 3));
      c = dk(c, 0.92 + hh(Math.floor((U + off) / w), row, seed + 2) * 0.12);
      if (mod(V, rh) < jh) c = dk(c, 0.74); else if (mod(U + off, w) < jw) c = dk(c, 0.86);
      break;
    }
    case 'shingle': case 'moss': {
      const rh = course(3), row = Math.floor(V / rh), off = Math.floor(hh(row, 2, seed) * 7), w = across(3 + Math.floor(hh(Math.floor((U + off) / 4), row, seed + 3) * 3));
      c = dk(c, 0.9 + hh(Math.floor((U + off) / w), row, seed + 4) * 0.16);
      if (mod(V, rh) < jh) c = dk(c, 0.72); else if (mod(U + off, w) < jw) c = dk(c, 0.86);
      if (rf.mat === 'moss' && hh(U >> 1, V >> 1, seed + 5) < 0.08) c = [96, 126, 74];
      break;
    }
    case 'thatch': {
      const sw = across(2);
      const streak = hh(Math.floor(U / sw), Math.floor(V / course(3)), seed + 6);
      if (streak < 0.16) c = dk(c, 0.84); else if (streak > 0.86) c = lt(c, 14);
      if (V < 2 * jh) c = dk(c, 0.78); // thick eave
      break;
    }
    case 'canvas': c = rf.stripe ? (Math.floor(U / across(4)) % 2 ? (rf.stripe as RGB) : [240, 234, 220]) : (hh(Math.floor(U / across(3)), 0, seed) < 0.2 ? dk(base, 0.9) : base); if (V < jh) c = dk(c, 0.8); break;
    default: c = hh(U >> 2, V >> 2, seed) < 0.08 ? dk(base, 0.94) : base;
  }
  if (rf.mat !== 'canvas' && rf.mat !== 'flat') {
    if (V >= Math.floor(slant) - Math.max(1, Math.ceil(sv))) c = lt(base, 38); // ridge cap
    if (V < Math.max(1, Math.ceil(sv))) c = lt(base, 24); // the edge of the overhang catches the light
    // weathering: moss near the eave, a slipped tile here and there
    if (t < 0.4 && hh(U >> 1, V >> 1, seed + 8) < wear * 0.12) c = mix(c, [96, 126, 70], 0.6);
    if (hh(U >> 1, V >> 1, seed + 9) < wear * 0.006) c = [52, 40, 40];
  }
  if (snow && t > 0.25 && rf.mat !== 'canvas') c = hh(U, V, seed + 10) < 0.15 ? [200, 214, 236] : [240, 246, 252];
  return c;
}

function topColor(v: Vol, u: number, vv: number, seed: number): RGB {
  if (v.roof?.kind === 'flat') { const b = v.roof.tint as RGB; return hh(Math.floor(u) >> 1, Math.floor(vv) >> 1, seed) < 0.12 ? dk(b, 0.9) : b; }
  if (v.chimney) return [40, 36, 40];
  const b = lt(v.tint as RGB, 16);
  return (Math.floor(u) + Math.floor(vv)) % 7 === 0 ? dk(b, 0.9) : b;
}

/** Colour of an opening at (u, v) inside its rectangle, or null if (u, v) is outside it. */
function openingColor(o: Opening, u: number, v: number): RGB | null | 'shutter' | 'sill' | 'flowers' {
  const lu = Math.floor(u - o.u), lv = Math.floor(v - o.v);
  const inside = lu >= 0 && lu < o.w && lv >= 0 && lv < o.h;
  if (!inside) {
    if (o.kind === 'window') {
      if (lv >= 0 && lv < o.h && o.shutter && ((lu >= -3 && lu < -1) || (lu >= o.w + 1 && lu < o.w + 3))) return 'shutter';
      if (lu >= -1 && lu <= o.w && lv >= -2 && lv < 0) return o.flowers && lv === -1 ? 'flowers' : 'sill';
    }
    return null;
  }
  const edge = lu === 0 || lu === o.w - 1 || lv === o.h - 1 || (lv === 0 && o.kind !== 'door' && o.kind !== 'gate' && o.kind !== 'arch' && o.kind !== 'bigdoor' && o.kind !== 'stall');
  const frame: RGB = [70, 48, 34];
  switch (o.kind) {
    case 'window': {
      if (edge) return lu === 0 || lv === o.h - 1 ? [128, 94, 64] : frame;
      if (lu === Math.floor(o.w / 2) || lv === Math.floor(o.h / 2)) return frame;
      return lu + lv < 3 ? [220, 236, 250] : lv < 2 ? [70, 100, 146] : [108, 150, 196];
    }
    case 'door': {
      if (edge) return [64, 42, 30];
      if (lu === o.w - 3 && lv === Math.floor(o.h / 2)) return [240, 200, 90];
      return lu % 3 === 2 ? [96, 62, 40] : [128, 82, 50];
    }
    case 'bigdoor': {
      if (edge || lu === Math.floor(o.w / 2)) return [236, 230, 220];
      const half = o.w / 2, x = lu % half;
      if (Math.abs(x - (lv * half) / o.h) < 1 || Math.abs(half - x - (lv * half) / o.h) < 1) return [236, 230, 220];
      return [120, 60, 46];
    }
    case 'gate': case 'arch': {
      const cx = o.w / 2, top = o.h - Math.max(0, Math.round(Math.sqrt(Math.max(0, cx * cx - (lu + 0.5 - cx) ** 2)) * 0.8));
      if (lv >= o.h - (cx - Math.sqrt(Math.max(0, cx * cx - (lu + 0.5 - cx) ** 2)))) return null;
      void top;
      if (o.kind === 'gate') return lu % 3 === 1 || lv % 4 === 0 ? [60, 56, 64] : [20, 16, 22];
      return lu === 0 || lu === o.w - 1 ? [64, 42, 30] : lu % 3 === 2 ? [96, 62, 40] : [128, 82, 50];
    }
    case 'loft': return lv < 3 ? [214, 180, 90] : [40, 30, 30];
    case 'flap': { const g = (o.colors?.[0] ?? [60, 40, 36]) as RGB; return lv < 1 ? g : mix([40, 26, 24], g, 0.5); }
    case 'stall': return lv < 8 ? (lu % 5 === 0 || lv === 7 ? [100, 66, 40] : [140, 96, 58]) : edge ? [64, 42, 30] : [40, 30, 28];
    case 'shop': {
      if (edge || lu === Math.floor(o.w / 2)) return frame;
      const shelf = lv === 2 || lv === 7;
      if (shelf) return [96, 66, 44];
      const cols = (o.colors ?? [[200, 160, 90]]) as RGB[];
      if ((lv === 3 || lv === 4 || lv === 8) && (lu % 3) !== 0) return cols[(lu * 7 + lv) % cols.length];
      return lv > 9 ? [130, 166, 200] : [48, 44, 52];
    }
    case 'sign': {
      if (lv === o.h - 1) return [110, 72, 44]; // bracket
      if (lv === o.h - 2) return lu === 1 || lu === o.w - 2 ? [60, 56, 60] : null;
      if (lv < 1 || lu === 0 || lu === o.w - 1) return [110, 72, 44];
      const ic = (o.colors?.[0] ?? [200, 160, 90]) as RGB;
      return lu >= 2 && lu <= o.w - 3 && lv >= 2 && lv <= o.h - 4 ? ic : [176, 128, 78];
    }
    case 'rose': {
      const r = o.w / 2, d = Math.hypot(lu + 0.5 - r, lv + 0.5 - r);
      if (d > r) return null;
      if (d > r - 1.2) return frame;
      const cols = (o.colors ?? [[200, 60, 80]]) as RGB[];
      return cols[Math.floor((Math.atan2(lv - r, lu - r) + Math.PI) / (Math.PI / 3)) % cols.length];
    }
    case 'slit': return lu === 0 || lu === o.w - 1 ? null : [24, 20, 28];
  }
  return null;
}

// ------------------------------------------------------------------ render
export interface Rendered { pix: Pix; windows: [number, number, number, number][]; chimneys: [number, number][] }

export function renderModel(m: Model): Rendered {
  const vols = m.vols.slice();
  for (const v of m.vols) if (v.crenel) vols.push(...merlons(vols, v));
  const faces: Face[] = [];
  vols.forEach((v, i) => (v.round ? roundFaces(faces, i, v) : boxFaces(faces, i, v)));
  // turn into the box's frame
  const ca = Math.cos(m.angle), sa = Math.sin(m.angle);
  // turned model space (true proportions): lighting, culling and depth are worked out here
  const rotP = (p: V3): V3 => { const x = p[0] - m.lc[0], y = p[1] - m.lc[1]; return [x * ca - y * sa, x * sa + y * ca, p[2]]; };
  // screen: ground depth foreshortened by FORE, heights at full length
  const tr = (p: V3): V3 => { const q = rotP(p); return [q[0] + m.bc[0], q[1] * FORE + m.bc[1], q[2]]; };
  for (const f of faces) {
    const pr = f.p.map(rotP);
    const a = pr[0], b = pr[1], c = pr[2];
    const e1: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const k = Math.hypot(...n) || 1; n = [n[0] / k, n[1] / k, n[2] / k];
    if (f.surf !== 'wall') { if (n[2] < 0) n = [-n[0], -n[1], -n[2]]; }
    else {
      // outward: away from the volume's centre
      const v = vols[f.vol];
      const [vcx, vcy] = rotP([v.x + v.w / 2, v.y + v.d / 2, 0]);
      const mx = pr.reduce((s, p) => s + p[0], 0) / pr.length, my = pr.reduce((s, p) => s + p[1], 0) / pr.length;
      if (n[0] * (mx - vcx) + n[1] * (my - vcy) < 0) n = [-n[0], -n[1], -n[2]];
    }
    f.n = n;
    f.p = f.p.map(tr);
    const lam = n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2];
    f.light = Math.round((0.74 + 0.4 * Math.max(0, lam)) / 0.04) * 0.04;
  }
  const visible = faces.filter((f) => f.n[1] * FORE + f.n[2] > 0.02);
  // sprite frame: the tile box sits at the bottom, roofs and towers rise above it
  let minX = 0, maxX = m.tw * 16, minY = 0;
  for (const f of visible) for (const p of f.p) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1] - p[2]); }
  const pad = Math.ceil(Math.max(-minX, maxX - m.tw * 16)) + 1;
  const top = Math.ceil(-minY) + 1;
  const W = m.tw * 16 + pad * 2, H = m.th * 16 + top;
  const ox = pad, oy = top;
  const zb = new Float32Array(W * H).fill(-1e9), fid = new Int32Array(W * H).fill(-1);
  const col = new Float32Array(W * H * 3);
  const winBox = new Map<number, [number, number, number, number]>();
  const opens = m.open.map((o, k) => ({ o, k }));
  const seed = m.seed;
  // rasterise
  visible.forEach((f, fi) => {
    const v = vols[f.vol];
    const S = f.p.map((p) => [p[0] + ox, p[1] - p[2] + oy, p[1] + p[2]] as V3);
    const myOpen = f.surf === 'wall' ? opens.filter(({ o }) => o.vol === f.vol && (v.round ? f.face === 100 : o.face === f.face)) : [];
    for (let t = 1; t + 1 < S.length; t++) {
      const A = S[0], B = S[t], C = S[t + 1];
      const ua = f.uv[0], ub = f.uv[t], uc = f.uv[t + 1];
      const den = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
      if (Math.abs(den) < 1e-6) continue;
      // how many face units one screen pixel spans on this triangle
      const l1x = (B[1] - C[1]) / den, l1y = (C[0] - B[0]) / den, l2x = (C[1] - A[1]) / den, l2y = (A[0] - C[0]) / den;
      const dux = ua[0] * l1x + ub[0] * l2x - uc[0] * (l1x + l2x), duy = ua[0] * l1y + ub[0] * l2y - uc[0] * (l1y + l2y);
      const dvx = ua[1] * l1x + ub[1] * l2x - uc[1] * (l1x + l2x), dvy = ua[1] * l1y + ub[1] * l2y - uc[1] * (l1y + l2y);
      const su = Math.max(Math.abs(dux), Math.abs(duy)), sv = Math.max(Math.abs(dvx), Math.abs(dvy));
      const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
      const y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const px = x + 0.5, py = y + 0.5;
          const l1 = ((B[1] - C[1]) * (px - C[0]) + (C[0] - B[0]) * (py - C[1])) / den;
          const l2 = ((C[1] - A[1]) * (px - C[0]) + (A[0] - C[0]) * (py - C[1])) / den;
          const l3 = 1 - l1 - l2;
          if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
          const depth = l1 * A[2] + l2 * B[2] + l3 * C[2];
          const i = y * W + x;
          if (depth <= zb[i]) continue;
          const u = l1 * ua[0] + l2 * ub[0] + l3 * uc[0], vv = l1 * ua[1] + l2 * ub[1] + l3 * uc[1];
          let c: RGB;
          let light = f.light;
          if (f.surf === 'roof') c = roofColor(v.roof!, u, vv, f.slant, seed + f.vol * 31, m.wear, m.snow, su, sv);
          else if (f.surf === 'top') c = topColor(v, u, vv, seed);
          else {
            c = wallColor(v, u, vv, seed + f.vol * 17, m.wear, su, sv);
            for (const { o, k } of myOpen) {
              let ou = u;
              if (v.round) { const rad = v.w / 2, perim = 2 * Math.PI * rad; ou = u - (((o.face % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) * rad + o.w / 2; if (ou < -perim / 2) ou += perim; }
              const oc = openingColor(o, ou, vv);
              if (oc === null) continue;
              if (oc === 'shutter') c = (o.shutter ?? [90, 70, 50]) as RGB;
              else if (oc === 'sill') c = [176, 170, 160];
              else if (oc === 'flowers') c = (Math.floor(ou) % 2 ? [240, 90, 110] : [88, 141, 80]) as RGB;
              else {
                c = oc;
                if (o.kind === 'window' || o.kind === 'shop' || o.kind === 'rose') {
                  const b = winBox.get(k) ?? [x, y, x, y];
                  winBox.set(k, [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]);
                }
                if (o.kind === 'slit' || o.kind === 'gate') light = 1;
              }
              break;
            }
          }
          zb[i] = depth; fid[i] = fi;
          // sunlit faces a touch warm, faces in shade a touch cool
          const warm = Math.max(0, Math.min(1, (light - 0.82) / 0.3));
          col[i * 3] = c[0] * light * (0.95 + warm * 0.08); col[i * 3 + 1] = c[1] * light * (0.98 + warm * 0.02); col[i * 3 + 2] = c[2] * light * (1.07 - warm * 0.1);
        }
    }
  });
  // creases and eave shadows: where faces meet, the darker one gets a dark seam;
  // a wall right under a roof edge lies in its shadow
  const pix = new Pix(W, H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x, f = fid[i];
      if (f < 0) continue;
      let k = 1, add = 0;
      const F = visible[f];
      const fr = x + 1 < W ? fid[i + 1] : -1, fd = y + 1 < H ? fid[i + W] : -1;
      const fl = x > 0 ? fid[i - 1] : -1, fu = y > 0 ? fid[i - W] : -1;
      // a fold: dark seam on the darker face, a thin catch-light on the brighter face's edge
      if ((fr >= 0 && fr !== f && visible[fr].light > F.light + 0.04) || (fd >= 0 && fd !== f && visible[fd].light > F.light + 0.04)) k = 0.8;
      else if ((fl >= 0 && fl !== f && visible[fl].light + 0.04 < F.light) || (fr >= 0 && fr !== f && visible[fr].light + 0.04 < F.light && F.surf === 'wall')) add = 16;
      // roof overhang: its lower edge lit, the wall beneath it in shadow
      if (F.surf === 'roof' && fd >= 0 && visible[fd].surf === 'wall') add = 22;
      if (F.surf === 'wall') for (let s2 = 1; s2 <= 2; s2++) { const fu2 = y - s2 >= 0 ? fid[i - s2 * W] : -1; if (fu2 >= 0 && visible[fu2].surf === 'roof') { k *= s2 === 1 ? 0.66 : 0.84; break; } }
      void fu;
      pix.set(x, y, [Math.min(255, col[i * 3] * k + add), Math.min(255, col[i * 3 + 1] * k + add), Math.min(255, col[i * 3 + 2] * k + add * 0.8)]);
    }
  // where the smoke comes out
  const chimneys: [number, number][] = [];
  vols.forEach((v) => { if (v.chimney) { const p = tr([v.x + v.w / 2, v.y + v.d / 2, v.z + v.h]); chimneys.push([Math.round(p[0] + ox), Math.round(p[1] - p[2] + oy) - 1]); } });
  const windows = [...winBox.values()].filter((b) => (b[2] - b[0] + 1) * (b[3] - b[1] + 1) >= 6).map((b) => [b[0], b[1], b[2] - b[0] + 1, b[3] - b[1] + 1] as [number, number, number, number]);
  void mulberry32;
  return { pix, windows, chimneys };
}

// ------------------------------------------------------------------ ground shadows
export interface GroundShade { x0: number; y0: number; w: number; h: number; data: Uint8Array }

function hull(pts: [number, number][]): [number, number][] {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], up: [number, number][] = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

function inPoly(poly: [number, number][], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

function segDist(px: number, py: number, a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2));
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
}

/**
 * The shade a model throws on the ground, computed from its 3D shape: every volume's outline cast
 * along the sun (kx, ky ground px per px of height), plus contact darkening hugging the real
 * footprint and a soft occlusion ring. Coordinates are ground pixels in the model's tile box.
 * Levels: 1 occlusion, 2 soft shadow, 3 shadow, 4 contact.
 */
export function groundShadow(m: Model, kx: number, ky: number, soft: boolean): GroundShade {
  const ca = Math.cos(m.angle), sa = Math.sin(m.angle);
  const tr = (x: number, y: number): [number, number] => { const a = x - m.lc[0], b = y - m.lc[1]; return [a * ca - b * sa + m.bc[0], (a * sa + b * ca) * FORE + m.bc[1]]; };
  const casts: [number, number][][] = [], bases: [number, number][][] = [];
  for (const v of m.vols) {
    if (v.chimney) continue;
    const corners: [number, number][] = v.round
      ? Array.from({ length: 8 }, (_, k) => [v.x + v.w / 2 + Math.cos((k / 8) * Math.PI * 2) * v.w / 2, v.y + v.d / 2 + Math.sin((k / 8) * Math.PI * 2) * v.d / 2])
      : [[v.x, v.y], [v.x + v.w, v.y], [v.x + v.w, v.y + v.d], [v.x, v.y + v.d]];
    const top = v.z + v.h;
    const pts3: [number, number, number][] = [];
    for (const [x, y] of corners) { pts3.push([x, y, v.z], [x, y, top]); }
    const rf = v.roof;
    if (rf && rf.rise > 0) {
      const zr = top + rf.rise;
      if (rf.kind === 'cone' || rf.kind === 'pyramid') pts3.push([v.x + v.w / 2, v.y + v.d / 2, zr]);
      else if (rf.kind === 'shed') {
        const hi: [number, number][] = rf.axis === 0 ? [[v.x, v.y], [v.x + v.w, v.y]] : rf.axis === 1 ? [[v.x, v.y], [v.x, v.y + v.d]] : rf.axis === 2 ? [[v.x, v.y + v.d], [v.x + v.w, v.y + v.d]] : [[v.x + v.w, v.y], [v.x + v.w, v.y + v.d]];
        for (const [x, y] of hi) pts3.push([x, y, zr]);
      } else if (rf.axis === 0) pts3.push([v.x, v.y + v.d / 2, zr], [v.x + v.w, v.y + v.d / 2, zr]);
      else pts3.push([v.x + v.w / 2, v.y, zr], [v.x + v.w / 2, v.y + v.d, zr]);
    }
    casts.push(hull(pts3.map(([x, y, z]) => { const [gx, gy] = tr(x, y); return [gx + kx * z, gy + ky * z]; })));
    if (!v.open && v.z === 0) bases.push(corners.map(([x, y]) => tr(x, y)));
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of [...casts, ...bases]) for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  x0 = Math.floor(x0) - 6; y0 = Math.floor(y0) - 6; x1 = Math.ceil(x1) + 6; y1 = Math.ceil(y1) + 6;
  const w = x1 - x0, h = y1 - y0, data = new Uint8Array(w * h);
  const lvl = soft ? 2 : 3;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const px = x0 + x + 0.5, py = y0 + y + 0.5;
      if (bases.some((b) => inPoly(b, px, py))) continue; // under the building itself
      let d = Infinity;
      for (const b of bases) for (let k = 0; k < b.length; k++) d = Math.min(d, segDist(px, py, b[k], b[(k + 1) % b.length]));
      let v = 0;
      if (d <= 1.5) v = 4;
      else if (casts.some((c) => inPoly(c, px, py))) v = lvl;
      else if (d <= 5 && ((x0 + x + y0 + y) & 1 || d <= 3)) v = 1;
      data[y * w + x] = v;
    }
  return { x0, y0, w, h, data };
}

const shadeCache = new WeakMap<Model, Map<string, GroundShade>>();
/** groundShadow, remembered per model and sun. */
export function groundShadowCached(m: Model, kx: number, ky: number, soft: boolean): GroundShade {
  let c = shadeCache.get(m);
  if (!c) { c = new Map(); shadeCache.set(m, c); }
  const k = `${kx},${ky},${soft}`;
  let g = c.get(k);
  if (!g) { g = groundShadow(m, kx, ky, soft); c.set(k, g); }
  return g;
}

/**
 * For each column of the tile box (box x in px, from x0), the screen y of the back edge of the
 * building's footprint: things standing behind that line are hidden by the building, things in
 * front of it are drawn over it. Columns the footprint does not reach copy their neighbour.
 */
export function backEdge(m: Model, x0: number, x1: number): Int16Array {
  const ca = Math.cos(m.angle), sa = Math.sin(m.angle);
  const tr = (x: number, y: number): [number, number] => { const a = x - m.lc[0], b = y - m.lc[1]; return [a * ca - b * sa + m.bc[0], (a * sa + b * ca) * FORE + m.bc[1]]; };
  const bases = m.vols.filter((v) => !v.open && v.z === 0).map((v) => [[v.x, v.y], [v.x + v.w, v.y], [v.x + v.w, v.y + v.d], [v.x, v.y + v.d]].map(([x, y]) => tr(x, y)));
  const out = new Int16Array(x1 - x0).fill(-32768);
  for (let k = 0; k < out.length; k++) {
    const x = x0 + k + 0.5;
    let best = Infinity;
    for (const poly of bases)
      for (let i = 0; i < poly.length; i++) {
        const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
        if ((ax <= x) === (bx <= x)) continue;
        const y = ay + ((x - ax) / (bx - ax)) * (by - ay);
        if (y < best) best = y;
      }
    if (best < Infinity) out[k] = Math.round(best);
  }
  // fill gaps from the nearest column that has a value
  let last = -32768;
  for (let k = 0; k < out.length; k++) { if (out[k] !== -32768) last = out[k]; else if (last !== -32768) out[k] = last; }
  last = -32768;
  for (let k = out.length - 1; k >= 0; k--) { if (out[k] !== -32768) last = out[k]; else out[k] = last === -32768 ? m.th * 16 : last; }
  return out;
}
