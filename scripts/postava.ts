/// <reference types="node" />
/**
 * Makes the sample character "poutník" as ordinary layered spritesheets (PNG + JSON), exactly the
 * files an artist would deliver: body, boots, leather jerkin, hood, helmet, cloak, sword, shield.
 * Frames 64×64, figure about 24×44 px (art for 32 px tiles), four directions, idle (4 frames) and
 * walk (8 frames). Re-run after changing it:   npx vite-node scripts/postava.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pix, RGB } from '../src/gfx/pixel';
import type { CharacterDef, LayerSheet } from '../src/gfx/sheets';
import { png } from './png';
import { snap } from '../src/gfx/hd/palette';

const OUT = 'public/assets/postavy/poutnik';
const F = 64, COLS = 8;
const DIRS = ['s', 'w', 'n', 'e'] as const;
type D = (typeof DIRS)[number];
const ANIMS = { idle: { row: 0, frames: 4, fps: 3 }, walk: { row: 4, frames: 8, fps: 10 } };

interface Pose { dir: D; walk: boolean; f: number; bob: number; s: number }
const sh = (c: RGB, k: number): RGB => [Math.max(0, Math.min(255, c[0] + k)), Math.max(0, Math.min(255, c[1] + k)), Math.max(0, Math.min(255, c[2] + k * 0.85))];

// ------------------------------------------------------------------ palette (muted, earthy)
const SKIN: RGB = [212, 166, 128], HAIR: RGB = [84, 58, 42], EYE: RGB = [40, 30, 34];
const TUNIC: RGB = [158, 140, 108], TROUSERS: RGB = [88, 78, 64], BOOT: RGB = [78, 56, 40];
const LEATHER: RGB = [124, 86, 54], BELT: RGB = [70, 48, 34], BRASS: RGB = [214, 176, 96];
const HOOD: RGB = [84, 96, 70], IRON: RGB = [146, 146, 154], CLOAK: RGB = [110, 62, 50];
const BLADE: RGB = [200, 204, 214], HILT: RGB = [116, 84, 50], WOOD: RGB = [136, 96, 60];

/** Where the parts of the body are in this frame (frame pixels; feet on y = 58). */
function skeleton(p: Pose) {
  const side = p.dir === 'w' || p.dir === 'e';
  const hip = 41 + p.bob, shoulder = 27 + p.bob, top = 14 + p.bob;
  // front/back: feet lift in turn; side: legs swing forward and back
  const liftA = p.walk && !side ? Math.round(Math.max(0, p.s) * 2) : 0, liftB = p.walk && !side ? Math.round(Math.max(0, -p.s) * 2) : 0;
  const swing = p.walk && side ? p.s * 3.4 : 0;
  return { side, hip, shoulder, top, liftA, liftB, swing };
}

type Put = (x: number, y: number, c: RGB) => void;
type Layer = (put: Put, p: Pose) => void;

/** A limb as a thick segment, lit on its left edge, shaded on its right. */
function limb(put: Put, x0: number, y0: number, x1: number, y1: number, w: number, c: RGB): void {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
  for (let k = 0; k <= n; k++) {
    const t = k / n, cx = x0 + (x1 - x0) * t, cy = Math.round(y0 + (y1 - y0) * t);
    const l = Math.round(cx - w / 2);
    for (let i = 0; i < w; i++) put(l + i, cy, i === 0 ? sh(c, 14) : i === w - 1 ? sh(c, -22) : c);
  }
}
function ellipse(put: Put, cx: number, cy: number, rx: number, ry: number, c: RGB, hole?: (x: number, y: number) => boolean): void {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy > 1 || hole?.(x, y)) continue;
      put(x, y, dx < -0.35 && dy < 0.3 ? sh(c, 16) : dx > 0.4 || dy > 0.6 ? sh(c, -20) : c);
    }
}
/** The trunk: a tapering block from shoulders to hips. */
function trunk(put: Put, k: ReturnType<typeof skeleton>, c: RGB, inset = 0): void {
  for (let y = k.shoulder; y < k.hip; y++) {
    const t = (y - k.shoulder) / (k.hip - k.shoulder);
    const half = (k.side ? 4 : 6 - t * 0.8) - inset, cx = 32;
    const x0 = Math.round(cx - half), x1 = Math.round(cx + half) - 1;
    for (let x = x0; x <= x1; x++) put(x, y, x === x0 ? sh(c, 14) : x === x1 ? sh(c, -24) : y === k.shoulder ? sh(c, 10) : c);
  }
}
/** Hands of the pose: the screen-left and screen-right one (front/back) or near and far one (side). */
function hands(p: Pose, k: ReturnType<typeof skeleton>) {
  if (k.side) {
    const fwd = p.dir === 'w' ? -1 : 1;
    return { near: { sx: 32, x: 32 - k.swing * fwd * 0.9, y: k.hip - 1 }, far: { sx: 33, x: 33 + k.swing * fwd * 0.9, y: k.hip - 2 } };
  }
  const sw = p.walk ? Math.round(p.s * 1.5) : 0;
  return { left: { sx: 24.5, x: 23.6, y: k.hip - 1 + sw }, right: { sx: 39.5, x: 40.4, y: k.hip - 1 - sw } };
}

// ------------------------------------------------------------------ layers
const body: Layer = (put, p) => {
  const k = skeleton(p), h = hands(p, k);
  const fwd = p.dir === 'w' ? -1 : 1;
  if (k.side) {
    const nh = h.near!, fh = h.far!;
    // far arm and far leg behind, in shade
    limb(put, fh.sx, k.shoulder + 1, fh.x, fh.y, 3, sh(TUNIC, -26));
    limb(put, 32, k.hip, 32 - k.swing * fwd, 57, 3, sh(TROUSERS, -18));
    limb(put, 32, k.hip, 32 + k.swing * fwd, 57, 4, TROUSERS);
    trunk(put, k, TUNIC);
    limb(put, nh.sx, k.shoulder + 1, nh.x, nh.y, 3, TUNIC);
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) put(Math.round(nh.x) - 1 + dx, nh.y + 1 + dy, SKIN);
  } else {
    const L = h.left!, R = h.right!;
    limb(put, 29.5, k.hip, 29.5, 57 - k.liftA, 4, TROUSERS);
    limb(put, 34.5, k.hip, 34.5, 57 - k.liftB, 4, TROUSERS);
    limb(put, L.sx, k.shoulder + 1, L.x, L.y, 3, TUNIC);
    limb(put, R.sx, k.shoulder + 1, R.x, R.y, 3, TUNIC);
    trunk(put, k, TUNIC);
    for (const hd of [L, R]) for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 1]]) put(Math.round(hd.x) + dx, hd.y + 1 + dy, dx === -1 ? sh(SKIN, -20) : SKIN);
  }
  // bare feet (boots cover them)
  if (!k.side) { for (const [x, l] of [[28, k.liftA], [33, k.liftB]]) for (let i = 0; i < 4; i++) put(x + i, 57 - l, sh(SKIN, -30)); }
  // neck and head
  for (let y = k.top + 9; y < k.shoulder; y++) for (let x = 30; x < 34; x++) put(x, y, x === 33 ? sh(SKIN, -22) : SKIN);
  const hx = k.side ? 31.5 - fwd * 0.5 : 32;
  ellipse(put, hx, k.top + 5, k.side ? 4.4 : 4.8, 5.4, SKIN);
  // hair and face
  if (p.dir === 'n') ellipse(put, hx, k.top + 4.5, 5, 5.4, HAIR);
  else if (k.side) {
    ellipse(put, hx + fwd * 1.5, k.top + 3.5, 4.2, 4.2, HAIR);
    put(Math.round(hx - fwd * 2.5), k.top + 6, EYE);
    put(Math.round(hx - fwd * 4.5), k.top + 7, sh(SKIN, -18)); // nose
  } else {
    for (let x = Math.round(hx - 5); x <= Math.round(hx + 4); x++) for (let y = k.top; y < k.top + 3; y++) put(x, y, y === k.top ? sh(HAIR, 12) : HAIR);
    put(Math.round(hx - 5), k.top + 3, HAIR); put(Math.round(hx + 4), k.top + 3, HAIR);
    put(Math.round(hx - 2), k.top + 6, EYE); put(Math.round(hx + 1), k.top + 6, EYE);
    put(Math.round(hx - 1), k.top + 8, sh(SKIN, -22));
  }
};

const boots: Layer = (put, p) => {
  const k = skeleton(p), fwd = p.dir === 'w' ? -1 : 1;
  const foot = (x: number, y: number, w: number, toe: number) => {
    for (let yy = y - 3; yy <= y; yy++) for (let i = 0; i < w; i++) put(x + i, yy, yy === y - 3 ? sh(BOOT, 18) : i === w - 1 ? sh(BOOT, -18) : BOOT);
    if (toe) for (let yy = y - 1; yy <= y; yy++) put(toe > 0 ? x + w : x - 1, yy, sh(BOOT, -8));
  };
  if (k.side) {
    foot(Math.round(32 + k.swing * fwd) - 2, 57, 4, fwd);
    foot(Math.round(32 - k.swing * fwd) - 2, 57, 4, fwd);
  } else { foot(28, 57 - k.liftA, 4, 0); foot(33, 57 - k.liftB, 4, 0); }
};

const armor: Layer = (put, p) => {
  const k = skeleton(p);
  trunk(put, k, LEATHER, 0.3);
  // stitched panels, a belt with a brass buckle, little shoulder guards
  for (let y = k.shoulder + 3; y < k.hip - 2; y += 3) put(k.side ? 31 : 32, y, sh(LEATHER, 26));
  for (let x = k.side ? 28 : 26; x <= (k.side ? 35 : 37); x++) put(x, k.hip - 1, x % 2 ? BELT : sh(BELT, -10));
  if (!k.side && p.dir === 's') { put(31, k.hip - 1, BRASS); put(32, k.hip - 1, sh(BRASS, -30)); }
  if (k.side) for (let x = 29; x <= 33; x++) put(x, k.shoulder, sh(LEATHER, -10));
  else for (const x0 of [23, 38]) for (let x = x0; x < x0 + 3; x++) { put(x, k.shoulder, sh(LEATHER, 20)); put(x, k.shoulder + 1, sh(LEATHER, -12)); }
};

const hood: Layer = (put, p) => {
  const k = skeleton(p), fwd = p.dir === 'w' ? -1 : 1;
  const hx = k.side ? 31.5 - fwd * 0.5 : 32;
  const face = (x: number, y: number) =>
    p.dir === 's' ? Math.abs(x + 0.5 - hx) < 3.6 && y >= k.top + 3 && y <= k.top + 10
      : k.side ? (x + 0.5 - hx) * fwd < -0.5 && y >= k.top + 3 && y <= k.top + 10 : false;
  ellipse(put, hx, k.top + 5, 5.8, 6.4, HOOD, face);
  // the hood falls onto the shoulders
  for (let y = k.top + 10; y <= k.shoulder + 1; y++) for (let x = Math.round(hx - 5); x <= Math.round(hx + 4); x++) if (!face(x, y)) put(x, y, x === Math.round(hx + 4) ? sh(HOOD, -22) : sh(HOOD, -6));
};

const helmet: Layer = (put, p) => {
  const k = skeleton(p), fwd = p.dir === 'w' ? -1 : 1;
  const hx = k.side ? 31.5 - fwd * 0.5 : 32;
  for (let y = k.top - 1; y <= k.top + 4; y++) {
    const half = 4.6 * Math.sqrt(Math.max(0, 1 - ((k.top + 4 - y) / 5.5) ** 2)) + 0.4;
    for (let x = Math.round(hx - half); x < Math.round(hx + half); x++) put(x, y, x < hx - half + 1.5 && y < k.top + 2 ? sh(IRON, 30) : x > hx + half - 1.5 ? sh(IRON, -30) : IRON);
  }
  // a broad brim
  for (let x = Math.round(hx - 6); x < Math.round(hx + 6); x++) put(x, k.top + 5, x < hx - 4 ? sh(IRON, 20) : sh(IRON, -14));
  if (p.dir === 's') put(Math.round(hx - 0.5), k.top + 6, sh(IRON, -40));
};

const cloak: Layer = (put, p) => {
  const k = skeleton(p), fwd = p.dir === 'w' ? -1 : 1;
  if (k.side) {
    // hangs behind the back, swaying a little with the stride
    const back = 32 - fwd * 4;
    for (let y = k.shoulder; y <= 52; y++) {
      const t = (y - k.shoulder) / (52 - k.shoulder), x0 = back - fwd * Math.round(t * (2 + Math.abs(k.swing) * 0.5));
      for (let i = 0; i < 4; i++) put(x0 + (fwd > 0 ? -i : i), y, i === 0 ? sh(CLOAK, -18) : y % 5 === 0 && i === 2 ? sh(CLOAK, -26) : CLOAK);
    }
    return;
  }
  for (let y = k.shoulder; y <= 52; y++) {
    const half = 7 + (y - k.shoulder) / 9;
    for (let x = Math.round(32 - half); x < Math.round(32 + half); x++) {
      const fold = (x + Math.round(y / 7)) % 4 === 0;
      put(x, y, x < 32 - half + 1.5 ? sh(CLOAK, 12) : x > 32 + half - 2 ? sh(CLOAK, -24) : fold ? sh(CLOAK, -16) : CLOAK);
    }
  }
};

/** The weapon hand: right hand. Facing the viewer it is on screen-left; facing east it is the near one. */
const sword: Layer = (put, p) => {
  const k = skeleton(p), h = hands(p, k);
  const hand = p.dir === 's' ? h.left! : p.dir === 'n' ? h.right! : p.dir === 'e' ? h.near! : h.far!;
  const x = Math.round(hand.x), y = hand.y + 1;
  for (let i = -2; i <= 2; i++) put(x + i, y - 1, i < 0 ? sh(HILT, 16) : HILT); // crossguard
  put(x, y - 2, HILT); put(x, y - 3, sh(BRASS, -20)); // grip and pommel
  for (let yy = y; yy < y + 13; yy++) { put(x, yy, sh(BLADE, yy === y + 12 ? -30 : 16)); put(x + 1, yy, sh(BLADE, -34)); }
};

/** The shield on the left arm: on screen-right facing the viewer, near side facing west. */
const shield: Layer = (put, p) => {
  const k = skeleton(p), h = hands(p, k);
  const hand = p.dir === 's' ? h.right! : p.dir === 'n' ? h.left! : p.dir === 'w' ? h.near! : h.far!;
  const cx = Math.round(hand.x) + (p.dir === 's' ? 1 : p.dir === 'n' ? -1 : 0), cy = hand.y - 4;
  const back = p.dir === 'n' || p.dir === 'e';
  const rx = p.dir === 'w' || p.dir === 'e' ? 3.4 : 5.2;
  ellipse(put, cx, cy, rx, 6.2, back ? sh(WOOD, -26) : WOOD);
  // iron rim and boss (or the straps on the back)
  for (let a = 0; a < 40; a++) {
    const t = (a / 40) * Math.PI * 2;
    put(Math.round(cx + Math.cos(t) * (rx - 0.3) - 0.5), Math.round(cy + Math.sin(t) * 5.9 - 0.5), back ? sh(IRON, -50) : t > Math.PI * 0.6 && t < Math.PI * 1.5 ? sh(IRON, 20) : sh(IRON, -24));
  }
  if (!back) { put(cx - 1, cy - 1, sh(IRON, 40)); put(cx, cy - 1, IRON); put(cx - 1, cy, IRON); put(cx, cy, sh(IRON, -30)); }
  else for (let y = cy - 3; y <= cy + 3; y += 3) for (let x = cx - 2; x <= cx + 1; x++) put(x, y, sh(BELT, -10));
};

// ------------------------------------------------------------------ sheets
const LAYERS: Record<string, { draw: Layer; slot: string; z: LayerSheet['z'] }> = {
  body: { draw: body, slot: 'body', z: { default: 10 } },
  boots: { draw: boots, slot: 'feet', z: { default: 11 } },
  armor: { draw: armor, slot: 'torso', z: { default: 12 } },
  cloak: { draw: cloak, slot: 'back', z: { s: 2, w: 2, e: 2, n: 20 } },
  hood: { draw: hood, slot: 'head', z: { default: 30 } },
  helmet: { draw: helmet, slot: 'head', z: { default: 30 } },
  sword: { draw: sword, slot: 'main-hand', z: { s: 25, n: 5, w: 4, e: 26 } },
  shield: { draw: shield, slot: 'off-hand', z: { s: 26, n: 26, w: 27, e: 4 } },
};

/** A coloured outline: transparent pixels next to the figure get its own colour, much darker. */
function outline(p: Pix, x0: number, y0: number): void {
  const add: [number, number, RGB][] = [];
  for (let y = y0; y < y0 + F; y++) for (let x = x0; x < x0 + F; x++) {
    if (p.alpha(x, y)) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < x0 || ny < y0 || nx >= x0 + F || ny >= y0 + F || !p.alpha(nx, ny)) continue;
      const i = (ny * p.w + nx) * 4;
      add.push([x, y, [p.data[i] * 0.42, p.data[i + 1] * 0.38, p.data[i + 2] * 0.42]]);
      break;
    }
  }
  for (const [x, y, c] of add) p.set(x, y, c);
}

mkdirSync(OUT, { recursive: true });
for (const [name, def] of Object.entries(LAYERS)) {
  const sheet = new Pix(F * COLS, F * DIRS.length * 2);
  for (const [anim, a] of Object.entries(ANIMS))
    DIRS.forEach((dir, di) => {
      for (let f = 0; f < a.frames; f++) {
        const walk = anim === 'walk';
        const s = walk ? Math.sin((f / a.frames) * Math.PI * 2) : 0;
        const bob = walk ? (f % 4 === 1 || f % 4 === 3 ? -1 : 0) : f === 2 ? 1 : 0;
        const ox = f * F, oy = (a.row + di) * F;
        const flip = dir === 'e';
        const put: Put = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= F || y >= F) return; sheet.set(ox + (flip ? F - 1 - x : x), oy + y, c); };
        // east is drawn as the west pose seen from the other side (mirrored), with its own hands
        def.draw(put, { dir, walk, f, bob, s });
        outline(sheet, ox, oy);
      }
    });
  writeFileSync(join(OUT, `${name}.png`), png(snap(sheet)));
  const manifest: LayerSheet = { format: 1, image: `${name}.png`, frame: [F, F], anchor: [32, 58], dirs: 4, animations: ANIMS, slot: def.slot, z: def.z };
  writeFileSync(join(OUT, `${name}.json`), JSON.stringify(manifest, null, 1));
}
const character: CharacterDef = {
  format: 1, name: 'poutník', art: 2, figure: [24, 44],
  layers: Object.fromEntries(Object.keys(LAYERS).map((k) => [k, `${k}.json`])),
  wear: ['body', 'boots', 'armor', 'cloak', 'hood', 'sword', 'shield'],
};
writeFileSync(join(OUT, 'postava.json'), JSON.stringify(character, null, 1));
console.log('sample character written to', OUT);
