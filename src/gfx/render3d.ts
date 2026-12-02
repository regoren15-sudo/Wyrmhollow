import { FORE, type Model, type Opening, type Roof, type Vol } from '../world/arch';
import { Pix, RGB } from './pixel';
import { palRamp } from './hd/palette';
import { BASE, Ramp, STAMP, SW, Stamp, Swatch, at, doorArt, ramp, stampAt, swatchFor, windowArt } from './materials';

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

const LIGHT_HD: V3 = (() => { const l: V3 = [-0.62, -0.28, 0.73]; const k = Math.hypot(...l); return [l[0] / k, l[1] / k, l[2] / k]; })();
const LIGHT: V3 = (() => { const l: V3 = [-0.66, 0.05, 0.75]; const k = Math.hypot(...l); return [l[0] / k, l[1] / k, l[2] / k]; })();
const hh = (x: number, y: number, s = 0): number => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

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
/** A sampled surface pixel: which ramp, and which step of it (4 = base). */
interface Smp { r: Ramp; i: number }
const S = (base: RGB, i = 4): Smp => ({ r: DET > 1 ? palRamp(base) : ramp(base), i });
/** Smooth value noise over a face (face units), for weathering in broad patches rather than per pixel. */
function vn(u: number, v: number, seed: number): number {
  const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0, a = fx * fx * (3 - 2 * fx), b = fy * fy * (3 - 2 * fy);
  return hh(x0, y0, seed) * (1 - a) * (1 - b) + hh(x0 + 1, y0, seed) * a * (1 - b) + hh(x0, y0 + 1, seed) * (1 - a) * b + hh(x0 + 1, y0 + 1, seed) * a * b;
}

/**
 * Swatches are laid in face units; on a face turned away from us one screen pixel spans su face
 * units, so the swatch is stretched by that much: joints never shrink below a pixel.
 */
const fit = (q: number, s: number) => q / Math.max(1, s * 0.85);
/** Art scale of the render in progress (1: classic 16 px tiles). Samplers read swatches at this detail. */
let DET = 1;
/** A swatch looked up at the current art scale (finer, bevelled variant when DET > 1). */
const atD = (sw: Swatch, u: number, v: number) => (DET === 1 ? at(sw, u, v) : at(swatchFor(sw, DET), u * DET, v * DET));

function timberBeam(U: number, V: number, h: number, bay: number): boolean {
  const ub = ((U % bay) + bay) % bay;
  if (ub < 2) return true; // posts
  if (V <= 3 || V >= h - 2 || (h >= 34 && Math.abs(V - 18) <= 1)) return true; // sill, head and floor rails
  // braces in every third bay
  if (Math.floor(U / bay) % 3 === 1 && V > 3 && V < Math.min(h - 2, 18)) return Math.abs(ub - ((V - 3) * (bay - 2)) / 14) < 1.1;
  return false;
}

function wallSample(v: Vol, u: number, vv: number, seed: number, wear: number, su: number, sv: number): Smp {
  const base = v.tint as RGB;
  const fu = fit(u, su), fv = fit(vv, sv);
  const U = Math.floor(fu), Vr = Math.floor(vv);
  let out: Smp;
  switch (v.wall) {
    case 'plank': case 'painted': out = S(base, 4 + atD(SW.plank, fu + (seed % 7), fv)); break;
    case 'log': out = S(base, 4 + atD(SW.log, fu + (seed % 5), fv)); break;
    case 'stone': case 'forge': out = S(base, 4 + atD(SW.stone, fu + (seed % 9), fv)); if (v.wall === 'forge' && Vr >= v.h - 3) out = S([250, 150, 60], 4 + ((U + Vr) % 3 ? 0 : 2)); break;
    case 'brick': out = S(base, 4 + atD(SW.brick, fu + (seed % 6), fv)); break;
    case 'adobe': out = S(base, 4 + atD(SW.adobe, fu, fv)); break;
    case 'wood': out = S(base, 4 + atD(SW.wood, fu, fv)); break;
    case 'canvas': out = S(base, 4 + atD(SW.canvas, fu, fv)); break;
    case 'barrel': out = S(base, 4 + atD(SW.barrel, fu, fv * 0.75)); break;
    case 'stripes': out = Math.floor(Vr / 8) % 2 ? S([214, 70, 62], 4 + atD(SW.plaster, fu, fv)) : S([238, 232, 220], 4 + atD(SW.plaster, fu, fv)); break;
    case 'glass': out = S([250, 220, 120], 5); break;
    default: {
      // timber frame: lime plaster between protruding oak beams
      const bay = Math.max(12, Math.round(14 * Math.max(1, su * 0.85)));
      if (timberBeam(U, Vr, v.h, bay)) { const edge = timberBeam(U - 1, Vr, v.h, bay) ? 0 : 1; out = S(BASE.beam, 4 + edge); }
      else {
        out = S(base, 4 + atD(SW.plaster, fu, fv));
        // the beam stands proud of the plaster: a step of shade beside and under it
        if (timberBeam(U - 1, Vr, v.h, bay) || timberBeam(U, Vr + 1, v.h, bay)) out.i -= 1;
      }
    }
  }
  // stone footing under plastered and boarded walls
  if (Vr < 3 && (v.wall === 'timber' || v.wall === 'plank' || v.wall === 'painted' || v.wall === 'adobe') && (DET === 1 || (v.z === 0 && v.h > 6))) out = S(BASE.footing, 4 + atD(SW.stone, fu, Vr + 1));
  if (DET > 1 && v.wall !== 'canvas' && v.wall !== 'glass') {
    // plaster fallen off in places, the rubble under it showing
    if (v.wall === 'timber' && out.r !== S(BASE.beam).r && vn(u / 6, vv / 5, seed + 31) > 0.83 && Vr > 4) out = S(BASE.footing, 3 + atD(SW.stone, fu * 1.3, fv * 1.3));
    // splash and damp at the foot, higher in some places than others
    if (vv < 2 + vn(u / 4, 0, seed + 33) * 3.5) out.i -= 1;
    return out;
  }
  // weathering: damp at the foot, a few darker patches
  if (v.wall !== 'canvas' && v.wall !== 'glass') {
    if (Vr < 2) out.i -= 1;
    if (DET === 1 && hh(Math.floor(fu / 5), Math.floor(fv / 4), seed + 19) < wear * 0.12) out.i -= 1;
  }
  return out;
}

function roofSample(rf: Roof, u: number, v: number, slant: number, seed: number, wear: number, snow: boolean, su: number, sv: number): Smp {
  const base = rf.tint as RGB;
  let fu = fit(u, su), fv = fit(v, sv);
  const V = Math.floor(v);
  if (DET > 1 && rf.mat !== 'canvas') {
    // every roof laid by its own hand: shifted, and its courses gently wavering
    fu += (seed % 17) * 3.3 + Math.sin(v * 0.33 + seed) * 0.35;
    fv += (seed % 11) * 1.7 + Math.sin(u * 0.047 + seed) * 0.6;
  }
  const t = Math.max(0, Math.min(1, v / Math.max(1, slant)));
  const lip = Math.max(1, Math.ceil(sv));
  let out: Smp;
  switch (rf.mat) {
    case 'tile': out = S(base, 4 + atD(SW.terracotta, fu, fv)); break;
    case 'slate': case 'lead': out = S(base, 4 + atD(SW.slate, fu + (seed % 5), fv)); break;
    case 'shingle': out = S(base, 4 + atD(SW.shingle, fu + (seed % 7), fv)); break;
    case 'moss': out = S(base, 4 + atD(SW.shingle, fu + (seed % 7), fv)); if (hh(Math.floor(fu / 3), Math.floor(fv / 3), seed + 5) < 0.16) out = S(BASE.moss, out.i); break;
    case 'thatch': out = S(base, 4 + atD(SW.thatch, fu, fv)); if (V < 2 * lip) out.i -= 1; break;
    case 'canvas': out = rf.stripe ? S(Math.floor(fu / 4) % 2 ? (rf.stripe as RGB) : [240, 234, 220], 4) : S(base, 4 + atD(SW.canvas, fu, fv)); break;
    default: out = S(base, 4 + atD(SW.plaster, fu, fv));
  }
  if (DET > 1 && rf.mat !== 'canvas' && rf.mat !== 'flat') {
    // finer art: a thick lit eave with a dark underside, a ridge roll, broad weathered patches, moss in clumps
    const pv = v * DET, top = slant * DET - pv;
    const thick = rf.mat === 'thatch' ? 5 : 3;
    if (pv < 1) out.i -= 2;
    else if (pv < thick) out.i += pv < thick - 1 ? 2 : 1;
    else if (top < 3) out.i += 2;
    else if (top < (rf.mat === 'thatch' ? 6 : 4)) out.i -= 1;
    else {
      // weathering kept to the material's own scale: a few darker courses near the eave, moss in small clumps on wood
      if (t < 0.25 && vn(u / 5, 0, seed + 3) > 0.7) out.i -= 1;
      if (t < 0.3 && (rf.mat === 'shingle' || rf.mat === 'tile') && vn(u / 1.6, v / 1.2, seed + 9) > 0.9 - wear * 0.03) out = S(BASE.moss, out.i - 1);
    }
    if (snow && t > 0.2) out = S([236, 242, 250], 4 + Math.min(1, atD(SW.slate, fu, fv)));
    return out;
  }
  if (rf.mat !== 'canvas' && rf.mat !== 'flat') {
    if (V >= Math.floor(slant) - lip) out = S(rf.mat === 'thatch' ? base : rf.mat === 'tile' ? base : [Math.min(255, base[0] * 0.9 + 20), Math.min(255, base[1] * 0.9 + 18), Math.min(255, base[2] * 0.9 + 16)], 5); // ridge cap
    else if (V < lip) out.i += 1; // the lit lip of the overhang
    // moss creeping up from the eave on old roofs
    if (t < 0.35 && rf.mat !== 'slate' && hh(Math.floor(fu / 3), Math.floor(fv / 2), seed + 8) < wear * 0.08) out = S(BASE.moss, out.i);
  }
  if (snow && t > 0.2 && rf.mat !== 'canvas') out = S([236, 242, 250], 4 + Math.min(1, atD(SW.slate, fu, fv)));
  return out;
}

function topSample(v: Vol, u: number, vv: number): Smp {
  if (v.water) return S(BASE.water, 4 + (hh(Math.floor(u / 3), Math.floor(vv / 2), 7) < 0.2 ? 2 : 0));
  if (v.roof?.kind === 'flat') return S(v.roof.tint as RGB, 4 + atD(SW.plaster, u, vv));
  if (v.chimney) return S([60, 54, 60], 2);
  if (v.wall === 'barrel' || v.wall === 'wood' || v.wall === 'plank') return S(v.tint as RGB, 5 + (Math.floor(u) % 3 === 0 ? -1 : 0));
  return S(v.tint as RGB, 5 + atD(SW.plaster, u, vv));
}

/** A pixel of a door, window or other opening at face position (u, v), or null outside it. */
function openingSample(o: Opening, u: number, v: number): Smp | null {
  const lu = Math.floor(u - o.u), lv = Math.floor(v - o.v);
  const inside = lu >= 0 && lu < o.w && lv >= 0 && lv < o.h;
  if (!inside) {
    if (o.kind === 'window') {
      // shutters: two boards each side
      if (o.shutter && lv >= 0 && lv < o.h && ((lu >= -3 && lu < -1) || (lu >= o.w + 1 && lu < o.w + 3))) return S(o.shutter as RGB, lv === 0 || lv === o.h - 1 ? 3 : (lu + 3) % 2 ? 4 : 5);
      // stone sill and its shadow, flowers on some
      if (lu >= -1 && lu <= o.w && lv === -1) return o.flowers && lu >= 0 && lu < o.w ? S(lu % 2 ? [226, 84, 104] : [92, 146, 80], 4) : S(BASE.sill, 5);
      if (lu >= -1 && lu <= o.w && lv === -2) return S(BASE.sill, 2);
      if (lu >= 0 && lu < o.w && lv === o.h) return S(BASE.beam, 4); // lintel
    }
    return null;
  }
  const stamp = (stp: Stamp): Smp | null => {
    const ch = stampAt(stp, lu, lv, o.w, o.h);
    switch (ch) {
      case 'f': return S(BASE.frame, 3); case 'F': return S(BASE.frame, 5);
      case 'g': return S(BASE.glass, 4); case 'G': return S(BASE.glass, 2); case 'w': return S(BASE.glass, 7);
      case 'd': return S(BASE.door, 4); case 'D': return S(BASE.door, 2);
      case 'b': return S(BASE.iron, 4); case 'h': return S(BASE.gold, 5);
      default: return null;
    }
  };
  const art = (ch: string): Smp | null => {
    switch (ch) {
      case 'f': return S(BASE.frame, 3); case 'F': return S(BASE.frame, 5);
      case 'g': return S(BASE.glass, 4); case 'G': return S(BASE.glass, 2); case 'w': return S(BASE.glass, 7);
      case 'd': return S(BASE.door, 4); case 'D': return S(BASE.door, 2);
      case 'b': return S(BASE.iron, 4); case 'h': return S(BASE.gold, 5);
    }
    return null;
  };
  if (DET > 1 && (o.kind === 'window' || o.kind === 'door')) {
    // finer art: drawn pixel by pixel at the window's own size, not a stretched stamp
    const ax = Math.floor((u - o.u) * DET), ay = Math.floor((v - o.v) * DET), W = Math.round(o.w * DET), H = Math.round(o.h * DET);
    return art(o.kind === 'window' ? windowArt(ax, ay, W, H) : doorArt(ax, ay, W, H));
  }
  switch (o.kind) {
    case 'window': return stamp(o.w >= 7 ? STAMP.window4 : STAMP.window2);
    case 'door': return stamp(o.h >= 17 ? STAMP.doorArch : STAMP.door);
    case 'bigdoor': {
      const edge = lu === 0 || lu === o.w - 1 || lv === o.h - 1 || lu === Math.floor(o.w / 2);
      const half = o.w / 2, x = lu % half;
      if (edge || Math.abs(x - (lv * half) / o.h) < 1 || Math.abs(half - x - (lv * half) / o.h) < 1) return S([226, 218, 204], 4);
      return S([150, 70, 54], 3 + (lu % 3 === 0 ? -1 : 0));
    }
    case 'gate': case 'arch': {
      const cx = o.w / 2;
      if (lv >= o.h - (cx - Math.sqrt(Math.max(0, cx * cx - (lu + 0.5 - cx) ** 2)))) return null;
      if (o.kind === 'gate') return lu % 3 === 1 || lv % 4 === 0 ? S([70, 66, 74], 3) : S([30, 24, 32], 3);
      return lu === 0 || lu === o.w - 1 ? S(BASE.frame, 3) : S(BASE.door, lu % 3 === 2 ? 2 : 4);
    }
    case 'loft': return lv < 3 ? S([214, 180, 90], 4) : S([46, 34, 34], 3);
    case 'flap': { const g = (o.colors?.[0] ?? [60, 40, 36]) as RGB; return lv < 1 ? S(g, 5) : S(g, 1); }
    case 'stall': return lv < 8 ? S(BASE.wood, lu % 5 === 0 || lv === 7 ? 2 : 4) : S([46, 34, 32], lu === 0 || lu === o.w - 1 ? 2 : 3);
    case 'shop': {
      if (lu === 0 || lu === o.w - 1 || lv === o.h - 1 || lv === 0 || lu === Math.floor(o.w / 2)) return S(BASE.frame, lv === o.h - 1 ? 5 : 3);
      if (lv === 2 || lv === 7) return S(BASE.wood, 3);
      const cols = (o.colors ?? [[200, 160, 90]]) as RGB[];
      if ((lv === 3 || lv === 4 || lv === 8) && lu % 3 !== 0) return S(cols[(lu * 7 + lv) % cols.length], lv === 4 ? 5 : 4);
      return lv > 9 ? S(BASE.glass, 5) : S([52, 46, 56], 4);
    }
    case 'sign': {
      if (lv === o.h - 1) return S(BASE.beam, 4);
      if (lv === o.h - 2) return lu === 1 || lu === o.w - 2 ? S(BASE.iron, 4) : null;
      if (lv < 1 || lu === 0 || lu === o.w - 1) return S(BASE.beam, 3);
      const ic = (o.colors?.[0] ?? [200, 160, 90]) as RGB;
      return lu >= 2 && lu <= o.w - 3 && lv >= 2 && lv <= o.h - 4 ? S(ic, 4) : S(BASE.wood, 5);
    }
    case 'rose': {
      const r = o.w / 2, d = Math.hypot(lu + 0.5 - r, lv + 0.5 - r);
      if (d > r) return null;
      if (d > r - 1.2) return S(BASE.sill, 4);
      const cols = (o.colors ?? [[200, 60, 80]]) as RGB[];
      return S(cols[Math.floor((Math.atan2(lv - r, lu - r) + Math.PI) / (Math.PI / 3)) % cols.length], 4);
    }
    case 'slit': return lu === 0 || lu === o.w - 1 ? null : S([30, 24, 34], 2);
  }
  return null;
}

// ------------------------------------------------------------------ render
export interface Rendered { pix: Pix; windows: [number, number, number, number][]; chimneys: [number, number][]; /** Per pixel: index of the volume it shows, -1 for none. */ volAt?: Int16Array }

export function renderModel(m: Model, art = 1): Rendered {
  DET = art;
  try { return renderAt(m, art); } finally { DET = 1; }
}

function renderAt(m: Model, A: number): Rendered {
  const vols = m.vols.slice();
  for (const v of m.vols) if (v.crenel) vols.push(...merlons(vols, v));
  const faces: Face[] = [];
  vols.forEach((v, i) => (v.round ? roundFaces(faces, i, v) : boxFaces(faces, i, v)));
  const ca = Math.cos(m.angle), sa = Math.sin(m.angle);
  // turned model space (true proportions): lighting, culling and depth are worked out here
  const rotP = (p: V3): V3 => { const x = p[0] - m.lc[0], y = p[1] - m.lc[1]; return [x * ca - y * sa, x * sa + y * ca, p[2]]; };
  // screen: ground depth foreshortened by FORE, heights at full length
  const tr = (p: V3): V3 => { const q = rotP(p); return [(q[0] + m.bc[0]) * A, (q[1] * FORE + m.bc[1]) * A, q[2] * A]; };
  for (const f of faces) {
    const pr = f.p.map(rotP);
    const a = pr[0], b = pr[1], c = pr[2];
    const e1: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2: V3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n: V3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const k = Math.hypot(...n) || 1; n = [n[0] / k, n[1] / k, n[2] / k];
    if (f.surf !== 'wall') { if (n[2] < 0) n = [-n[0], -n[1], -n[2]]; }
    else {
      const v = vols[f.vol];
      const [vcx, vcy] = rotP([v.x + v.w / 2, v.y + v.d / 2, 0]);
      const mx = pr.reduce((s2, p) => s2 + p[0], 0) / pr.length, my = pr.reduce((s2, p) => s2 + p[1], 0) / pr.length;
      if (n[0] * (mx - vcx) + n[1] * (my - vcy) < 0) n = [-n[0], -n[1], -n[2]];
    }
    f.n = n;
    f.p = f.p.map(tr);
    // light as a step along the material's ramp: west faces and roofs lit, fronts plain, east in shade
    if (A === 1) {
      const lam = n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2];
      f.light = lam > 0.6 ? 1 : lam > -0.2 ? 0 : lam > -0.75 ? -1 : -2;
    } else {
      // finer art: one sun from the north-west for everything, and bolder planes of light and shade
      const lam = n[0] * LIGHT_HD[0] + n[1] * LIGHT_HD[1] + n[2] * LIGHT_HD[2];
      f.light = lam > 0.35 ? 1 : lam > -0.3 ? 0 : lam > -0.65 ? -2 : -3;
    }
  }
  const visible = faces.filter((f) => f.n[1] * FORE + f.n[2] > 0.02);
  const TW = m.tw * 16 * A, TH = m.th * 16 * A;
  let minX = 0, maxX = TW, minY = 0;
  for (const f of visible) for (const p of f.p) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minY = Math.min(minY, p[1] - p[2]); }
  const pad = Math.ceil(Math.max(-minX, maxX - TW)) + 1;
  const top = Math.ceil(-minY) + 1;
  const W = TW + pad * 2, H = TH + top;
  const ox = pad, oy = top;
  const zb = new Float32Array(W * H).fill(-1e9), fid = new Int32Array(W * H).fill(-1);
  const rmp: (Ramp | null)[] = new Array(W * H).fill(null);
  const idx = new Int8Array(W * H);
  const winBox = new Map<number, [number, number, number, number]>();
  const opens = m.open.map((o, k) => ({ o, k }));
  const seed = m.seed;
  visible.forEach((f, fi) => {
    const v = vols[f.vol];
    const Sp = f.p.map((p) => [p[0] + ox, p[1] - p[2] + oy, p[1] + p[2]] as V3);
    const myOpen = f.surf === 'wall' ? opens.filter(({ o }) => o.vol === f.vol && (v.round ? f.face === 100 : o.face === f.face)) : [];
    for (let t = 1; t + 1 < Sp.length; t++) {
      const A = Sp[0], B = Sp[t], C = Sp[t + 1];
      const ua = f.uv[0], ub = f.uv[t], uc = f.uv[t + 1];
      const den = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
      if (Math.abs(den) < 1e-6) continue;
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
          let smp: Smp;
          if (f.surf === 'roof') smp = roofSample(v.roof!, u, vv, f.slant, seed + f.vol * 31, m.wear, m.snow, su, sv);
          else if (f.surf === 'top') smp = topSample(v, u, vv);
          else {
            smp = wallSample(v, u, vv, seed + f.vol * 17, m.wear, su, sv);
            for (const { o, k } of myOpen) {
              let ou = u;
              if (v.round) { const rad = v.w / 2, perim = 2 * Math.PI * rad; ou = u - (((o.face % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) * rad + o.w / 2; if (ou < -perim / 2) ou += perim; }
              const os = openingSample(o, ou, vv);
              if (!os) {
                // rain runs off the sill: faint streaks down the wall under a window
                if (DET > 1 && o.kind === 'window' && ou >= o.u && ou < o.u + o.w && vv < o.v - 2 && vv > o.v - 2 - (4 + hh(Math.floor(ou), 1, seed) * 10) && hh(Math.floor(ou * DET), 2, seed) < 0.3) smp = { r: smp.r, i: smp.i - 1 };
                continue;
              }
              smp = os;
              if (o.kind === 'window' || o.kind === 'shop' || o.kind === 'rose') {
                const lu = ou - o.u, lv = vv - o.v;
                if (lu >= 0 && lu < o.w && lv >= 0 && lv < o.h) {
                  const b = winBox.get(k) ?? [x, y, x, y];
                  winBox.set(k, [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]);
                }
              }
              break;
            }
          }
          zb[i] = depth; fid[i] = fi;
          rmp[i] = smp.r; idx[i] = smp.i + f.light;
        }
    }
  });
  // folds, catch-lights and the shade under the eaves, all as steps along the same ramps
  const pix = new Pix(W, H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x, f = fid[i];
      if (f < 0) continue;
      const F = visible[f];
      let d = 0;
      const fr = x + 1 < W ? fid[i + 1] : -1, fd = y + 1 < H ? fid[i + W] : -1, fl = x > 0 ? fid[i - 1] : -1;
      if ((fr >= 0 && fr !== f && visible[fr].light > F.light) || (fd >= 0 && fd !== f && visible[fd].light > F.light && F.surf === visible[fd].surf)) d = -1;
      else if ((fl >= 0 && fl !== f && visible[fl].light < F.light) || (fr >= 0 && fr !== f && visible[fr].light < F.light && F.surf === 'wall')) d = 1;
      if (F.surf === 'roof' && fd >= 0 && visible[fd].surf === 'wall') d = 1;
      if (F.surf === 'wall') {
        // the shade under the eaves: deeper and wider at finer art, so the roof stands out over the wall
        const reach = A === 1 ? 3 : 5 * A;
        for (let s2 = 1; s2 <= reach; s2++) { const fu2 = y - s2 >= 0 ? fid[i - s2 * W] : -1; if (fu2 >= 0 && visible[fu2].surf === 'roof') { d -= A === 1 ? (s2 <= 2 ? 2 : 1) : s2 <= 2 * A ? 3 : s2 <= 4 * A ? 2 : 1; break; } }
      }
      const r = rmp[i]!;
      pix.set(x, y, r[Math.max(0, Math.min(7, idx[i] + d))]);
    }
  if (A > 1) {
    // hand-made edges: thatch hangs over the eave in ragged straws instead of a ruled line
    for (let x = 0; x < W; x++)
      for (let y = H - 2; y >= 0; y--) {
        const i = y * W + x, f = fid[i];
        if (f < 0 || visible[f].surf !== 'roof' || vols[visible[f].vol].roof?.mat !== 'thatch') continue;
        const below = fid[i + W];
        if (below >= 0 && visible[below].surf === 'roof') continue;
        const len = [0, 1, 2, 1, 0, 2, 3, 1][Math.floor(hh(x >> 1, y, seed + 77) * 8)];
        const r = rmp[i]!;
        for (let k = 1; k <= len && y + k < H; k++) pix.set(x, y + k, r[Math.max(0, idx[i] - 2 - (k === len ? 1 : 0))]);
      }
  }
  const chimneys: [number, number][] = [];
  vols.forEach((v) => { if (v.chimney) { const p = tr([v.x + v.w / 2, v.y + v.d / 2, v.z + v.h]); chimneys.push([Math.round(p[0] + ox), Math.round(p[1] - p[2] + oy) - 1]); } });
  const windows = [...winBox.values()].filter((b) => (b[2] - b[0] + 1) * (b[3] - b[1] + 1) >= 6).map((b) => [b[0], b[1], b[2] - b[0] + 1, b[3] - b[1] + 1] as [number, number, number, number]);
  // windmill sails turn in front of the cap
  if (m.sails) {
    const p = tr(m.sails as V3), cx = p[0] + ox, cy = p[1] - p[2] + oy;
    const sail = ramp([236, 228, 210]), wood = ramp(BASE.beam);
    for (const [ax, ay] of [[1, 1], [1, -1], [-1, 1], [-1, -1]])
      for (let k = 2; k < 25 * A; k++) {
        const x = Math.round(cx + ax * k), y = Math.round(cy + ay * k * 0.9);
        pix.set(x, y, wood[3]);
        if (k > 5 * A) { pix.set(x - ax, y, sail[ax < 0 ? 5 : 4]); pix.set(x, y - ay, sail[3]); }
      }
    pix.rect(Math.round(cx) - 1, Math.round(cy) - 1, Math.round(cx) + 1, Math.round(cy) + 1, wood[2]);
  }
  // which volume every pixel shows (-1: none), so a picture repainted from this render can be cut apart again
  const volAt = new Int16Array(W * H).fill(-1);
  for (let i = 0; i < W * H; i++) if (fid[i] >= 0) volAt[i] = visible[fid[i]].vol;
  return { pix, windows, chimneys, volAt };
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
  // the footprint's back edge: walls on the ground, or (light frames like fences and stalls) whatever stands on it
  const ground = m.vols.filter((v) => !v.open && v.z === 0);
  const bases = (ground.length ? ground : m.vols.filter((v) => v.z === 0)).map((v) => [[v.x, v.y], [v.x + v.w, v.y], [v.x + v.w, v.y + v.d], [v.x, v.y + v.d]].map(([x, y]) => tr(x, y)));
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
