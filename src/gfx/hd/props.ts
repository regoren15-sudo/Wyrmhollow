/**
 * Built pieces for the 32 px art that are not buildings: a plank footbridge with its abutments,
 * posts and railings. Drawn with the same rules as everything else: palette ramps, light from the
 * top left, a lit upper edge and a shaded lower one, dark selective outline on standing parts.
 */
import { hash2 } from '../../world/rng';
import { Pix } from '../pixel';
import { R, snap } from './palette';
import { FORE } from '../../world/arch';

export interface BridgeArt {
  /** Deck, kerbs, the beams' side, the piers in the water and the cribbed abutments: lies under the figures. */
  deck: Pix;
  /** Railings along the far (north) and near (south) edge: stand up, sorted with the figures. */
  railN: Pix; railS: Pix;
  /** Where the railings go relative to the deck's top-left; the y of their foot for sorting. */
  railNAt: [number, number]; railSAt: [number, number]; footN: number; footS: number;
  /** Where the shade of the bridge falls on the water (relative to the deck's top-left): x, y, w, h. */
  shade: [number, number, number, number];
}

/**
 * A timber road bridge running along x, built the way one would be: cribbed log abutments on both
 * banks, three stringers carried over the water by post bents with knee braces, planks laid across
 * the stringers and nailed down, a kerb along each edge, and railings whose posts stand over the
 * bents. L px long (bank to bank plus the bearing on each side), D px wide (across), art scale A.
 */
export function bridgeArt(L: number, D: number, A: number, seed = 1): BridgeArt {
  const side = 3 * A, below = 8 * A, H = D + side + below;
  const deck = new Pix(L, H);
  const pw = 3 * A, kerb = 2 * A, bear = 7 * A;
  const set = (x: number, y: number, c: readonly [number, number, number]) => deck.set(x, y, c);
  // planks across, each its own tone, ends a little ragged, nailed over the three stringers
  for (let y = 0; y < D; y++)
    for (let x = 0; x < L; x++) {
      const b = Math.floor(x / pw), bx = x % pw;
      const ragT = hash2(b, 0, seed, 1) < 0.3 ? 1 : 0, ragB = hash2(b, 1, seed, 1) < 0.3 ? 1 : 0;
      if (y < ragT || y >= D - ragB) continue;
      if (bx === pw - 1) { set(x, y, R.wood[1]); continue; }
      const tone = hash2(b, 2, seed, 1);
      let st = tone < 0.25 ? 2 : tone < 0.85 ? 3 : 4;
      if (bx === 0) st += 1;
      if (y === ragT) st += 1;
      if (hash2(b, Math.floor(y / 4), seed, 2) < 0.04) st -= 1;
      if ([0.2, 0.5, 0.8].some((f) => y === Math.round(D * f)) && bx === 1) { set(x, y, R.iron[1]); continue; }
      set(x, y, R.wood[Math.max(0, Math.min(6, st))]);
    }
  // kerbs: a squared timber along each edge, lit on top
  for (const y0 of [0, D - kerb])
    for (let y = y0; y < y0 + kerb; y++) for (let x = 0; x < L; x++) set(x, y, R.wood[y === y0 ? 5 : y0 === 0 ? 3 : 2]);
  // the outer stringer's side, its end resting on the abutment
  for (let y = D; y < D + side; y++) for (let x = 0; x < L; x++) set(x, y, R.wood[y === D ? 3 : y === D + side - 1 ? 0 : 1]);
  // abutments: cribs of logs laid along the bank, ends showing, stones at the foot
  for (const x0 of [0, L - bear])
    for (let y = D + side; y < H; y++) {
      const yy = y - D - side, row = Math.floor(yy / (2 * A)), ry = yy % (2 * A);
      for (let x = x0; x < x0 + bear; x++) {
        if (yy >= below - 2 * A) { set(x, y, R.stone[(x + row) % 5 === 0 ? 1 : ry === 0 ? 4 : 3]); continue; }
        set(x, y, R.bark[ry === 0 ? 4 : ry === 2 * A - 1 ? 1 : 2 + (hash2(x >> 2, row, seed, 3) < 0.3 ? 1 : 0)]);
      }
    }
  // bents in the water: a post under the stringer with a knee brace to each side
  const bents = L > 44 * A ? [Math.round(L / 3), Math.round((2 * L) / 3)] : [Math.round(L / 2)];
  for (const bx of bents) {
    for (let y = D + side; y < H - A; y++) for (let x = bx - A; x < bx + A; x++) set(x, y, R.wood[x === bx - A ? 3 : 1]);
    for (const dir of [-1, 1])
      for (let k = 0; k < 4 * A; k++) {
        const x = bx + dir * (A + k), y = D + side + 4 * A - k;
        set(x, y, R.wood[2]); set(x, y + 1, R.wood[1]);
      }
    for (let x = bx - 2 * A; x < bx + 2 * A; x++) set(x, H - A, R.water[5]); // the current breaking on the post
  }
  // railings: posts over the abutments and the bents, a top rail and a middle rail
  const rail = (len: number, postsAt: number[]): Pix => {
    const h = 11 * A, p = new Pix(len, h);
    for (const px of postsAt) {
      const x0 = Math.max(0, Math.min(len - 2 * A, px - A));
      for (let y = 0; y < h; y++) for (let x = x0; x < x0 + 2 * A; x++) p.set(x, y, R.wood[x === x0 ? 4 : 2]);
      for (let x = x0 - 1; x <= x0 + 2 * A; x++) p.set(x, 0, R.wood[5]); // a cap on each post
    }
    for (const [y0, th] of [[A, 2 * A], [Math.round(h * 0.55), A]] as const)
      for (let y = y0; y < y0 + th; y++) for (let x = 0; x < len; x++) if (!postsAt.some((px) => Math.abs(x - px) < A)) p.set(x, y, R.wood[y === y0 ? 5 : 3]);
    return snap(p.outlined());
  };
  const posts = [A, bear, ...bents, L - bear, L - A];
  const railN = rail(L, posts), railS = rail(L, posts);
  const rh = railN.h;
  return {
    deck: snap(deck), railN, railS,
    railNAt: [-1, kerb - rh + 1], railSAt: [-1, D - rh + 1],
    footN: kerb, footS: D,
    shade: [Math.round(L * 0.1), D + side, L, below],
  };
}

/** A well: a ring of stone with a deep shaft, a windlass between two posts, rope and bucket, a little shingle roof. */
export function wellArt(A: number): { pix: Pix; ax: number; ay: number } {
  const s = A / 2, W = Math.round(72 * s), H = Math.round(98 * s);
  const p = new Pix(W, H);
  const cx = W / 2, base = H - 6 * s, rx = 19 * s, ry = 19 * s * FORE, ringH = 17 * s, top = base - ringH;
  const irx = 14.5 * s, iry = 14.5 * s * FORE;
  // the far half of the rim, then the shaft inside: its far wall darkening with depth, the water deep down
  for (let y = Math.floor(top - ry); y <= top + ry; y++)
    for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const nx = (x + 0.5 - cx) / rx, ny = (y + 0.5 - top) / ry, d = nx * nx + ny * ny;
      if (d > 1) continue;
      const ix = (x + 0.5 - cx) / irx, iy = (y + 0.5 - top) / iry, di = ix * ix + iy * iy;
      if (di <= 1) {
        // inside the opening: how far down the far wall we are looking
        const depth = (y + 0.5 - (top - iry * Math.sqrt(Math.max(0, 1 - ix * ix)))) / (2 * iry);
        let c = depth < 0.18 ? R.stone[3] : depth < 0.36 ? R.stone[2] : depth < 0.55 ? R.stone[1] : R.ink[1];
        if (depth < 0.55 && Math.round(x + y * 0.5) % 5 === 0) c = R.stone[0]; // joints of the shaft's stones
        // water: a small dark disc at the bottom with the sky's glint
        const wx = (x + 0.5 - cx) / (irx * 0.62), wy = (y + 0.5 - (top + iry * 0.38)) / (iry * 0.42);
        if (wx * wx + wy * wy <= 1) c = wx < -0.2 && wy < 0 ? R.water[3] : R.water[1];
        if (Math.abs(wx + 0.3) < 0.15 && Math.abs(wy + 0.3) < 0.3) c = R.water[5];
        p.set(x, y, c);
      } else {
        // the rim's capstones, lit from the left, each one marked
        const a = Math.atan2(ny, nx), k = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 14);
        const lit = -nx * 0.7 - ny * 0.5;
        let st = lit > 0.3 ? 6 : lit > -0.2 ? 5 : 4;
        if (Math.abs(((a + Math.PI) / (Math.PI * 2)) * 14 - k) < 0.08) st = 2;
        p.set(x, y, R.stone[st]);
      }
    }
  // the posts and the windlass with its rope
  const postH = 52 * s, py0 = base - ringH * 0.5;
  for (const side of [-1, 1]) {
    const x0 = Math.round(cx + side * (rx + 1 * s) - (side < 0 ? 3 * s : 0));
    for (let y = Math.round(py0 - postH); y < py0; y++) for (let x = x0; x < x0 + 3 * s; x++) p.set(x, y, R.wood[x === x0 ? 4 : x === x0 + 3 * s - 1 ? 1 : 2]);
  }
  const wy = Math.round(py0 - postH + 9 * s);
  for (let x = Math.round(cx - rx); x <= cx + rx; x++) for (let k = 0; k < 4 * s; k++) p.set(x, wy + k, k === 0 ? R.wood[4] : k >= 4 * s - 1 ? R.wood[1] : (x >> 1) % 2 ? R.thatch[3] : R.thatch[2]);
  for (let k = 0; k < 6 * s; k++) p.set(Math.round(cx + rx + 3 * s + k * 0.3), wy + 2 + k, R.iron[2]); // the crank
  for (let y = wy + 4 * s; y < top + iry * 0.2; y++) p.set(Math.round(cx + 2 * s), y, R.thatch[2]); // rope
  // the near half of the ring: stone courses round the drum, lit left, dark right
  for (let y = Math.floor(top); y <= base + ry * 0.3; y++)
    for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      const nx = (x + 0.5 - cx) / rx;
      if (Math.abs(nx) > 1) continue;
      const yBot = base + ry * Math.sqrt(1 - nx * nx) * 0.25, yTop = top + ry * Math.sqrt(1 - nx * nx);
      if (y < yTop || y > yBot) continue;
      const course = Math.floor((y - yTop) / (4 * s)), stone = Math.floor((Math.asin(Math.max(-1, Math.min(1, nx))) / Math.PI) * 9 + (course % 2) * 0.5);
      const joint = (y - yTop) % (4 * s) < 1 || Math.abs((Math.asin(Math.max(-1, Math.min(1, nx))) / Math.PI) * 9 + (course % 2) * 0.5 - stone) < 0.09;
      let st = nx < -0.45 ? 5 : nx < 0.25 ? 4 : nx < 0.7 ? 3 : 2;
      if (hash2(stone, course, 7, 9) < 0.3) st -= 1;
      if (y - yTop < 2 * s) st -= 1; // shade under the rim's lip
      p.set(x, y, joint ? R.stone[1] : R.stone[st]);
    }
  // the bucket on the rim
  const bx = Math.round(cx - rx * 0.6), by = Math.round(top + ry * 0.75);
  for (let y = by - 7 * s; y < by; y++) for (let x = bx - 4 * s; x < bx + 4 * s; x++) p.set(x, y, (y - by + 7 * s) % (3 * s) === 0 ? R.iron[1] : R.wood[x < bx - s ? 4 : x < bx + s ? 3 : 2]);
  for (let x = bx - 4 * s; x < bx + 4 * s; x++) p.set(x, by - 7 * s, R.wood[1]);
  // a little shingle roof over the windlass
  const ry0 = Math.round(py0 - postH - 10 * s), rw = rx + 6 * s;
  for (let y = ry0; y < ry0 + 11 * s; y++) {
    const t = (y - ry0) / (11 * s);
    for (let x = Math.round(cx - rw - t * 2 * s); x <= cx + rw + t * 2 * s; x++) {
      const course = Math.floor((y - ry0) / (3 * s)), off = (course % 2) * 2 * s;
      let st = y === ry0 ? 5 : (y - ry0) % (3 * s) === 3 * s - 1 ? 1 : 3;
      if ((x + off) % (5 * s) < 1) st = 2;
      if (y >= ry0 + 11 * s - 1) st = 0;
      p.set(x, y, R.wood[st]);
    }
  }
  return { pix: snap(p.outlined()), ax: Math.round(cx) + 1, ay: Math.round(base + ry * 0.25) + 1 };
}

/** A stone doorstep, lying on the ground in front of a door: worn in the middle, lit on its top edge. */
export function doorStep(w: number, A: number): Pix {
  const h = 4 * A, p = new Pix(w, h + A);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const edge = x === 0 || x === w - 1;
      let st = y === 0 ? 5 : y >= h - A ? 2 : 4;
      if (!edge && y > 0 && y < h - A && Math.abs(x - w / 2) < w * 0.25) st -= 1; // worn hollow
      if (edge) st -= 1;
      p.set(x, y, R.stone[st]);
    }
  for (let x = 1; x < w + 1; x++) for (let y = h; y < h + A; y++) p.set(Math.min(w - 1, x), y, R.ink[1]);
  return snap(p);
}

/** A soft-edged oval ground shadow (mask) centred dx, dy from the feet. */
export function ovalShadow(rx: number, ry: number, dx: number, dy: number): { w: number; h: number; data: Uint8Array; dx: number; dy: number } {
  const w = Math.ceil(rx * 2) + 1, h = Math.ceil(ry * 2) + 1, data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (((x - rx) / rx) ** 2 + ((y - ry) / ry) ** 2 <= 1) data[y * w + x] = 1;
  return { w, h, data, dx: Math.round(dx - rx), dy: Math.round(dy - ry) };
}
