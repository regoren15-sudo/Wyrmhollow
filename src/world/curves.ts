/**
 * Geometry for curved fortifications: closed outlines (circle, oval, blob, polygon...), even
 * resampling along them, and point-in-outline tests. Pure and deterministic.
 */

export type P2 = [number, number];

/** A closed outline from a radius function r(θ) around (cx, cy), rotated by `rot`. */
export function radialOutline(cx: number, cy: number, rx: number, ry: number, rot: number, wobble: (a: number) => number, samples = 240): P2[] {
  const out: P2[] = [];
  const c = Math.cos(rot), s = Math.sin(rot);
  for (let i = 0; i < samples; i++) {
    const a = (i / samples) * Math.PI * 2;
    const k = wobble(a);
    const x = Math.cos(a) * rx * k, y = Math.sin(a) * ry * k;
    out.push([cx + x * c - y * s, cy + x * s + y * c]);
  }
  return out;
}

/** A closed polygon through the given corners (straight sides). */
export function polygonOutline(corners: P2[]): P2[] {
  return corners.slice();
}

/** Points every `step` along a closed polyline, each with its arc-length position. */
export function resample(poly: P2[], step: number): { p: P2; s: number }[] {
  const out: { p: P2; s: number }[] = [];
  let carry = 0, total = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let t = carry;
    while (t < len) {
      const f = t / len;
      out.push({ p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], s: total + t });
      t += step;
    }
    carry = t - len;
    total += len;
  }
  return out;
}

export function perimeter(poly: P2[]): number {
  let t = 0;
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; t += Math.hypot(b[0] - a[0], b[1] - a[1]); }
  return t;
}

export function inside(poly: P2[], x: number, y: number): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Shortest distance between two arc-length positions on a loop of length L. */
export function arcDist(a: number, b: number, L: number): number {
  const d = Math.abs(a - b) % L;
  return Math.min(d, L - d);
}
