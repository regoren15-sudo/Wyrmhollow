/// <reference types="node" />
/**
 * Makes the sample character "poutník" as ordinary layered spritesheets (PNG + JSON), exactly the
 * files an artist would deliver: body, boots, leather jerkin, cloak, hood, helmet, sword, shield.
 *
 * The figure is posed on a small 3D skeleton (hips, knees, ankles, shoulders, elbows, hands, head),
 * seen from eight directions, so every layer is drawn on the very same pose and fits the others:
 *  - idle (4 frames, breathing), walk (8 frames: heel strike, passing, opposite arm swing, the body
 *    rising over the standing leg), run (8 frames: forward lean, bent arms pumping, knees high,
 *    a moment in the air);
 *  - parts are shaded from the top left (one step light on the lit edge, two down on the far one),
 *    limbs on the far side a step darker, a dark selective outline per layer, contour lines where a
 *    near limb crosses the body;
 *  - equipment is hidden where the body is in front of it (the shield behind the torso, the cloak
 *    behind the legs), and each layer's drawing order per direction follows the pose.
 * Frames 64×64 (feet at 32, 58), figure 24×44 px for 32 px tiles. Re-run: npx vite-node scripts/postava.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pix, RGB } from '../src/gfx/pixel';
import { DIRS8, type CharacterDef, type Dir, type LayerSheet } from '../src/gfx/sheets';
import { png } from './png';
import { R, snap } from '../src/gfx/hd/palette';
import { FORE } from '../src/world/arch';

const OUT = 'public/assets/postavy/poutnik';
const F = 64, COLS = 8, AX = 32, AY = 58;
const ANIMS = { idle: { row: 0, frames: 4, fps: 4 }, walk: { row: 8, frames: 8, fps: 11 }, run: { row: 16, frames: 8, fps: 14 } };
type Anim = keyof typeof ANIMS;
const rad = (d: number) => (d * Math.PI) / 180;

// ------------------------------------------------------------------ the skeleton
type V = [number, number, number]; // body space: r (to the figure's right), f (forward), z (up)
interface Rig {
  F: [number, number]; Rv: [number, number];
  hipL: V; hipR: V; kneeL: V; kneeR: V; ankL: V; ankR: V; toeL: V; toeR: V;
  shL: V; shR: V; elL: V; elR: V; hdL: V; hdR: V;
  neck: V; head: V; chest: V; waist: V; pelvis: V; lean: number; speed: number;
}

function rig(dir: Dir, anim: Anim, f: number): Rig {
  const th = -DIRS8.indexOf(dir) * (Math.PI / 4);
  const Fv: [number, number] = [Math.sin(th), Math.cos(th)], Rv: [number, number] = [-Fv[1], Fv[0]];
  const n = ANIMS[anim].frames, ph = (f / n) * Math.PI * 2;
  const run = anim === 'run', walk = anim === 'walk', moving = run || walk;
  const thighA = run ? 40 : walk ? 25 : 0, kneeA = run ? 92 : walk ? 36 : 0;
  const armA = run ? 38 : walk ? 22 : 0, elbow = run ? 82 : walk ? 16 : 10;
  const lean = run ? 3 : walk ? 0.6 : 0;
  const breath = !moving && (f === 1 || f === 2) ? 0.5 : 0;
  const leg = (side: number, psi: number): [V, V, V, V] => {
    const hip: V = [side * 2.4, 0, 21];
    const t = rad(thighA * Math.sin(psi)), b = moving ? rad(6 + kneeA * Math.pow(Math.max(0, Math.cos(psi)), 1.4)) : rad(3);
    const knee: V = [side * 2.5, hip[1] + Math.sin(t) * 10, hip[2] - Math.cos(t) * 10];
    const ank: V = [side * 2.5, knee[1] + Math.sin(t - b) * 9.5, knee[2] - Math.cos(t - b) * 9.5];
    // the foot: flat when standing, toe down when lifted behind
    const lift = Math.max(0, ank[2] - 2) / 6, toe: V = [side * 2.6, ank[1] + 3.6 * (1 - lift * 0.5), ank[2] - 1.6 - lift * 1.5];
    return [hip, knee, ank, toe];
  };
  const [hipL, kneeL, ankL, toeL] = leg(-1, ph), [hipR, kneeR, ankR, toeR] = leg(1, ph + Math.PI);
  // stand on the lower foot; running has a moment in the air
  let lift = 2 - Math.min(ankL[2], ankR[2]);
  if (run && Math.abs(Math.cos(ph * 1)) < 0.4) lift += 1;
  const up = (v: V, dz = 0, df = 0): V => [v[0], v[1] + df, v[2] + lift + dz];
  const arm = (side: number, psi: number): [V, V, V] => {
    const sh: V = [side * 5.2, lean * 0.6, 31.5 + breath];
    const a = rad(-armA * Math.sin(psi)), e = rad(elbow + (run ? 0 : Math.max(0, Math.sin(-psi)) * 12));
    const el: V = [side * 5.9, sh[1] + Math.sin(a) * 7, sh[2] - Math.cos(a) * 7];
    const hd: V = [side * 6, el[1] + Math.sin(a + e) * 6.5, el[2] - Math.cos(a + e) * 6.5];
    return [sh, el, hd];
  };
  const [shL, elL, hdL] = arm(-1, ph + Math.PI), [shR, elR, hdR] = arm(1, ph);
  const L = (v: V) => up(v);
  return {
    F: Fv, Rv, lean, speed: run ? 2 : walk ? 1 : 0,
    hipL: L(hipL), hipR: L(hipR), kneeL: L(kneeL), kneeR: L(kneeR), ankL: L(ankL), ankR: L(ankR), toeL: L(toeL), toeR: L(toeR),
    shL: L(shL), shR: L(shR), elL: L(elL), elR: L(elR), hdL: L(hdL), hdR: L(hdR),
    neck: up([0, lean * 0.7, 34 + breath]), head: up([0, lean * 0.9, 39 + breath]),
    chest: up([0, lean * 0.6, 29 + breath]), waist: up([0, lean * 0.3, 24.5]), pelvis: up([0, 0, 21]),
  };
}

// ------------------------------------------------------------------ drawing with depth
/** One layer's frame: colours plus depth (bigger = nearer the viewer). */
class Frame {
  pix = new Pix(F, F);
  z = new Float32Array(F * F).fill(-1e9);
  constructor(readonly rg: Rig) {}
  /** Body space → screen x, y and depth. */
  pt(v: V): [number, number, number] {
    const { F: Fv, Rv } = this.rg;
    const X = v[0] * Rv[0] + v[1] * Fv[0], Y = v[0] * Rv[1] + v[1] * Fv[1];
    return [AX + X, AY - v[2] + Y * FORE, Y + v[2] * 0.01]; // the same oblique view as the buildings
  }
  plot(x: number, y: number, d: number, c: RGB): void {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= F || y >= F) return;
    const i = y * F + x;
    if (d < this.z[i]) return;
    this.z[i] = d; this.pix.set(x, y, c);
  }
  /** A limb: capsule from a to b, radius ra..rb, lit on its left edge. */
  cap(a: V, b: V, ra: number, rb: number, ramp: RGB[], base: number, bias = 0): void {
    const A = this.pt(a), B = this.pt(b);
    const x0 = Math.floor(Math.min(A[0] - ra, B[0] - rb)) - 1, x1 = Math.ceil(Math.max(A[0] + ra, B[0] + rb)) + 1;
    const y0 = Math.floor(Math.min(A[1] - ra, B[1] - rb)) - 1, y1 = Math.ceil(Math.max(A[1] + ra, B[1] + rb)) + 1;
    const dx = B[0] - A[0], dy = B[1] - A[1], l2 = dx * dx + dy * dy || 1e-6;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5, py = y + 0.5;
        const t = Math.max(0, Math.min(1, ((px - A[0]) * dx + (py - A[1]) * dy) / l2));
        const cx = A[0] + dx * t, cy = A[1] + dy * t, r = ra + (rb - ra) * t;
        const ox = px - cx, oy = py - cy, d = Math.hypot(ox, oy);
        if (d > r) continue;
        const nx = ox / r, ny = oy / r;
        const lit = -nx * 0.75 - ny * 0.45;
        const st = base + (lit > 0.45 ? 1 : lit < -0.55 ? -2 : lit < -0.15 ? -1 : 0);
        this.plot(x, y, A[2] + (B[2] - A[2]) * t + Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)) * r * 0.5 + bias, ramp[Math.max(0, Math.min(ramp.length - 1, st))]);
      }
  }
  /** A rounded body (head, shoulder pad): ellipsoid seen from the front, sphere shading. */
  ball(c: V, rx: number, ry: number, ramp: RGB[], base: number, bias = 0, keep?: (nx: number, ny: number) => boolean): void {
    const C = this.pt(c);
    for (let y = Math.floor(C[1] - ry) - 1; y <= C[1] + ry + 1; y++)
      for (let x = Math.floor(C[0] - rx) - 1; x <= C[0] + rx + 1; x++) {
        const nx = (x + 0.5 - C[0]) / rx, ny = (y + 0.5 - C[1]) / ry, d2 = nx * nx + ny * ny;
        if (d2 > 1 || (keep && !keep(nx, ny))) continue;
        const lit = -nx * 0.7 - ny * 0.6;
        const st = base + (lit > 0.55 ? 1 : lit < -0.6 ? -2 : lit < -0.2 ? -1 : 0);
        this.plot(x, y, C[2] + Math.sqrt(1 - d2) * Math.min(rx, ry) * 0.5 + bias, ramp[Math.max(0, Math.min(ramp.length - 1, st))]);
      }
  }
  /** A torso-like volume: the hull of elliptical sections, shaded across its width. */
  hull(sections: { c: V; w: number; d: number }[], ramp: RGB[], base: number, bias = 0, folds = false): void {
    const pts: [number, number][] = [];
    let depth = 0;
    for (const s of sections) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2, p = this.pt([s.c[0] + Math.cos(a) * s.w, s.c[1] + Math.sin(a) * s.d, s.c[2]]);
        pts.push([p[0], p[1]]);
      }
      depth += this.pt(s.c)[2];
    }
    depth /= sections.length;
    const hullPts = convex(pts);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of hullPts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    for (let y = Math.floor(y0); y <= y1; y++)
      for (let x = Math.floor(x0); x <= x1; x++) {
        if (!inPoly(hullPts, x + 0.5, y + 0.5)) continue;
        const fx = (x + 0.5 - x0) / Math.max(1, x1 - x0), fy = (y + 0.5 - y0) / Math.max(1, y1 - y0);
        let st = base + (fx < 0.22 ? 1 : fx > 0.8 ? -2 : fx > 0.6 ? -1 : 0) + (fy < 0.12 ? 1 : 0);
        if (folds && fy > 0.25 && Math.round(x - x0 + fy * 2) % 5 === 0) st -= 1;
        const bulge = (1 - Math.abs(fx - 0.45) * 2) * 2;
        this.plot(x, y, depth + bulge + bias, ramp[Math.max(0, Math.min(ramp.length - 1, st))]);
      }
  }
  /** A flat disc (shield) with normal n (body space), painted by `paint(u, v)` (−1..1 on its face). */
  disc(c: V, n: V, r: number, paint: (u: number, v: number, front: boolean) => RGB | null, bias = 0): void {
    const k = Math.hypot(...n), N: V = [n[0] / k, n[1] / k, n[2] / k];
    const U: V = norm(cross(N, [0, 0, 1])), Vv: V = norm(cross(U, N));
    const C = this.pt(c);
    // facing the viewer? the view looks along -Y (and down)
    const X = N[0] * this.rg.Rv[1] + N[1] * this.rg.F[1];
    const front = X + N[2] * 0.3 > -0.05;
    for (let y = Math.floor(C[1] - r) - 2; y <= C[1] + r + 2; y++)
      for (let x = Math.floor(C[0] - r) - 2; x <= C[0] + r + 2; x++) {
        // solve for (u, v) on the disc plane that projects to this pixel (small 2x2 inverse)
        const pu = this.pt([c[0] + U[0], c[1] + U[1], c[2] + U[2]]), pv = this.pt([c[0] + Vv[0], c[1] + Vv[1], c[2] + Vv[2]]);
        const a = pu[0] - C[0], b = pv[0] - C[0], cc = pu[1] - C[1], d = pv[1] - C[1], det = a * d - b * cc;
        if (Math.abs(det) < 0.05) continue;
        const qx = x + 0.5 - C[0], qy = y + 0.5 - C[1];
        const u = (d * qx - b * qy) / det / r, v = (-cc * qx + a * qy) / det / r;
        if (u * u + v * v > 1) continue;
        const col = paint(u, v, front);
        if (col) this.plot(x, y, C[2] + (pu[2] - C[2]) * u * r + (pv[2] - C[2]) * v * r + bias, col);
      }
  }
}
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V): V => { const k = Math.hypot(...a) || 1; return [a[0] / k, a[1] / k, a[2] / k]; };
function convex(p: [number, number][]): [number, number][] {
  const s = p.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [], up: [number, number][] = [];
  for (const q of s) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = s.length - 1; i >= 0; i--) { const q = s[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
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
/** Is this side of the body away from the viewer? (its limbs a step darker) */
const far = (rg: Rig, side: number) => side * rg.Rv[1] < -0.2;
const mid = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ------------------------------------------------------------------ the layers
const SKIN = R.skin, HAIR = R.wood, LINEN = R.thatch, TROUSER = R.stone, BOOT = R.bark, LEATHER = R.wood, CLOAK = R.cloth, HOOD = R.blue, STEEL = R.stone, BRASS = R.glow, PAINT = R.tile;
interface LayerDef { slot: string; draw: (fr: Frame, rg: Rig, dir: Dir) => void; z: (rg: Rig, dir: Dir) => number }
const LAYERS: Record<string, LayerDef> = {
  body: {
    slot: 'body', z: () => 10,
    draw: (fr, rg) => {
      for (const [side, hip, knee, ank, toe] of [[-1, rg.hipL, rg.kneeL, rg.ankL, rg.toeL], [1, rg.hipR, rg.kneeR, rg.ankR, rg.toeR]] as [number, V, V, V, V][]) {
        const b = far(rg, side) ? 2 : 3;
        fr.cap(hip, knee, 2.7, 2.2, TROUSER, b + 1);
        fr.cap(knee, ank, 2.1, 1.7, TROUSER, b + 1);
        fr.cap(ank, toe, 1.6, 1.4, BOOT, b - 1);
      }
      fr.hull([{ c: rg.pelvis, w: 4.4, d: 2.6 }, { c: rg.waist, w: 3.9, d: 2.4 }], TROUSER, 4);
      fr.hull([{ c: rg.waist, w: 4.0, d: 2.5 }, { c: rg.chest, w: 5.0, d: 2.9 }, { c: [rg.chest[0], rg.chest[1], rg.chest[2] + 2.5], w: 4.6, d: 2.6 }], LINEN, 3);
      for (const [side, sh, el, hd] of [[-1, rg.shL, rg.elL, rg.hdL], [1, rg.shR, rg.elR, rg.hdR]] as [number, V, V, V][]) {
        const b = far(rg, side) ? 2 : 3;
        fr.cap(sh, el, 1.9, 1.7, LINEN, b, 0.3);
        fr.cap(el, hd, 1.6, 1.4, LINEN, b, 0.3);
        fr.ball(hd, 1.5, 1.6, SKIN, b - 0, 0.6);
      }
      fr.cap(rg.neck, mid(rg.neck, rg.head, 0.4), 1.6, 1.6, SKIN, 2);
      // the head: hair at the back and on top, the face in front
      const fwd = (v: V, df: number, dz = 0): V => [v[0], v[1] + df, v[2] + dz];
      fr.ball(fwd(rg.head, -1.2, 0.7), 4.0, 4.5, HAIR, 2);
      fr.ball(fwd(rg.head, 1.0, -0.4), 4.0, 4.2, SKIN, 2);
      // eyes, brows and the hair line where the face shows
      const facing = rg.F[1];
      if (facing > -0.3) {
        for (const side of [-1, 1]) {
          const e = fr.pt([side * 1.5, rg.head[1] + 3.6, rg.head[2] - 0.2]);
          if (e[2] > -2) fr.plot(e[0], e[1], 99, R.ink[1]);
        }
        const m = fr.pt([0, rg.head[1] + 3.9, rg.head[2] - 2.4]);
        fr.plot(m[0], m[1], 99, SKIN[1]);
      }
    },
  },
  boots: {
    slot: 'feet', z: () => 11,
    draw: (fr, rg) => {
      for (const [side, knee, ank, toe] of [[-1, rg.kneeL, rg.ankL, rg.toeL], [1, rg.kneeR, rg.ankR, rg.toeR]] as [number, V, V, V][]) {
        const b = far(rg, side) ? 2 : 3;
        const cuff = mid(ank, knee, 0.5);
        fr.cap(cuff, ank, 2.3, 2.0, BOOT, b, 0.4);
        fr.cap(ank, toe, 1.9, 1.6, BOOT, b, 0.4);
        fr.cap(cuff, mid(cuff, ank, 0.15), 2.5, 2.5, LEATHER, b, 0.6); // turned-down cuff
      }
    },
  },
  armor: {
    slot: 'torso', z: () => 12,
    draw: (fr, rg) => {
      fr.hull([{ c: [0, 0, rg.pelvis[2] - 2], w: 4.9, d: 3.1 }, { c: rg.waist, w: 4.4, d: 3.0 }, { c: rg.chest, w: 5.6, d: 3.4 }, { c: [rg.chest[0], rg.chest[1], rg.chest[2] + 2.3], w: 5.0, d: 3.1 }], LEATHER, 4, 0.7);
      for (const sh of [rg.shL, rg.shR]) fr.ball([sh[0], sh[1], sh[2] + 0.3], 2.6, 2.2, LEATHER, 4, 0.9);
      // belt with a buckle, and the jerkin's lacing down the front
      fr.hull([{ c: [0, rg.waist[1], rg.waist[2] - 1.5], w: 4.6, d: 3.2 }, { c: [0, rg.waist[1], rg.waist[2] - 2.6], w: 4.7, d: 3.2 }], BOOT, 2, 1.1);
      if (rg.F[1] > -0.2) {
        const b = fr.pt([0, rg.waist[1] + 3.3, rg.waist[2] - 2]);
        fr.plot(b[0], b[1], 99, BRASS[1]); fr.plot(b[0] + 1, b[1], 99, BRASS[0]);
        for (let k = 0; k < 4; k++) { const l = fr.pt([0, rg.chest[1] + 3.4, rg.chest[2] + 1 - k * 1.6]); fr.plot(l[0], l[1], 99, LEATHER[1]); }
      }
    },
  },
  cloak: {
    slot: 'back', z: (rg) => (rg.F[1] < -0.3 ? 22 : 2),
    draw: (fr, rg) => {
      const back = -2.8 - rg.speed * 1.3, sw = rg.speed * 0.6;
      fr.hull([
        { c: [0, rg.chest[1] - 1.5, rg.chest[2] + 3], w: 5.4, d: 1.6 },
        { c: [0, back - 0.5, 20], w: 6.2, d: 1.2 },
        { c: [sw, back - 1.6, 11 + rg.speed], w: 6.8, d: 1.0 },
      ], CLOAK, 2, -0.3, true);
      if (rg.F[1] > 0.2) { const c = fr.pt([0, rg.neck[1] + 2.5, rg.neck[2] - 1]); fr.plot(c[0], c[1], 99, BRASS[2]); }
    },
  },
  hood: {
    slot: 'head', z: () => 30,
    draw: (fr, rg) => {
      fr.ball([rg.head[0], rg.head[1] - 1.3, rg.head[2] + 0.7], 4.9, 5.2, HOOD, 2);
      fr.ball([rg.head[0], rg.head[1] - 3, rg.head[2] + 3.4], 2.2, 2.2, HOOD, 2, -0.5); // the peak
      // the cowl over the shoulders, under the chin
      fr.hull([{ c: [0, rg.neck[1] - 0.6, rg.neck[2] - 3.2], w: 6.4, d: 3.6 }, { c: [0, rg.neck[1] - 0.8, rg.neck[2] - 1.4], w: 4.4, d: 3.0 }], HOOD, 2, -0.2);
    },
  },
  helmet: {
    slot: 'head', z: () => 30,
    draw: (fr, rg) => {
      const h = rg.head;
      fr.ball([h[0], h[1] - 0.4, h[2] + 1.5], 4.7, 3.6, STEEL, 4, 0.3, (_nx, ny) => ny < 0.55);
      fr.hull([{ c: [0, h[1] - 0.4, h[2] + 0.3], w: 5.0, d: 4.6 }, { c: [0, h[1] - 0.4, h[2] - 0.3], w: 5.0, d: 4.6 }], STEEL, 3, 0.6);
      // a riveted band round the rim
      for (let k = -2; k <= 2; k++) { const r = fr.pt([k * 2, h[1] + 3.6 - Math.abs(k) * 0.6, h[2] + 0.2]); if (r[2] > -1) fr.plot(r[0], r[1] - 1, 99, STEEL[6]); }
    },
  },
  sword: {
    slot: 'main-hand', z: (rg) => handZ(rg, 1),
    draw: (fr, rg) => {
      const hd = rg.hdR, el = rg.elR;
      const dir = norm([hd[0] - el[0], hd[1] - el[1], hd[2] - el[2]]);
      // the blade hangs from the hand, mostly down, swinging a little with the forearm
      const fwd = norm([dir[0] * 0.3, dir[1] * 0.3 + 0.35, -1]);
      const guard = [hd[0] + fwd[0] * 1.6, hd[1] + fwd[1] * 1.6, hd[2] + fwd[2] * 1.6] as V;
      const len = Math.min(15, guard[2] - 1), tip = [guard[0] + fwd[0] * len, guard[1] + fwd[1] * len, guard[2] + fwd[2] * len] as V;
      fr.cap([hd[0] - fwd[0] * 2.2, hd[1] - fwd[1] * 2.2, hd[2] - fwd[2] * 2.2], guard, 0.9, 0.9, LEATHER, 2, 1);
      fr.ball([hd[0] - fwd[0] * 2.6, hd[1] - fwd[1] * 2.6, hd[2] - fwd[2] * 2.6], 1.1, 1.1, BRASS, 1, 1.2);
      const side = norm(cross(fwd, [0, 0, 1]));
      fr.cap([guard[0] - side[0] * 2.6, guard[1] - side[1] * 2.6, guard[2] - side[2] * 2.6], [guard[0] + side[0] * 2.6, guard[1] + side[1] * 2.6, guard[2] + side[2] * 2.6], 0.8, 0.8, R.iron, 2, 1.2);
      fr.cap(guard, tip, 1.1, 0.5, STEEL, 5, 0.8);
    },
  },
  shield: {
    slot: 'off-hand', z: (rg) => handZ(rg, -1),
    draw: (fr, rg) => {
      const hd = rg.hdL;
      const c: V = [hd[0] - 1.2, hd[1] + 0.8, hd[2] + 2.5];
      const n: V = [-0.75, 0.65, 0.1];
      fr.disc(c, n, 7, (u, v, front) => {
        const d = Math.hypot(u, v);
        if (!front) return d > 0.86 ? R.iron[1] : LEATHER[Math.abs(Math.round(u * 6)) % 2 ? 1 : 2];
        if (d > 0.86) return R.iron[u + v < 0 ? 3 : 1]; // iron rim
        if (d < 0.2) return STEEL[u + v < -0.05 ? 6 : 3]; // the boss
        const lit = u + v < -0.4 ? 1 : u + v > 0.6 ? -1 : 0;
        // painted in two fields with a pale band
        if (Math.abs(u - v * 0.2) < 0.16) return LINEN[4 + lit];
        return PAINT[(u < 0 ? 3 : 2) + lit];
      }, 1);
    },
  },
};
/** A hand's item goes in front of the body when that hand is the nearer one, behind when it is the far one. */
function handZ(rg: Rig, side: number): number {
  const y = side * rg.Rv[1];
  return y > 0.25 ? 40 : y < -0.25 ? 3 : 26;
}

// ------------------------------------------------------------------ outlines and contours
function outline(p: Pix, x0: number, y0: number, z: Float32Array): void {
  const add: [number, number, RGB][] = [];
  for (let y = y0; y < y0 + F; y++)
    for (let x = x0; x < x0 + F; x++) {
      const i = (y * p.w + x) * 4;
      if (p.data[i + 3]) {
        // a contour inside the layer where a nearer part crosses a farther one (an arm over the body)
        const zi = z[(y - y0) * F + (x - x0)];
        for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
          const nx = x + dx, ny = y + dy;
          if (nx < x0 || ny < y0 || nx >= x0 + F || ny >= y0 + F || !p.alpha(nx, ny)) continue;
          if (z[(ny - y0) * F + (nx - x0)] - zi > 2.2) { add.push([x, y, [p.data[i] * 0.55, p.data[i + 1] * 0.5, p.data[i + 2] * 0.58]]); break; }
        }
        continue;
      }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < x0 || ny < y0 || nx >= x0 + F || ny >= y0 + F || !p.alpha(nx, ny)) continue;
        const j = (ny * p.w + nx) * 4;
        add.push([x, y, [p.data[j] * 0.32 + 6, p.data[j + 1] * 0.28 + 4, p.data[j + 2] * 0.34 + 10]]);
        break;
      }
    }
  for (const [x, y, c] of add) p.set(x, y, c);
}

// ------------------------------------------------------------------ write the sheets
mkdirSync(OUT, { recursive: true });
const zTable: Record<string, Partial<Record<Dir, number>>> = {};
const sheets: Record<string, Pix> = {};
for (const name of Object.keys(LAYERS)) { sheets[name] = new Pix(F * COLS, F * DIRS8.length * 3); zTable[name] = {}; }
for (const [anim, a] of Object.entries(ANIMS) as [Anim, (typeof ANIMS)[Anim]][])
  DIRS8.forEach((dir, di) => {
    for (let f = 0; f < a.frames; f++) {
      const rg = rig(dir, anim, f);
      const body = new Frame(rg);
      LAYERS.body.draw(body, rg, dir);
      for (const [name, def] of Object.entries(LAYERS)) {
        const fr = name === 'body' ? body : new Frame(rg);
        if (name !== 'body') def.draw(fr, rg, dir);
        if (anim === 'idle' && f === 0) zTable[name][dir] = def.z(rg, dir);
        const ox = f * F, oy = (a.row + di) * F, sheet = sheets[name];
        for (let y = 0; y < F; y++)
          for (let x = 0; x < F; x++) {
            const i = y * F + x, k = i * 4;
            if (!fr.pix.data[k + 3]) continue;
            // equipment is hidden where the body is in front of it
            if (name !== 'body' && body.z[i] > fr.z[i] + 0.6) { fr.z[i] = -1e9; continue; }
            sheet.set(ox + x, oy + y, [fr.pix.data[k], fr.pix.data[k + 1], fr.pix.data[k + 2]]);
          }
        const zz = new Float32Array(F * F);
        for (let i = 0; i < F * F; i++) zz[i] = fr.z[i];
        outline(sheet, ox, oy, zz);
      }
    }
  });
for (const [name, def] of Object.entries(LAYERS)) {
  writeFileSync(join(OUT, `${name}.png`), png(snap(sheets[name])));
  const manifest: LayerSheet = { format: 1, image: `${name}.png`, frame: [F, F], anchor: [AX, AY], dirs: 8, animations: ANIMS, slot: def.slot, z: zTable[name] };
  writeFileSync(join(OUT, `${name}.json`), JSON.stringify(manifest, null, 1));
}
const character: CharacterDef = {
  format: 1, name: 'poutník', art: 2, figure: [24, 44],
  layers: Object.fromEntries(Object.keys(LAYERS).map((k) => [k, `${k}.json`])),
  wear: ['body', 'boots', 'armor', 'cloak', 'hood', 'sword', 'shield'],
};
writeFileSync(join(OUT, 'postava.json'), JSON.stringify(character, null, 1));
console.log('sample character written to', OUT);
