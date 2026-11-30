import { Structure } from '../world/types';
import { mulberry32 } from '../world/rng';
import { PAL } from './palette';
import { OUTLINE, Pix, RGB } from './pixel';

/**
 * Pixel-art buildings, all drawn in code. Houses are assembled from a random spec
 * (size, wall material, roof material and shape, door, windows, chimneys, extras),
 * so no two houses in a village look the same. Sprites are cached per structure.
 */

type Rnd = () => number;
const ri = (r: Rnd, a: number, b: number) => a + Math.floor(r() * (b - a + 1));
const pick = <T,>(r: Rnd, a: T[]): T => a[Math.floor(r() * a.length)];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const dk = (c: RGB, f = 0.78): RGB => [c[0] * f, c[1] * f, c[2] * f];
const lt = (c: RGB, d = 34): RGB => [Math.min(255, c[0] + d), Math.min(255, c[1] + d), Math.min(255, c[2] + d * 0.8)];

export type Theme = 'meadow' | 'forest' | 'snow' | 'desert' | 'coast' | 'town';

type WallMat = 'timber' | 'plank' | 'painted' | 'log' | 'stone' | 'adobe' | 'brick';
type RoofMat = 'tile' | 'thatch' | 'slate' | 'shingle' | 'moss' | 'flat';
type RoofForm = 'side' | 'hip' | 'cross' | 'gable';

interface Spec {
  w: number; h: number; storeys: 1 | 2;
  wall: WallMat; roof: RoofMat; form: RoofForm;
  wallTint: RGB; roofTint: RGB; shutter: RGB | null;
  arched: boolean; porch: boolean; flowers: boolean; ivy: boolean; lantern: boolean;
  chimneys: number; snow: boolean;
  sign?: 'mug' | 'anvil' | 'bag';
}

// ------------------------------------------------------------------ palettes
const ROOF_TINTS: Record<RoofMat, RGB[]> = {
  tile: [[196, 70, 52], [214, 112, 56], [168, 60, 56], [190, 96, 70]],
  thatch: [[196, 160, 86], [180, 146, 76], [206, 174, 100]],
  slate: [[86, 98, 128], [72, 82, 104], [100, 104, 120]],
  shingle: [[132, 90, 60], [112, 78, 54], [150, 104, 68]],
  moss: [[92, 120, 70], [78, 108, 64]],
  flat: [[204, 170, 120]],
};
const WALL_TINTS: Record<WallMat, RGB[]> = {
  timber: [[236, 222, 190], [226, 210, 176], [240, 232, 214]],
  plank: [[168, 118, 74], [150, 104, 66], [186, 136, 88]],
  painted: [[110, 150, 196], [214, 206, 188], [180, 90, 80], [120, 160, 120]],
  log: [[150, 104, 64], [134, 92, 58]],
  stone: [[170, 166, 160], [160, 152, 140], [182, 176, 168]],
  adobe: [[220, 184, 136], [208, 168, 120], [230, 200, 156]],
  brick: [[178, 92, 70], [160, 84, 66]],
};
const SHUTTERS: RGB[] = [[70, 110, 70], [70, 90, 150], [150, 60, 50], [120, 84, 50], [200, 170, 70]];
const BEAM: RGB = [92, 60, 40];
const GLASS: RGB = [108, 150, 196], GLASS_D: RGB = [70, 100, 146], GLINT: RGB = [236, 246, 255];

const THEMES: Record<Theme, { walls: WallMat[]; roofs: RoofMat[] }> = {
  meadow: { walls: ['timber', 'timber', 'plank', 'stone', 'painted'], roofs: ['tile', 'tile', 'thatch', 'shingle'] },
  forest: { walls: ['plank', 'log', 'timber', 'log'], roofs: ['shingle', 'moss', 'thatch'] },
  snow: { walls: ['log', 'stone', 'plank'], roofs: ['slate', 'shingle'] },
  desert: { walls: ['adobe', 'adobe', 'stone'], roofs: ['flat', 'flat', 'tile'] },
  coast: { walls: ['painted', 'plank', 'stone'], roofs: ['slate', 'tile', 'shingle'] },
  town: { walls: ['timber', 'stone', 'brick', 'timber', 'painted'], roofs: ['tile', 'slate', 'tile'] },
};

function randomSpec(r: Rnd, theme: Theme, w: number, h: number): Spec {
  const th = THEMES[theme];
  const wall = pick(r, th.walls), roof = pick(r, th.roofs);
  return {
    w, h, storeys: h >= 3 && r() < 0.6 ? 2 : 1,
    wall, roof, form: roof === 'flat' ? 'side' : w <= 3 ? pick(r, ['gable', 'gable', 'side', 'hip', 'cross']) : pick(r, ['side', 'hip', 'hip', 'cross', 'cross', 'gable']),
    wallTint: pick(r, WALL_TINTS[wall]), roofTint: pick(r, ROOF_TINTS[roof]),
    shutter: r() < 0.55 ? pick(r, SHUTTERS) : null,
    arched: r() < 0.35, porch: r() < 0.35, flowers: r() < 0.6, ivy: r() < 0.25, lantern: r() < 0.4,
    chimneys: roof === 'flat' ? 0 : r() < 0.2 ? 2 : 1, snow: theme === 'snow',
  };
}

// ------------------------------------------------------------------ walls
function drawWall(p: Pix, x0: number, x1: number, y0: number, y1: number, s: Spec, r: Rnd): void {
  const base = s.wallTint;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      let c = base;
      switch (s.wall) {
        case 'plank': case 'painted': {
          const row = Math.floor((y - y0) / 3);
          c = (y - y0) % 3 === 2 ? dk(base, 0.72) : row % 2 ? dk(base, 0.93) : base;
          if ((x * 7 + row * 13) % 23 === 0) c = dk(base, 0.8);
          break;
        }
        case 'log': {
          const ly = (y - y0) % 4;
          c = ly === 0 ? lt(base, 20) : ly === 3 ? dk(base, 0.66) : base;
          if (x === x0 || x === x1) c = ly === 3 ? dk(base, 0.6) : [196, 156, 106]; // log ends
          break;
        }
        case 'stone': case 'brick': {
          const bh = s.wall === 'brick' ? 3 : 4, bw = s.wall === 'brick' ? 6 : 7;
          const row = Math.floor((y - y0) / bh), off = row % 2 ? Math.floor(bw / 2) : 0;
          const col = Math.floor((x + off) / bw);
          const shade = 0.88 + ((col * 31 + row * 17) % 5) * 0.04;
          c = dk(base, shade);
          if ((y - y0) % bh === bh - 1 || (x + off) % bw === 0) c = dk(base, 0.66);
          break;
        }
        case 'adobe':
          c = (x * 13 + y * 7) % 29 === 0 ? dk(base, 0.86) : base;
          break;
        default: // timber: plaster with dark beams
          c = (x * 11 + y * 5) % 31 === 0 ? dk(base, 0.94) : base;
      }
      p.set(x, y, c);
    }
  if (s.wall === 'timber') {
    const bays = Math.max(1, Math.round((x1 - x0) / 14));
    for (let k = 0; k <= bays; k++) {
      const bx = Math.round(x0 + ((x1 - x0) * k) / bays);
      p.rect(bx, y0, Math.min(x1, bx + 1), y1, BEAM);
    }
    const mid = s.storeys === 2 ? Math.round((y0 + y1) / 2) : y0 + 2;
    p.rect(x0, mid, x1, mid + 1, BEAM);
    p.rect(x0, y0, x1, y0 + 1, BEAM);
    // a diagonal brace in a random bay
    if (r() < 0.7) {
      const k = ri(r, 0, bays - 1);
      const a = Math.round(x0 + ((x1 - x0) * k) / bays) + 2, b = Math.round(x0 + ((x1 - x0) * (k + 1)) / bays) - 1;
      for (let x = a; x <= b; x++) { const y = Math.round(mid + 2 + ((x - a) / Math.max(1, b - a)) * (y1 - mid - 6)); p.set(x, y, BEAM); p.set(x, y + 1, BEAM); }
    }
  }
  // stone foundation
  if (s.wall !== 'stone' && s.wall !== 'brick' && s.wall !== 'log')
    for (let x = x0; x <= x1; x++) for (let y = y1 - 2; y <= y1; y++) p.set(x, y, (x + (y % 2) * 2) % 5 === 0 ? [96, 92, 100] : y === y1 - 2 ? [168, 164, 170] : [134, 130, 140]);
  // soft shadow under the eaves
  for (let x = x0; x <= x1; x++) { p.set(x, y0, dk(pixel(p, x, y0), 0.6)); p.set(x, y0 + 1, dk(pixel(p, x, y0 + 1), 0.78)); }
}

function pixel(p: Pix, x: number, y: number): RGB {
  const i = (y * p.w + x) * 4;
  return [p.data[i], p.data[i + 1], p.data[i + 2]];
}

// ------------------------------------------------------------------ roofs
function roofColor(s: Spec, x: number, y: number, y0: number, y1: number, plane: number): RGB {
  const base = s.roofTint;
  const t = (y - y0) / Math.max(1, y1 - y0);
  let c = mix(lt(base, 26), dk(base, 0.82), t * 0.8); // lighter near the ridge
  if (plane < 0) c = lt(c, 14); else if (plane > 0) c = dk(c, 0.82);
  const ry = y - y0;
  switch (s.roof) {
    case 'tile': {
      const row = Math.floor(ry / 4), off = row % 2 ? 2 : 0;
      if (ry % 4 === 3) c = dk(c, 0.7);
      else if ((x + off) % 4 === 0 && ry % 4 >= 1) c = dk(c, 0.84);
      else if (ry % 4 === 0) c = lt(c, 12);
      break;
    }
    case 'slate': {
      const row = Math.floor(ry / 3), off = row % 2 ? 3 : 0;
      if (ry % 3 === 2) c = dk(c, 0.72);
      else if ((x + off) % 6 === 0) c = dk(c, 0.82);
      break;
    }
    case 'shingle': case 'moss': {
      const row = Math.floor(ry / 3), off = (row * 5) % 7;
      if (ry % 3 === 2) c = dk(c, 0.7);
      else if ((x + off) % 5 === 0) c = dk(c, 0.82);
      else if ((x * 3 + row * 11) % 17 === 0) c = lt(c, 16);
      if (s.roof === 'moss' && (x * 7 + y * 3) % 11 === 0) c = [70, 120, 60];
      break;
    }
    case 'thatch': {
      const streak = (x * 5 + Math.floor(ry / 2) * 3) % 7;
      if (streak === 0) c = dk(c, 0.78);
      else if (streak === 3) c = lt(c, 18);
      if (ry % 6 === 5) c = dk(c, 0.84);
      break;
    }
    case 'flat':
      c = (x + y) % 9 === 0 ? dk(base, 0.9) : base;
      break;
  }
  return c;
}

/** Side-gable or hip roof: a slope facing the viewer, ridge on top. */
function drawRoof(p: Pix, x0: number, x1: number, y0: number, y1: number, s: Spec): void {
  const inset = s.form === 'hip' ? Math.round((y1 - y0) * 0.55) : 0;
  for (let y = y0; y <= y1; y++) {
    const t = (y - y0) / Math.max(1, y1 - y0);
    const a = x0 + Math.round(inset * (1 - t)), b = x1 - Math.round(inset * (1 - t));
    for (let x = a; x <= b; x++) {
      const plane = s.form === 'hip' && x < a + (y1 - y) * 0.6 ? -1 : s.form === 'hip' && x > b - (y1 - y) * 0.6 ? 1 : 0;
      p.set(x, y, roofColor(s, x, y, y0, y1, plane));
    }
    // bargeboards: light on the left, dark on the right
    if (s.roof !== 'flat') { p.set(a, y, lt(s.roofTint, 40)); p.set(b, y, dk(s.roofTint, 0.6)); }
  }
  if (s.roof === 'flat') {
    // parapet
    for (let x = x0; x <= x1; x++) { p.set(x, y0, lt(s.wallTint, 20)); p.set(x, y0 + 1, s.wallTint); p.set(x, y1, dk(s.wallTint, 0.7)); }
    for (let y = y0; y <= y1; y++) { p.set(x0, y, lt(s.wallTint, 10)); p.set(x1, y, dk(s.wallTint, 0.8)); }
  } else {
    // ridge cap and eave line
    for (let x = x0 + inset; x <= x1 - inset; x++) { p.set(x, y0, lt(s.roofTint, 50)); p.set(x, y0 + 1, lt(s.roofTint, 24)); }
    for (let x = x0; x <= x1; x++) p.set(x, y1, dk(s.roofTint, 0.55));
  }
}

/** A gable facing the viewer, sitting on the main roof (cross-gable house). */
function drawCrossGable(p: Pix, cx: number, gw: number, yEave: number, yTop: number, s: Spec, r: Rnd): void {
  const gh = Math.round(gw / 2);
  const apex = yEave - gh;
  // its own roof running back to the main ridge: light left plane, dark right plane
  const hw0 = Math.round(gw / 2);
  for (let y = yTop + 2; y <= apex; y++)
    for (let x = cx - hw0; x <= cx + hw0; x++) {
      const plane = x < cx ? -1 : x > cx ? 1 : 0;
      let c = roofColor(s, x, y, yTop, yEave, plane);
      if (x === cx) c = lt(s.roofTint, 40);
      if (x === cx - hw0) c = lt(s.roofTint, 30);
      if (x === cx + hw0) c = dk(s.roofTint, 0.55);
      p.set(x, y, c);
    }
  // gable wall (triangle) with a little window
  for (let y = apex; y <= yEave; y++) {
    const hw = (y - apex);
    for (let x = cx - hw; x <= cx + hw; x++) {
      if (Math.abs(x - cx) >= hw - 1) p.set(x, y, Math.abs(x - cx) === hw ? dk(s.roofTint, 0.55) : lt(s.roofTint, 30));
      else p.set(x, y, s.wall === 'timber' || s.wall === 'stone' ? lt(s.wallTint, 6) : s.wallTint);
    }
  }
  if (gh >= 7) {
    const wy = yEave - Math.round(gh * 0.6);
    if (r() < 0.5) { // round window
      for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) if (x * x + y * y <= 5) p.set(cx + x, wy + y, x * x + y * y >= 4 ? BEAM : GLASS);
      p.set(cx - 1, wy - 1, GLINT);
    } else window1(p, cx - 2, wy - 2, 4, 4, null);
  }
}

// ------------------------------------------------------------------ details
function window1(p: Pix, x: number, y: number, w: number, h: number, shutter: RGB | null): void {
  p.rect(x - 1, y - 1, x + w, y + h, [70, 48, 34]);
  p.rect(x, y, x + w - 1, y + h - 1, GLASS);
  p.rect(x, y + Math.floor(h / 2), x + w - 1, y + Math.floor(h / 2), [70, 48, 34]);
  p.rect(x + Math.floor(w / 2), y, x + Math.floor(w / 2), y + h - 1, [70, 48, 34]);
  p.set(x, y, GLINT);
  for (let k = 0; k < w; k++) p.set(x + k, y + h - 1, GLASS_D);
  if (shutter) {
    p.rect(x - 3, y - 1, x - 2, y + h, shutter); p.rect(x + w + 1, y - 1, x + w + 2, y + h, shutter);
    p.rect(x - 3, y + Math.floor(h / 2), x - 2, y + Math.floor(h / 2), dk(shutter, 0.7));
    p.rect(x + w + 1, y + Math.floor(h / 2), x + w + 2, y + Math.floor(h / 2), dk(shutter, 0.7));
  }
}

function flowerBox(p: Pix, x: number, y: number, w: number, r: Rnd): void {
  p.rect(x - 1, y, x + w, y + 1, [120, 78, 48]);
  const cols: RGB[] = [[240, 90, 110], [250, 210, 80], [250, 250, 250], [170, 120, 240]];
  for (let k = 0; k < w; k++) p.set(x + k, y - 1, k % 2 ? [70, 150, 70] : pick(r, cols));
}

function door(p: Pix, x: number, yBottom: number, w: number, h: number, s: Spec): void {
  const top = yBottom - h + 1;
  const wood: RGB = s.wall === 'plank' || s.wall === 'log' ? [96, 62, 40] : [128, 82, 50];
  // frame
  p.rect(x - 1, top - 1, x + w, yBottom, [64, 42, 30]);
  for (let y = top; y <= yBottom; y++)
    for (let xx = x; xx < x + w; xx++) {
      if (s.arched && y < top + 2) {
        const d = Math.abs(xx - (x + (w - 1) / 2));
        if (d > (w - 1) / 2 - (top + 2 - y) + 0.5) { p.set(xx, y, [64, 42, 30]); continue; }
      }
      p.set(xx, y, (xx - x) % 3 === 2 ? dk(wood, 0.75) : wood);
    }
  p.set(x + w - 2, yBottom - Math.floor(h / 2), [240, 200, 90]);
  // doorstep
  p.rect(x - 1, yBottom, x + w, yBottom, [150, 146, 150]);
}

function chimney(p: Pix, x: number, y0: number, y1: number, s: Spec): void {
  const c: RGB = s.wall === 'brick' ? [168, 84, 64] : [150, 146, 150];
  for (let y = y0; y <= y1; y++)
    for (let xx = x; xx < x + 5; xx++) {
      let col = xx === x + 4 ? dk(c, 0.72) : (y - y0) % 3 === 2 ? dk(c, 0.82) : c;
      if (xx === x) col = lt(c, 20);
      p.set(xx, y, col);
    }
  p.rect(x - 1, y0, x + 5, y0 + 1, dk(c, 0.6));
  p.rect(x, y0 - 1, x + 4, y0 - 1, [40, 36, 40]);
  if (s.snow) p.rect(x - 1, y0 - 1, x + 5, y0, PAL.sn1);
}

function snowOnRoof(p: Pix, x0: number, x1: number, y0: number, y1: number, r: Rnd): void {
  const depth = y0 + Math.round((y1 - y0) * 0.45);
  for (let x = x0; x <= x1; x++) {
    const d = depth + ((x * 7) % 5 === 0 ? ri(r, 0, 3) : 0) + Math.round(Math.sin(x * 0.7) * 1.2);
    for (let y = y0; y <= d; y++) if (p.alpha(x, y)) p.set(x, y, y === d || (x * 13 + y * 7) % 23 === 0 ? PAL.sn2 : PAL.sn1);
  }
  // icicles along the eave
  for (let x = x0 + 2; x < x1; x += ri(r, 3, 6)) { p.set(x, y1 + 1, [200, 230, 250]); if (r() < 0.5) p.set(x, y1 + 2, [200, 230, 250]); }
}

// ------------------------------------------------------------------ house
function house(r: Rnd, s: Spec): Pix {
  const W = s.w * 16;
  const wallH = s.storeys === 2 ? 34 : 22;
  const roofH = s.roof === 'flat' ? 10 : Math.round(s.h * 16 * 0.72);
  const top = 6; // room for chimneys / spires
  const H = top + roofH + wallH - 2;
  const p = new Pix(W, H);
  const wy0 = top + roofH - 2, wy1 = H - 1;

  drawWall(p, 1, W - 2, wy0, wy1, s, r);
  // chimneys go behind the roof
  const chimneyXs: number[] = [];
  for (let k = 0; k < s.chimneys; k++) chimneyXs.push(k === 0 ? ri(r, Math.round(W * 0.58), W - 12) : ri(r, 6, Math.round(W * 0.35)));
  for (const cx of chimneyXs) chimney(p, cx, top - 2 + ri(r, 0, 3), top + Math.round(roofH * 0.5), s);
  drawRoof(p, 0, W - 1, top, top + roofH - 1, s);
  for (const cx of chimneyXs) chimney(p, cx, top - 2, top + 2, s); // chimney top pokes out above the ridge
  if (s.form === 'gable' && s.roof !== 'flat') drawCrossGable(p, Math.round(W / 2) - 0.5 + 0.5, W - 4 - ((W - 4) % 2), top + roofH - 1, top, s, r);
  if (s.form === 'cross' && s.roof !== 'flat') {
    const gw = Math.min(W - 10, ri(r, 14, 22));
    const gcx = pick(r, [Math.round(W / 2), Math.round(W * 0.3), Math.round(W * 0.7)]);
    drawCrossGable(p, Math.max(gw / 2 + 2, Math.min(W - gw / 2 - 3, gcx)), gw, top + roofH - 1, top, s, r);
  }
  if (s.snow) snowOnRoof(p, 0, W - 1, top, top + roofH - 1, r);

  // door and windows
  const doorW = s.sign === 'mug' ? 8 : 6, doorH = s.arched ? 12 : 11;
  const dx = Math.round(W / 2 - doorW / 2) + (s.w >= 4 ? pick(r, [-10, 0, 10]) : 0);
  const floorY = wy1 - 2;
  const slots: number[] = [];
  for (let x = 6; x <= W - 12; x += 13) if (x + 8 < dx - 2 || x > dx + doorW + 3) slots.push(x);
  const rowY = s.storeys === 2 ? [wy0 + 6, wy0 + 19] : [wy0 + 6];
  rowY.forEach((y, rowIdx) => {
    const xs = rowIdx === 0 && s.storeys === 2 ? Array.from({ length: Math.floor((W - 12) / 13) }, (_, k) => 7 + k * 13) : slots;
    for (const x of xs) {
      if (x + 7 > W - 3) continue;
      window1(p, x + 1, y, 5, 5, s.shutter);
      if (s.flowers && rowIdx === rowY.length - 1 && r() < 0.7) flowerBox(p, x + 1, y + 6, 5, r);
    }
  });
  door(p, dx, floorY, doorW, doorH, s);
  if (s.porch) {
    const py = floorY - doorH - 2;
    p.rect(dx - 3, py, dx + doorW + 2, py + 2, dk(s.roofTint, 0.9));
    p.rect(dx - 3, py, dx + doorW + 2, py, lt(s.roofTint, 30));
    p.rect(dx - 3, py + 3, dx - 3, floorY, BEAM); p.rect(dx + doorW + 2, py + 3, dx + doorW + 2, floorY, BEAM);
  }
  if (s.lantern) { const lx = dx + doorW + (s.porch ? 4 : 2); p.rect(lx, floorY - 9, lx + 1, floorY - 8, [250, 210, 90]); p.set(lx, floorY - 10, [40, 36, 40]); }
  if (s.ivy) {
    const ix = r() < 0.5 ? 2 : W - 6;
    for (let y = wy1 - 2; y > wy0 + ri(r, 2, 8); y--) for (let k = 0; k < 4; k++) if ((y * 3 + k * 5) % 4 !== 0) p.set(ix + k, y, (y + k) % 3 ? [70, 130, 60] : [110, 170, 80]);
  }
  if (s.sign) {
    const sx = dx + doorW + 4, sy = floorY - doorH - 2;
    p.rect(sx, sy, sx + 6, sy, BEAM);
    p.rect(sx + 1, sy + 1, sx + 6, sy + 7, [176, 128, 78]); p.rect(sx + 1, sy + 1, sx + 6, sy + 1, [206, 160, 100]);
    const ic: RGB = s.sign === 'mug' ? [250, 210, 80] : s.sign === 'anvil' ? [60, 60, 70] : [200, 160, 90];
    if (s.sign === 'mug') { p.rect(sx + 2, sy + 3, sx + 4, sy + 6, ic); p.set(sx + 5, sy + 4, ic); p.set(sx + 2, sy + 3, [255, 255, 255]); }
    else if (s.sign === 'anvil') { p.rect(sx + 2, sy + 3, sx + 5, sy + 4, ic); p.rect(sx + 3, sy + 5, sx + 4, sy + 6, ic); }
    else { p.rect(sx + 2, sy + 4, sx + 5, sy + 6, ic); p.set(sx + 3, sy + 3, ic); }
  }
  return p.outlined();
}

// ------------------------------------------------------------------ special buildings
function smithy(r: Rnd, theme: Theme): Pix {
  const s = randomSpec(r, theme, 4, 3);
  Object.assign(s, { wall: 'stone', wallTint: [150, 146, 140], roof: theme === 'desert' ? 'tile' : 'shingle', roofTint: [96, 84, 80], form: 'side', storeys: 1, chimneys: 0, porch: false, sign: 'anvil', flowers: false });
  const p = house(r, s);
  // open forge on the right with a glowing hearth and an anvil
  const W = p.w, H = p.h;
  const x0 = W - 26, y0 = H - 18;
  p.rect(x0, y0, W - 4, H - 3, [34, 26, 30]);
  p.rect(x0 + 2, H - 9, x0 + 10, H - 4, [120, 110, 110]);
  p.rect(x0 + 3, H - 8, x0 + 9, H - 6, [255, 140, 40]); p.rect(x0 + 4, H - 7, x0 + 8, H - 7, [255, 220, 120]);
  p.rect(x0 + 14, H - 8, x0 + 19, H - 7, [70, 70, 80]); p.rect(x0 + 15, H - 6, x0 + 17, H - 4, [70, 70, 80]);
  // big chimney
  p.rect(x0 + 2, 0, x0 + 8, y0 - 2, [120, 116, 120]); p.rect(x0 + 8, 0, x0 + 8, y0 - 2, [90, 86, 92]); p.rect(x0 + 1, 0, x0 + 9, 1, [70, 66, 72]);
  return p;
}

function shop(r: Rnd, theme: Theme): Pix {
  const s = randomSpec(r, theme, 4, 3);
  Object.assign(s, { storeys: 1, porch: false, sign: 'bag', form: s.roof === 'flat' ? 'side' : 'cross' });
  const p = house(r, s);
  // striped awning across the front
  const stripe = pick(r, [[204, 56, 52], [66, 112, 210], [64, 140, 80], [220, 150, 40]] as RGB[]);
  const y = p.h - 19;
  for (let x = 3; x < p.w - 3; x++) for (let k = 0; k < 4; k++) p.set(x, y + k, Math.floor(x / 4) % 2 ? stripe : [244, 240, 230]);
  for (let x = 3; x < p.w - 3; x += 4) p.set(x + 1, y + 4, Math.floor(x / 4) % 2 ? stripe : [244, 240, 230]);
  // crates of goods under the awning
  for (const cx of [5, p.w - 12]) { p.rect(cx, p.h - 7, cx + 6, p.h - 2, [176, 128, 78]); p.rect(cx, p.h - 7, cx + 6, p.h - 7, [210, 168, 110]); p.set(cx + 2, p.h - 8, [230, 70, 60]); p.set(cx + 4, p.h - 8, [250, 200, 60]); }
  return p;
}

function chapel(r: Rnd, theme: Theme): Pix {
  const W = 48, H = 92;
  const p = new Pix(W, H);
  const stone: RGB = theme === 'desert' ? [222, 196, 150] : [176, 172, 168];
  const roofT: RGB = theme === 'snow' ? [80, 92, 120] : pick(r, [[80, 92, 120], [168, 60, 56], [96, 84, 80]] as RGB[]);
  const s: Spec = { ...randomSpec(r, theme, 3, 4), wall: 'stone', wallTint: stone, roof: 'slate', roofTint: roofT, storeys: 2 };
  // nave
  drawWall(p, 2, W - 3, 54, H - 1, s, r);
  drawRoof(p, 0, W - 1, 34, 55, s);
  if (theme === 'snow') snowOnRoof(p, 0, W - 1, 34, 55, r);
  // bell tower in front, rising above
  const tx0 = 14, tx1 = 33;
  drawWall(p, tx0, tx1, 24, H - 1, s, r);
  for (let y = 0; y <= 24; y++) {
    const hw = (y / 24) * 12;
    for (let x = Math.floor(23.5 - hw); x <= Math.ceil(23.5 + hw); x++) p.set(x, y, x < 22 ? lt(roofT, 30) : x < 25 ? roofT : dk(roofT, 0.7));
  }
  p.rect(23, 0, 24, 1, [250, 210, 80]);
  // belfry opening with the bell
  p.rect(19, 30, 28, 38, [30, 24, 34]); p.rect(22, 32, 25, 36, [220, 180, 70]); p.rect(21, 36, 26, 36, [190, 150, 50]);
  // rose window + arched door
  for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) if (x * x + y * y <= 10) p.set(23 + x, 50 + y, x * x + y * y >= 8 ? [70, 48, 34] : (x + y) % 2 ? [200, 80, 90] : [90, 130, 210]);
  door(p, 20, H - 3, 8, 14, { ...s, arched: true });
  return p.outlined();
}

function barn(r: Rnd, theme: Theme): Pix {
  const s = randomSpec(r, theme, 5, 3);
  Object.assign(s, { wall: 'painted', wallTint: pick(r, [[168, 58, 50], [150, 70, 50], [120, 90, 60]] as RGB[]), roof: theme === 'snow' ? 'slate' : 'shingle', roofTint: [96, 74, 60], form: 'side', storeys: 2, chimneys: 0, porch: false, flowers: false, shutter: null, lantern: false });
  const p = house(r, s);
  // big double door with white cross braces, hay loft
  const cx = Math.round(p.w / 2), H = p.h;
  p.rect(cx - 10, H - 22, cx + 9, H - 3, [96, 52, 40]);
  for (const [a, b] of [[cx - 10, cx - 1], [cx, cx + 9]]) {
    for (let x = a; x <= b; x++) { const t = (x - a) / (b - a); p.set(x, H - 22 + Math.round(t * 19), [236, 230, 220]); p.set(x, H - 3 - Math.round(t * 19), [236, 230, 220]); }
    p.rect(a, H - 22, b, H - 22, [236, 230, 220]); p.rect(a, H - 3, b, H - 3, [236, 230, 220]); p.rect(a, H - 22, a, H - 3, [236, 230, 220]); p.rect(b, H - 22, b, H - 3, [236, 230, 220]);
  }
  p.rect(cx - 4, H - 33, cx + 3, H - 26, [40, 30, 30]); p.rect(cx - 3, H - 29, cx + 2, H - 26, [220, 190, 90]);
  return p;
}

/** Big walled castle seen from the front: corner towers, curtain walls, gatehouse and a keep. */
function bigCastle(r: Rnd): Pix {
  const W = 192, H = 176;
  const p = new Pix(W, H);
  const ST = { l: [196, 194, 206] as RGB, m: [160, 158, 176] as RGB, d: [118, 116, 138] as RGB, k: [88, 86, 106] as RGB };
  const roofT = pick(r, [[66, 90, 190], [176, 56, 56], [80, 70, 110]] as RGB[]);
  const stone = (x0: number, y0: number, x1: number, y1: number, shade = 0) => {
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const row = Math.floor((y - y0) / 5);
        let c = shade < 0 ? ST.l : shade > 0 ? ST.d : ST.m;
        if ((y - y0) % 5 === 4) c = ST.k;
        else if ((x + (row % 2 ? 5 : 0)) % 10 === 0) c = ST.k;
        else if ((y - y0) % 5 === 0 && shade <= 0) c = lt(c, 16);
        p.set(x, y, c);
      }
  };
  const crenel = (x0: number, x1: number, y: number) => { for (let x = x0; x <= x1; x += 5) { p.rect(x, y, Math.min(x + 2, x1), y + 3, ST.m); p.rect(x, y, Math.min(x + 2, x1), y, ST.l); } };
  const walkway = (x0: number, x1: number, y0: number, y1: number) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) p.set(x, y, (x + y) % 6 === 0 ? ST.d : [178, 172, 160]); };
  const cone = (cx: number, top: number, bot: number, half: number) => {
    for (let y = top; y <= bot; y++) {
      const hw = ((y - top) / (bot - top)) * half;
      for (let x = Math.floor(cx - hw); x <= Math.ceil(cx + hw); x++) {
        const dx = x - cx;
        let c = dx < -2 ? lt(roofT, 40) : dx < 3 ? roofT : dk(roofT, 0.66);
        if ((y - top) % 4 === 3) c = dk(c, 0.82);
        p.set(x, y, c);
      }
    }
    p.rect(Math.round(cx), top - 6, Math.round(cx), top, [40, 36, 40]);
    p.rect(Math.round(cx) + 1, top - 6, Math.round(cx) + 5, top - 4, [220, 50, 50]);
  };
  const tower = (cx: number, top: number, bottom: number, half: number) => {
    stone(cx - half, top, cx - Math.round(half / 3), bottom, -1);
    stone(cx - Math.round(half / 3), top, cx + Math.round(half / 3), bottom, 0);
    stone(cx + Math.round(half / 3), top, cx + half, bottom, 1);
    crenel(cx - half - 1, cx + half + 1, top - 4);
    cone(cx, top - 26, top - 3, half + 3);
    p.rect(cx - 1, top + 12, cx + 1, top + 18, [30, 26, 34]);
    p.rect(cx - 1, top + 30, cx + 1, top + 36, [30, 26, 34]);
  };
  // courtyard floor (seen over the front wall)
  for (let y = 40; y < 140; y++) for (let x = 16; x < W - 16; x++) p.set(x, y, (Math.floor(x / 6) + Math.floor(y / 4)) % 2 ? [150, 146, 136] : [138, 132, 124]);
  // back wall + keep
  stone(16, 30, W - 17, 58, 0); crenel(16, W - 17, 26); walkway(16, W - 17, 30, 34);
  stone(66, 6, 126, 96, 0);
  stone(66, 6, 80, 96, -1); stone(112, 6, 126, 96, 1);
  crenel(64, 128, 2);
  for (const wx of [76, 92, 108]) { p.rect(wx, 30, wx + 5, 40, [30, 26, 34]); p.rect(wx + 1, 31, wx + 4, 39, [250, 210, 90]); }
  p.rect(88, 70, 104, 96, [40, 34, 40]);
  for (const bx of [70, 116]) { p.rect(bx, 46, bx + 6, 66, [196, 40, 50]); p.rect(bx + 6, 46, bx + 6, 66, [140, 24, 36]); p.rect(bx + 2, 54, bx + 4, 56, [250, 210, 80]); }
  // side walls running back
  for (const [x0, x1] of [[16, 28], [W - 29, W - 17]]) { stone(x0, 30, x1, 150, x0 < 50 ? -1 : 1); walkway(x0 + 2, x1 - 2, 30, 150); }
  // front wall with gatehouse
  stone(16, 132, W - 17, H - 1, 0); crenel(16, W - 17, 128); walkway(16, W - 17, 132, 136);
  const gx = Math.round(W / 2);
  stone(gx - 26, 110, gx + 25, H - 1, 0); crenel(gx - 27, gx + 26, 106);
  p.rect(gx - 12, H - 30, gx + 11, H - 1, [24, 20, 28]);
  for (let y = H - 40; y < H - 29; y++) { const hw = Math.sqrt(Math.max(0, 144 - (y - (H - 29)) ** 2)); for (let x = Math.round(gx - hw); x <= Math.round(gx + hw - 1); x++) p.set(x, y, [24, 20, 28]); }
  for (let x = gx - 11; x < gx + 11; x += 3) p.rect(x, H - 38, x, H - 1, [80, 72, 80]);
  for (let y = H - 34; y < H; y += 4) p.rect(gx - 11, y, gx + 10, y, [80, 72, 80]);
  p.rect(gx - 4, 116, gx + 3, 124, [196, 40, 50]); p.rect(gx - 2, 118, gx + 1, 121, [250, 210, 80]);
  // four towers
  tower(22, 40, 150, 14); tower(W - 23, 40, 150, 14);
  tower(22, 120, H - 1, 16); tower(W - 23, 120, H - 1, 16);
  return p.outlined();
}

// ------------------------------------------------------------------ small things
function tower(dark: boolean): Pix {
  const W = 22, H = dark ? 64 : 54;
  const p = new Pix(W, H);
  const body: [RGB, RGB, RGB] = dark ? [[70, 50, 90], [96, 70, 120], [124, 96, 150]] : [[118, 116, 138], [160, 158, 176], [196, 194, 206]];
  const roofT: [RGB, RGB, RGB] = dark ? [[90, 20, 110], [130, 40, 150], [180, 90, 200]] : [[90, 60, 40], [130, 90, 60], [170, 130, 90]];
  const top = 18;
  for (let y = top; y < H; y++)
    for (let x = 3; x < W - 3; x++) {
      let c = x < 7 ? body[2] : x > W - 8 ? body[0] : body[1];
      if ((y - top) % 6 === 5) c = body[0];
      else if ((x + (Math.floor((y - top) / 6) % 2) * 3) % 6 === 0) c = body[0];
      p.set(x, y, c);
    }
  for (let x = 2; x < W - 2; x += 3) p.rect(x, top - 3, x + 1, top - 1, body[1]);
  for (let y = 0; y < top - 2; y++) {
    const hw = (y / (top - 3)) * 10;
    for (let x = Math.floor(11 - hw); x < Math.ceil(11 + hw); x++) p.set(x, y, x < 9 ? roofT[2] : x < 13 ? roofT[1] : roofT[0]);
  }
  const glow: RGB = dark ? [200, 120, 255] : [250, 210, 90];
  p.rect(9, top + 6, 12, top + 12, OUTLINE); p.rect(10, top + 7, 11, top + 11, glow);
  if (dark) { p.rect(9, top + 22, 12, top + 28, OUTLINE); p.rect(10, top + 23, 11, top + 27, glow); }
  p.rect(8, H - 10, 13, H - 1, OUTLINE); p.rect(9, H - 9, 12, H - 1, [96, 60, 36]);
  return p.outlined();
}

function ruins(r: Rnd): Pix {
  const W = 46, H = 34;
  const p = new Pix(W, H);
  const S = { l: [196, 194, 200] as RGB, m: [160, 156, 166] as RGB, d: [118, 114, 128] as RGB, k: [88, 84, 100] as RGB };
  const moss: RGB = [96, 140, 70];
  const wall = (x0: number, x1: number, h: number) => {
    for (let x = x0; x <= x1; x++) {
      const hh = h - ((x * 7 + h) % 5 === 0 ? ri(r, 2, 6) : 0);
      for (let y = H - hh; y < H; y++) {
        let c = (y + (x % 4 < 2 ? 0 : 2)) % 4 === 0 ? S.k : x === x0 ? S.l : S.m;
        if (y === H - hh && r() < 0.5) c = moss;
        p.set(x, y, c);
      }
    }
  };
  wall(0, 13, ri(r, 16, 22));
  wall(30, 45, ri(r, 12, 18));
  for (let x = 15; x <= 28; x++) {
    const archTop = H - 28 + Math.round(Math.abs(x - 21.5) * 0.6);
    for (let y = archTop; y < archTop + 4; y++) p.set(x, y, (x + y) % 4 ? S.m : S.k);
  }
  for (const cx of [15, 27]) for (let y = H - 26; y < H; y++) { p.set(cx, y, S.l); p.set(cx + 1, y, S.m); p.set(cx + 2, y, S.d); }
  for (let i = 0; i < 7; i++) { const x = ri(r, 2, W - 4), y = H - ri(r, 1, 3); p.rect(x, y, x + 2, y + 1, S.d); p.set(x, y, S.l); }
  for (let i = 0; i < 8; i++) { const x = ri(r, 1, W - 2), y = ri(r, H - 18, H - 2); if (p.alpha(x, y)) p.set(x, y, moss); }
  return p.outlined();
}

function cave(): Pix {
  const p = new Pix(30, 24);
  p.ball(15, 18, 15, 15, PAL.r0, PAL.r1, PAL.r2);
  for (let x = 0; x < 30; x++) p.clear(x, 23);
  for (let y = 7; y < 23; y++) for (let x = 0; x < 30; x++) {
    const nx = (x + 0.5 - 15) / 8, ny = (y + 0.5 - 16) / 9;
    if (y >= 16 ? Math.abs(nx) <= 1 : nx * nx + ny * ny <= 1) p.set(x, y, Math.abs(nx) > 0.75 ? OUTLINE : [10, 6, 14]);
  }
  p.set(12, 16, [255, 70, 40]); p.set(18, 16, [255, 70, 40]);
  for (const [a, b] of [[4, 12], [24, 9], [26, 15], [7, 7]]) p.set(a, b, PAL.r3);
  return p.outlined();
}

function well(): Pix {
  const p = new Pix(16, 20);
  p.rect(2, 5, 3, 13, [120, 78, 48]); p.rect(12, 5, 13, 13, [120, 78, 48]);
  for (let y = 0; y < 7; y++) { const hw = 1 + y * 1.3; for (let x = Math.floor(7.5 - hw); x <= Math.ceil(7.5 + hw); x++) p.set(x, y, x < 8 ? [204, 70, 52] : [150, 46, 40]); }
  p.rect(1, 12, 14, 19, PAL.r2);
  for (let x = 1; x < 15; x += 3) p.rect(x, 12, x, 19, PAL.r1);
  p.rect(1, 15, 14, 15, PAL.r1); p.rect(1, 12, 14, 12, PAL.r3);
  p.rect(4, 10, 11, 12, PAL.w0); p.rect(7, 6, 7, 10, [90, 70, 50]); p.rect(6, 9, 8, 10, [120, 90, 60]);
  return p.outlined();
}

function statue(): Pix {
  const p = new Pix(16, 30);
  p.rect(1, 22, 14, 29, [150, 146, 150]); p.rect(1, 22, 14, 23, [190, 186, 190]); p.rect(12, 22, 14, 29, [116, 112, 120]);
  const b: RGB = [120, 150, 140], bl: RGB = [160, 196, 180], bd: RGB = [80, 110, 104];
  p.rect(6, 2, 9, 6, b); p.set(6, 2, bl);
  p.rect(5, 7, 10, 16, b); p.rect(5, 7, 6, 16, bl); p.rect(9, 7, 10, 16, bd);
  p.rect(5, 17, 6, 21, b); p.rect(9, 17, 10, 21, bd);
  p.rect(11, 0, 11, 14, [200, 200, 210]); p.rect(10, 9, 12, 9, [180, 150, 60]); // raised sword
  return p.outlined();
}

function windmill(): Pix {
  const W = 40, H = 60;
  const p = new Pix(W, H);
  for (let y = 22; y < H; y++) {
    const hw = 8 + (y - 22) * 0.12;
    for (let x = Math.floor(20 - hw); x <= Math.ceil(19 + hw); x++) {
      let c: RGB = x < 16 ? [236, 226, 206] : x > 23 ? [190, 176, 156] : [220, 208, 186];
      if ((y - 22) % 6 === 5) c = [170, 156, 136];
      p.set(x, y, c);
    }
  }
  for (let y = 14; y < 24; y++) { const hw = (y - 14) * 1.1 + 1; for (let x = Math.floor(20 - hw); x <= Math.ceil(19 + hw); x++) p.set(x, y, x < 19 ? [204, 130, 50] : [150, 90, 36]); }
  p.rect(17, H - 10, 22, H - 1, [96, 60, 36]); p.rect(18, 34, 21, 38, OUTLINE); p.rect(19, 35, 20, 37, GLASS);
  const hub = { x: 19.5, y: 19 };
  for (const [ax, ay] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    for (let k = 2; k < 19; k++) {
      const x = Math.round(hub.x + ax * k), y = Math.round(hub.y + ay * k);
      p.set(x, y, [110, 72, 44]);
      if (k > 5) { p.set(x - ax, y, [240, 236, 226]); p.set(x, y - ay, [222, 216, 204]); }
    }
  }
  p.rect(18, 18, 21, 20, [80, 52, 32]);
  return p.outlined();
}

function lighthouse(): Pix {
  const W = 18, H = 56;
  const p = new Pix(W, H);
  for (let y = 16; y < H; y++) {
    const hw = 5 + (y - 16) * 0.08;
    const red = Math.floor((y - 16) / 8) % 2 === 0;
    for (let x = Math.floor(9 - hw); x <= Math.ceil(8 + hw); x++) {
      const base: RGB = red ? [204, 56, 52] : [240, 240, 236];
      p.set(x, y, x > 10 ? dk(base, 0.8) : x < 7 ? lt(base, 10) : base);
    }
  }
  p.rect(3, 14, 14, 15, [60, 60, 70]);
  p.rect(5, 7, 12, 13, OUTLINE); p.rect(6, 8, 11, 12, [255, 236, 120]); p.set(6, 8, [255, 255, 230]);
  for (let y = 0; y < 7; y++) { const hw = y * 1.2; for (let x = Math.floor(8.5 - hw); x <= Math.ceil(8.5 + hw); x++) p.set(x, y, x < 9 ? [204, 56, 52] : [150, 36, 40]); }
  p.rect(7, H - 7, 10, H - 1, [96, 60, 36]);
  return p.outlined();
}

function tent(r: Rnd): Pix {
  const tones: [RGB, RGB][] = [[[196, 170, 120], [150, 124, 84]], [[120, 140, 90], [84, 104, 64]], [[170, 90, 70], [120, 60, 50]]];
  const [l, d] = tones[ri(r, 0, 2)];
  const p = new Pix(24, 18);
  for (let y = 0; y < 18; y++) { const hw = 1 + y * 0.65; for (let x = Math.floor(12 - hw); x <= Math.ceil(11 + hw); x++) p.set(x, y, x < 12 ? l : d); }
  for (let y = 8; y < 18; y++) { const hw = (y - 8) * 0.4; for (let x = Math.floor(12 - hw); x <= Math.ceil(11 + hw); x++) p.set(x, y, OUTLINE); }
  p.rect(11, 0, 12, 1, [110, 72, 44]);
  return p.outlined();
}

const strings = (rows: string[], pal: Record<string, RGB>) => Pix.from(rows, pal).outlined();
const WOOD = { W: [176, 128, 78] as RGB, w: [214, 170, 110] as RGB, d: [110, 72, 44] as RGB, k: [70, 46, 30] as RGB };

function prop(kind: string, r: Rnd): Pix {
  switch (kind) {
    case 'barrel':
      return strings([".dddd.", "dwWWWd", "kkkkkk", "dWWWWd", "dWWWWd", "kkkkkk", "dWWWWd", ".dddd."], { ...WOOD });
    case 'crate':
      return strings(["wwwwwww", "wdWWWdw", "wWdWdWw", "wWWdWWw", "wWdWdWw", "wdWWWdw", "kkkkkkk"], { ...WOOD });
    case 'hay':
      return strings([".yYyYyY.", "yYyyYyyY", "YyYyYYyY", "yyYyyYyy", "kYyYYyYk", ".kkkkkk."], { y: [226, 190, 90], Y: [196, 160, 70], k: [150, 116, 50] });
    case 'woodpile':
      return strings(["..oOoOo..", ".oOoOoOo.", "oOoOoOoOo", "ddddddddd"], { o: [214, 170, 110], O: [130, 86, 52], d: [90, 60, 40] });
    case 'bench':
      return strings(["WWWWWWWWWW", "dddddddddd", "d.......d.", "d.......d."], { ...WOOD });
    case 'lamp':
      return strings([".kkk.", "kyYyk", "kYyYk", ".kkk.", "..k..", "..k..", "..k..", "..k..", "..k..", ".kkk."], { k: [44, 40, 48], y: [255, 220, 110], Y: [250, 180, 60] });
    case 'cart':
      return strings(["..WWWWWWWW..", "..wwwwwwww..", "..dddddddd..", "kdddddddddkk", "..kOk..kOk..", "..kkk..kkk.."], { ...WOOD, O: [150, 110, 70] });
    case 'flowers': {
      const cols: RGB[] = [[240, 90, 110], [250, 210, 80], [250, 250, 250], [170, 120, 240], [250, 140, 60]];
      const p = new Pix(14, 7);
      for (let i = 0; i < 9; i++) { const x = ri(r, 1, 12), y = ri(r, 0, 4); p.set(x, y + 1, [60, 130, 60]); p.set(x, y, pick(r, cols)); }
      p.rect(0, 5, 13, 6, [110, 76, 50]);
      return p.outlined();
    }
  }
  return new Pix(1, 1);
}

function campfire(): Pix {
  return strings([
    ".....Y......",
    "....YOY.....",
    "...YORrY....",
    "...ORRrO....",
    "..LOrRROL...",
    ".LLlLLlLLL..",
    "..LLlLLlL...",
  ], { Y: [255, 230, 120], O: [250, 150, 50], R: [230, 70, 40], r: [255, 200, 90], L: [120, 80, 50], l: [80, 50, 32] });
}

function stall(r: Rnd): Pix {
  const p = new Pix(16, 20);
  const stripe = pick(r, [[204, 56, 52], [66, 112, 210], [64, 140, 80]] as RGB[]);
  for (let x = 0; x < 16; x++) for (let y = 0; y < 5; y++) p.set(x, y, Math.floor(x / 3) % 2 ? stripe : [240, 236, 226]);
  for (let x = 0; x < 16; x += 3) p.set(x, 5, Math.floor(x / 3) % 2 ? stripe : [240, 236, 226]);
  p.rect(1, 5, 1, 19, WOOD.d); p.rect(14, 5, 14, 19, WOOD.d);
  p.rect(0, 12, 15, 14, [160, 110, 66]); p.rect(0, 14, 15, 14, WOOD.d);
  const goods: RGB[] = [[230, 60, 60], [250, 200, 60], [120, 190, 80], [240, 140, 60]];
  for (let x = 2; x < 14; x += 2) { p.set(x, 11, goods[(x / 2) % goods.length]); p.set(x + 1, 11, dk(goods[(x / 2) % goods.length])); }
  return p.outlined();
}

function sign(): Pix {
  return strings([
    "WWWWWWWWWWW.",
    "WwwwwwwwwwWW",
    "WwkwkkwkwwWW",
    "WWWWWWWWWWW.",
    ".....PP.....",
    ".....PP.....",
    ".....PP.....",
    ".....PP.....",
  ], { W: [196, 140, 80], w: [226, 180, 116], k: [90, 56, 36], P: [120, 78, 48] });
}

function fence(tiles: number): Pix {
  const W = tiles * 16;
  const p = new Pix(W, 9);
  for (let x = 0; x < W; x++) { p.set(x, 3, [176, 128, 78]); p.set(x, 6, [176, 128, 78]); }
  for (let x = 1; x < W; x += 7) { p.rect(x, 0, x + 1, 8, [196, 150, 96]); p.rect(x + 1, 1, x + 1, 8, [150, 104, 62]); }
  return p.outlined();
}

function boat(r: Rnd): Pix {
  const p = new Pix(28, 11);
  const wood = pick(r, [[150, 100, 56], [120, 80, 46], [170, 120, 70]] as RGB[]);
  for (let y = 3; y < 11; y++) {
    const inset = Math.max(0, y - 6) * 2;
    for (let x = inset; x < 28 - inset; x++) p.set(x, y, y === 3 ? lt(wood, 40) : y < 7 ? wood : dk(wood, 0.62));
  }
  p.rect(3, 4, 24, 5, dk(wood, 0.5));
  p.rect(13, 0, 14, 3, [110, 72, 44]);
  return p.outlined();
}

// ------------------------------------------------------------------ registry
export class BuildingSprites {
  private cache = new Map<string, HTMLCanvasElement>();

  get(s: Structure): HTMLCanvasElement {
    const key = `${s.kind}:${s.w}x${s.h}:${s.variant}:${s.theme ?? ''}`;
    let c = this.cache.get(key);
    if (c) return c;
    const r = mulberry32(s.variant * 7919 + s.kind.length * 131 + s.w * 17 + s.h);
    const theme = (s.theme ?? 'meadow') as Theme;
    let p: Pix;
    switch (s.kind) {
      case 'house': p = house(r, randomSpec(r, theme, s.w, s.h)); break;
      case 'inn': {
        const sp = randomSpec(r, theme, s.w, s.h);
        Object.assign(sp, { storeys: 2, form: sp.roof === 'flat' ? 'side' : 'cross', sign: 'mug', porch: true, lantern: true });
        p = house(r, sp);
        break;
      }
      case 'smithy': p = smithy(r, theme); break;
      case 'shop': p = shop(r, theme); break;
      case 'chapel': p = chapel(r, theme); break;
      case 'barn': p = barn(r, theme); break;
      case 'castle': p = bigCastle(r); break;
      case 'tower': p = tower(false); break;
      case 'darktower': p = tower(true); break;
      case 'ruins': p = ruins(r); break;
      case 'cave': p = cave(); break;
      case 'well': p = well(); break;
      case 'statue': p = statue(); break;
      case 'windmill': p = windmill(); break;
      case 'lighthouse': p = lighthouse(); break;
      case 'tent': p = tent(r); break;
      case 'campfire': p = campfire(); break;
      case 'stall': p = stall(r); break;
      case 'sign': p = sign(); break;
      case 'fence': p = fence(s.w); break;
      case 'boat': p = boat(r); break;
      default: p = prop(s.kind, r);
    }
    c = p.toCanvas();
    this.cache.set(key, c);
    return c;
  }
}
