/**
 * Built pieces for the 32 px art that are not buildings: a plank footbridge with its abutments,
 * posts and railings. Drawn with the same rules as everything else: palette ramps, light from the
 * top left, a lit upper edge and a shaded lower one, dark selective outline on standing parts.
 */
import { hash2 } from '../../world/rng';
import { Pix } from '../pixel';
import { R, snap } from './palette';

export interface BridgeArt {
  /** Deck, its side, the posts in the water and the stone abutments: lies on the ground (under figures). */
  deck: Pix;
  /** Railings along the far (north) and near (south) edge: stand up, sorted with the figures. */
  railN: Pix; railS: Pix;
  /** Where the railings go relative to the deck's top-left; the y of their foot for sorting. */
  railNAt: [number, number]; railSAt: [number, number]; footN: number; footS: number;
}

/** A plank bridge running along x: deck L px long and D px deep (across), at art scale A. */
export function bridgeArt(L: number, D: number, A: number, seed = 1): BridgeArt {
  const side = 2 * A, below = 6 * A;
  const deck = new Pix(L, D + side + below);
  const bw = 3 * A, sill = 2 * A;
  for (let y = 0; y < D; y++)
    for (let x = 0; x < L; x++) {
      // end sills: a log laid across
      if (x < sill || x >= L - sill) { const f = x < sill ? x : x - (L - sill); deck.set(x, y, R.bark[f === 0 ? 4 : f < sill - 1 ? 3 : 1]); continue; }
      const b = Math.floor((x - sill) / bw), bx = (x - sill) % bw;
      // boards a little uneven at their ends
      const ragTop = hash2(b, 0, seed, 1) < 0.3 ? 1 : 0, ragBot = hash2(b, 1, seed, 1) < 0.3 ? 1 : 0;
      if (y < ragTop || y >= D - ragBot) continue;
      if (bx === bw - 1) { deck.set(x, y, R.wood[0]); continue; }
      const tone = hash2(b, 2, seed, 1);
      let st = tone < 0.3 ? 2 : tone < 0.85 ? 3 : 4;
      if (y === ragTop) st += 1;
      if (bx === 0) st += 1;
      if (y >= D - 2) st -= 1;
      if (hash2(b, Math.floor(y / 3), seed, 2) < 0.05) st -= 1; // a knot or a worn patch
      if ((y === Math.round(D * 0.22) || y === Math.round(D * 0.78)) && bx === 1) { deck.set(x, y, R.iron[1]); continue; } // nail heads over the beams
      deck.set(x, y, R.wood[Math.max(0, Math.min(6, st))]);
    }
  // the side of the deck: a beam with its lit top edge
  for (let y = D; y < D + side; y++) for (let x = 0; x < L; x++) deck.set(x, y, R.wood[y === D ? 3 : 1]);
  // stone abutments at both ends, posts in the water between
  const abut = 7 * A;
  for (let y = D + side; y < D + side + below; y++)
    for (let x = 0; x < L; x++) {
      const yy = y - D - side;
      if (x < abut || x >= L - abut) {
        const xs = x < abut ? x : x - (L - abut), course = Math.floor(yy / (2 * A)), off = course % 2 ? A * 2 : 0, k = Math.floor((xs + off) / (3 * A));
        const joint = yy % (2 * A) === 2 * A - 1 || (xs + off) % (3 * A) === 3 * A - 1;
        deck.set(x, y, joint ? R.stone[0] : R.stone[(hash2(k, course, seed, 3) < 0.5 ? 2 : 3) + ((xs + off) % (3 * A) === 0 ? 1 : 0)]);
        continue;
      }
    }
  const posts = [Math.round(L / 2 - A)];
  if (L > 40 * A) posts.push(Math.round(L / 3), Math.round((2 * L) / 3));
  for (const px of posts)
    for (let y = D + side; y < D + side + below - A; y++)
      for (let x = px; x < px + 2 * A; x++) deck.set(x, y, R.wood[x === px ? 3 : 1]);
  for (const px of posts) for (let x = px - A; x < px + 3 * A; x++) deck.set(x, D + side + below - A, R.water[5]); // ripple round the post

  // railings: posts and two rails, lit from the left and from above
  const rail = (len: number): Pix => {
    const h = 10 * A, p = new Pix(len, h);
    const step = 11 * A;
    for (let px = 0; px < len; px += step) {
      const x0 = Math.min(px, len - 2 * A);
      for (let y = 0; y < h; y++) for (let x = x0; x < x0 + 2 * A; x++) p.set(x, y, R.wood[x === x0 ? 4 : 2]);
    }
    for (const [y0, th] of [[0, 2 * A], [Math.round(h * 0.5), A]] as const)
      for (let y = y0; y < y0 + th; y++) for (let x = 0; x < len; x++) p.set(x, y, R.wood[y === y0 ? 5 : 2]);
    return snap(p.outlined());
  };
  const rlen = L - 2 * sill;
  const railN = rail(rlen), railS = rail(rlen);
  const rh = railN.h;
  return {
    deck: snap(deck), railN, railS,
    railNAt: [sill - 1, -rh + 2 * A], railSAt: [sill - 1, D - rh + A],
    footN: 2 * A, footS: D + A,
  };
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
