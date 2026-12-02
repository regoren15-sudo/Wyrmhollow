// Dev tool: `npx vite` → /nastroje/ukazka32.html — a corner of a village at 32 px per tile in the target
// art style: village green, inn, smithy, cottages with a kitchen garden, a brook with a footbridge and the
// edge of a forest. Layered character, free movement. ?grade (colour grade, ?time=18), ?canvas, ?lang.
import Phaser from 'phaser';
import { initLang, sampleText } from '../src/i18n';
import { DesignOpts, Kind, Model, PROPORTIONS_A, design, place, propModel, setProportions } from '../src/world/arch';
import { fenceModels } from '../src/world/poi';
import { mulberry32 } from '../src/world/rng';
import { Biome, Paving, Structure, World } from '../src/world/types';
import { PERSON, WPos, moveBody } from '../src/world/space';
import { backEdge, groundShadowCached, renderModel } from '../src/gfx/render3d';
import { GroundHint, Way, groundPix, paintGround, waterPixels } from '../src/gfx/hd/ground';
import { bridgeArt, doorStep, ovalShadow, wellArt } from '../src/gfx/hd/props';
import { VILLAGE } from '../src/gfx/hd/village';
import { SUN, Sprite, fallenLog, birch, boulder, bush, cabbage, deadTree, fern, haystack, oak, reeds, spruce, stump, woodpile } from '../src/gfx/hd/flora';
import { R, SHADOW, snap } from '../src/gfx/hd/palette';
import { Pix } from '../src/gfx/pixel';
import { fromPx, setArt, toPx } from '../src/gfx/scale';
import { dirOf } from '../src/gfx/sheets';
import { LayeredActor } from '../src/game/LayeredActor';
import { GradeFX, gradeAt } from '../src/game/GradeFX';

const params = new URLSearchParams(location.search);
initLang(params.get('lang'));
const A = 2; // art pixels per logical unit: 32 px tiles
setArt(A);
setProportions(PROPORTIONS_A);
const T = 16 * A;
const HOUR = Number(params.get('time') ?? 10);

// ------------------------------------------------------------------ the place
// A village at a ford turned bridge. The camera looks north, so whatever must be seen faces south: the
// main row of houses stands north of the road; south of it the smithy and a cottage turn their
// fronts to us and are reached by paths round their sides. Every path ends somewhere: a door, a
// gate, the well, the bank, the woodcutters' clearing.
const SIZE = 44, VIEW_H = 36, N = SIZE * SIZE;
const w: World = {
  seed: 32, size: SIZE, biome: new Uint8Array(N).fill(Biome.Grass), deco: new Uint8Array(N), elevation: new Float32Array(N).fill(0.45), level: new Uint8Array(N),
  ramp: new Uint8Array(N), paving: new Uint8Array(N), solid: new Uint8Array(N), region: new Uint8Array(N).fill(255), pois: [], structures: [], roads: [], stakes: [], regions: [], start: { x: 18, y: 21 },
};
const I = (x: number, y: number) => y * SIZE + x;
const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < SIZE && y < VIEW_H;

// ---- the brook: a meandering line, narrow over the riffle where the bridge is, wide in the pools
const RIVER: [number, number, number][] = [[37.5, -2, 1.2], [36.2, 3, 1.5], [37.6, 8, 1.3], [39.4, 12.5, 1.8], [38.4, 16.5, 1.3], [36.4, 19.6, 1.0], [36.2, 21.8, 1.0], [35.4, 25, 1.4], [37.2, 29, 1.9], [39.2, 33, 1.4], [38.2, 38, 1.3]];
const river: [number, number, number][] = [];
for (let k = 0; k + 1 < RIVER.length; k++) {
  const p0 = RIVER[Math.max(0, k - 1)], p1 = RIVER[k], p2 = RIVER[k + 1], p3 = RIVER[Math.min(RIVER.length - 1, k + 2)];
  for (let j = 0; j < 8; j++) {
    const t = j / 8, t2 = t * t, t3 = t2 * t;
    const cr = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
    river.push([cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1]), cr(p0[2], p1[2], p2[2], p3[2])]);
  }
}
/** Water field for the ground painter: 0.5 on the bank line, more inside. */
const waterField = (tx: number, ty: number) => {
  let best = Infinity, hw = 1;
  for (let k = 0; k + 1 < river.length; k++) {
    const [ax, ay, ah] = river[k], [bx, by, bh] = river[k + 1], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-6;
    const t = Math.max(0, Math.min(1, ((tx - ax) * dx + (ty - ay) * dy) / l2)), d = Math.hypot(tx - ax - dx * t, ty - ay - dy * t);
    if (d < best) { best = d; hw = ah + (bh - ah) * t; }
  }
  return 0.5 + (hw - best) / 1.2;
};
for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (waterField(x + 0.5, y + 0.5) > 0.5) w.biome[I(x, y)] = Biome.River;

// ---- the road, as a line; tiles under it are marked so nothing grows on it, the bridge over the brook
const ways: Way[] = [];
const ROAD: [number, number][] = [[-1, 22.4], [5, 22.1], [10, 21.5], [15.5, 21.3], [21, 21.5], [26, 21.2], [31, 20.9], [34, 20.9], [38.6, 20.9], [41, 20.6], [45, 19.7]];
/** Lay a way and mark the tiles it covers (for planting and for the bridge). */
function way(pts: [number, number][], wd: number, kind: 'road' | 'path'): void {
  ways.push({ pts, w: wd, kind });
  for (let y = 0; y < VIEW_H; y++) for (let x = 0; x < SIZE; x++) {
    let d = Infinity;
    for (let k = 0; k + 1 < pts.length; k++) {
      const [ax, ay] = pts[k], [bx, by] = pts[k + 1], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-6;
      const t = Math.max(0, Math.min(1, ((x + 0.5 - ax) * dx + (y + 0.5 - ay) * dy) / l2));
      d = Math.min(d, Math.hypot(x + 0.5 - ax - dx * t, y + 0.5 - ay - dy * t));
    }
    if (d > wd / 2 + 0.15) continue;
    const i = I(x, y);
    if (w.biome[i] === Biome.River) { if (kind === 'road') w.paving[i] = Paving.Bridge; }
    else if (!w.paving[i] || w.paving[i] === Paving.Path) w.paving[i] = kind === 'road' ? Paving.Road : Paving.Path;
  }
}
way(ROAD, 1.9, 'road');

// ---- the village green: trodden earth round the well, setts close round it
const WELL: [number, number] = [17.5, 16.9];
for (let y = 12; y <= 21; y++)
  for (let x = 11; x <= 24; x++) {
    const e = ((x + 0.5 - 17.6) / 5.0) ** 2 + ((y + 0.5 - 17.2) / 3.3) ** 2 + Math.sin(x * 1.7 + y * 0.9) * 0.1;
    if (e < 1 && !w.paving[I(x, y)]) w.paving[I(x, y)] = e < 0.38 ? Paving.Plaza : Paving.Yard;
  }
w.solid[I(17, 16)] = 1;

let uid = 0;
const add = (s: Structure) => { s.uid = `u${uid++}`; w.structures.push(s); return s; };
const style = { base: 'farm', region: 'oakvale', snow: false };
/** Barns and stables are drawn for the old figure: grow them to the new one (doors taller than a person). */
function grow(m: Model, k: number): Model {
  for (const v of m.vols) { v.x *= k; v.y *= k; v.z *= k; v.w *= k; v.d *= k; v.h *= k; if (v.roof) { v.roof.rise *= k; v.roof.over *= k; } }
  for (const o of m.open) { o.u *= k; o.v *= k; o.w *= k; o.h *= k; }
  return m;
}
/** A building from the generator, its box's bottom centre at (cx, cy); walls block, the doorstep does not. */
function building(kind: Kind, seed: number, cx: number, cy: number, angle: number, opts: DesignOpts, scale = 1): Structure {
  const m = place(grow(design(mulberry32(seed), kind, style, opts), scale), angle);
  const x = cx - Math.floor(m.tw / 2), y = cy - m.th;
  const st = add({ kind, x, y, w: m.tw, h: m.th, variant: 0, theme: 'farm|oakvale', model: m, door: { x: x + m.door[0], y: y + m.door[1] } });
  m.mask.forEach((row, ty) => [...row].forEach((c, tx) => { if (c === '#') w.solid[I(x + tx, y + ty)] = 1; }));
  w.solid[I(st.door!.x, st.door!.y)] = 0;
  return st;
}
function prop(kind: string, x: number, y: number, ww = 1, hh = 1, variant = 0, angle = 0): Structure {
  const st = add({ kind: kind as Structure['kind'], x, y, w: ww, h: hh, variant, theme: 'farm' });
  st.model = propModel(kind, ww, hh, variant, 'farm', angle) ?? undefined;
  for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + ww; xx++) w.solid[I(xx, yy)] = 1;
  return st;
}
/** A fence ring with a gate; `open` sides are left out (a wall closes them). Inside becomes `inner` paving. */
function fenced(x0: number, y0: number, x1: number, y1: number, gate: [number, number], inner: Paving, open: ('n' | 's' | 'w' | 'e')[] = []): void {
  const [gx, gy] = gate;
  const run = (y: number, side: 'n' | 's') => {
    if (open.includes(side)) return;
    if (gy === y) { if (gx > x0) add({ kind: 'fence', x: x0, y, w: gx - x0, h: 1, variant: 0 }); add({ kind: 'gate', x: gx, y, w: 1, h: 1, variant: 0 }); if (x1 > gx) add({ kind: 'fence', x: gx + 1, y, w: x1 - gx, h: 1, variant: 0 }); }
    else add({ kind: 'fence', x: x0, y, w: x1 - x0 + 1, h: 1, variant: 0 });
  };
  run(y0, 'n'); run(y1, 's');
  if (!open.includes('w')) add({ kind: 'fencev', x: x0, y: y0 + 1, w: 1, h: y1 - y0 - 1, variant: 0 });
  if (!open.includes('e')) add({ kind: 'fencev', x: x1, y: y0 + 1, w: 1, h: y1 - y0 - 1, variant: 0 });
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const edge = (y === y0 && !open.includes('n')) || (y === y1 && !open.includes('s')) || (x === x0 && !open.includes('w')) || (x === x1 && !open.includes('e'));
    if (edge) { if (!(x === gx && y === gy)) w.solid[I(x, y)] = 1; }
    else if (!w.solid[I(x, y)] && !w.paving[I(x, y)]) w.paving[I(x, y)] = inner;
  }
}
const front = (st: Structure): [number, number] => [st.door!.x + 0.5, st.door!.y + 0.3];

// ---- the farmstead (north-west): barn, farmhouse in an L, the yard between them, firewood by the house
const thatch = { roof: 'thatch' as const, roofTint: R.thatch[3] };
const barn = building('barn', 4, 5, 10, 0, { roof: 'shingle', roofTint: R.wood[3], wall: 'plank' }, 1.4);
const farm = building('house', 11, 12, 15, 0, { size: 1, plan: 'L', ...thatch, wall: 'timber', wallTint: R.plaster[4] });
fenced(1, barn.y + barn.h, 7, 15, [5, 15], Paving.Yard, ['n']);
// ---- north of the green: a two-storey house with a shingle roof and a lean-to
// the two-storey house north of the green is the generated sprite (gen 12), standing on its own footprint
const G12 = { cx: 20, cy: 13 }; // bottom centre of its base, in tiles
for (let y = G12.cy - 3; y < G12.cy; y++) for (let x = G12.cx - 3; x <= G12.cx + 2; x++) w.solid[I(x, y)] = 1;
const house2 = add({ kind: 'house', x: G12.cx - 3, y: G12.cy - 3, w: 6, h: 3, variant: 0, door: { x: G12.cx - 0.4, y: G12.cy } });
// ---- the inn and its stable round a courtyard open to the road
const inn = building('inn', 3, 28, 18, 0, { size: 1, plan: 'T', roof: 'tile', roofTint: R.tile[3], wall: 'timber', wallTint: R.plaster[4] });
const stable = building('stable', 6, 34, 16, 0, { roof: 'shingle', roofTint: R.wood[3] }, 1.35);
for (let y = 16; y <= 20; y++) for (let x = 31; x <= 34; x++) if (!w.solid[I(x, y)] && !w.paving[I(x, y)] && w.biome[I(x, y)] === Biome.Grass) w.paving[I(x, y)] = Paving.Yard;
// ---- south of the road: the smithy with its forge towards us and its working yard; a stone cottage with its garden
const smithy = building('smithy', 5, 22, 29, 0, { size: 1, roof: 'slate', roofTint: R.slate[3] });
const cottage = building('house', 7, 7, 30, 0, { size: 0, plan: 'rect', ...thatch, wall: 'stone', wallTint: R.stone[4] });
fenced(11, 25, 16, 30, [13, 25], Paving.Garden);
prop('leanto', 8, 12, 2, 2, 0); // the farm's woodshed against the house
for (let y = 29; y <= 31; y++) for (let x = 19; x <= 25; x++) if (!w.solid[I(x, y)] && !w.paving[I(x, y)]) w.paving[I(x, y)] = Paving.Yard; // the smith's working yard
for (const x of [11, 12]) w.paving[I(x, 15)] = Paving.Garden; // herbs by the farmhouse door
prop('table', 26, 19); prop('logseat', 25, 19); prop('stall', 20, 18, 2, 1, 1);

// ---- the ways between them, each with somewhere to go
way([[16.5, 21], [16.2, 18.5], [15.2, 14.6], [13.8, 11.8], [13.6, 8.5], [14.6, 5.2], [14.2, 3.2]], 1.0, 'path'); // the lane: green → farm → woodcutters
way([front(farm), [front(farm)[0] + 0.4, front(farm)[1] + 1.2], [14.6, 16.0]], 0.8, 'path'); // farmhouse door to the lane
way([[5.5, 15.3], [6.2, 18.5], [7.5, 21.6]], 0.9, 'path'); // the yard gate to the road
way([front(barn), [barn.door!.x + 0.5, 14.2], [5.5, 15.2]], 0.9, 'path'); // barn doors across the yard to its gate
way([front(house2), [front(house2)[0] - 0.3, 14.4], [19.2, 15.4]], 0.8, 'path'); // to the green
way([front(inn), [front(inn)[0], 20.6]], 1.0, 'path'); // inn door to the road
way([[33, 19.6], [34.8, 18.6], [36.4, 18.4]], 0.7, 'path'); // from the courtyard down to the water
const smX = smithy.x - 0.6;
way([[smX, 21.8], [smX - 0.3, 25.5], [smX + 0.4, smithy.y + smithy.h + 0.8], [front(smithy)[0], smithy.y + smithy.h + 0.9], front(smithy)], 0.8, 'path'); // round the smithy's side to its front
const coX = cottage.x + cottage.w + 0.4;
way([[coX + 0.2, 22.2], [coX, 26], [coX - 0.2, cottage.y + cottage.h + 0.9], [front(cottage)[0], cottage.y + cottage.h + 0.9], front(cottage)], 0.8, 'path');
way([[13.5, 25.2], [13.8, 22.3]], 0.7, 'path'); // garden gate to the road
for (let y = 2; y <= 4; y++) for (let x = 12; x <= 16; x++) if (!w.paving[I(x, y)] && (x - 14) ** 2 + (y - 3) ** 2 * 2 < 6) w.paving[I(x, y)] = Paving.Yard; // the clearing

// ------------------------------------------------------------------ vegetation
interface Plant { sp: Sprite; x: number; y: number }
const plants: Plant[] = [];
const rnd = mulberry32(4242);
const pools = new Map<string, Sprite[]>();
const kinds: Record<string, (k: number) => Sprite> = {
  oak: (k) => oak(mulberry32(100 + k), A, 0.95 + (k % 3) * 0.1),
  autumn: (k) => oak(mulberry32(200 + k), A, 0.9, true),
  birch: (k) => birch(mulberry32(300 + k), A, 0.9 + (k % 2) * 0.15),
  spruce: (k) => spruce(mulberry32(400 + k), A, 0.85 + (k % 3) * 0.12),
  dead: (k) => deadTree(mulberry32(500 + k), A),
  bush: (k) => bush(mulberry32(600 + k), A, 0.9 + (k % 2) * 0.2, k % 3 === 0 ? R.flower[3] : undefined),
  fern: (k) => fern(mulberry32(700 + k), A),
  reeds: (k) => reeds(mulberry32(800 + k), A),
  boulder: (k) => boulder(mulberry32(900 + k), A, 0.7 + (k % 3) * 0.25),
  stump: (k) => stump(mulberry32(950 + k), A),
  hay: (k) => haystack(mulberry32(970 + k), A),
  wood: (k) => woodpile(mulberry32(980 + k), A),
  cabbage: (k) => cabbage(mulberry32(990 + k), A),
  sapling: (k) => oak(mulberry32(1100 + k), A, 0.5),
  saplingB: (k) => birch(mulberry32(1200 + k), A, 0.55),
  saplingS: (k) => spruce(mulberry32(1300 + k), A, 0.45),
  log: (k) => fallenLog(mulberry32(1400 + k), A),
};
const VARIANTS: Record<string, number> = { log: 2, sapling: 2, saplingB: 2, saplingS: 2, oak: 5, autumn: 2, birch: 4, spruce: 5, dead: 1, bush: 4, fern: 3, reeds: 3, boulder: 3, stump: 1, hay: 1, wood: 1, cabbage: 3 };
function sprite(kind: string): Sprite {
  let pool = pools.get(kind);
  if (!pool) { pool = Array.from({ length: VARIANTS[kind] }, (_, k) => kinds[kind](k)); pools.set(kind, pool); }
  return pool[Math.floor(rnd() * pool.length)];
}
const free = (x: number, y: number, m = 0) => {
  for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) {
    const xx = x + i, yy = y + j;
    if (!inside(xx, yy) || w.solid[I(xx, yy)] || w.paving[I(xx, yy)] || w.biome[I(xx, yy)] !== Biome.Grass) return false;
  }
  return true;
};
function plant(kind: string, x: number, y: number, block = false, margin = block ? 1 : 0): boolean {
  const tx = Math.floor(x), ty = Math.floor(y - 0.2);
  if (!free(tx, ty, margin)) return false;
  const sp = sprite(kind);
  plants.push({ sp, x, y });
  if (block || sp.r >= 0.3) w.solid[I(tx, ty)] = 1;
  return true;
}
{ const wl = wellArt(A); plants.push({ sp: { ...wl, r: 0.45, shadow: ovalShadow(24 * A / 2, 9 * A / 2, 16 * A / 2, 2 * A) }, x: WELL[0], y: WELL[1] }); }

// ------------------------------------------------------------------ village life, each thing where its work is done
const things = new Map<string, Sprite>();
function thing(kind: string, x: number, y: number, solid = true): void {
  let sp = things.get(kind);
  if (!sp) { sp = VILLAGE[kind](A); things.set(kind, sp); }
  plants.push({ sp, x, y });
  if (solid) w.solid[I(Math.floor(x), Math.floor(y - 0.2))] = 1;
}
// the farm: firewood from the clearing, sawn, split and stacked by the woodshed; hay and water in the yard; the cart by its gate; washing behind the house
plants.push({ sp: sprite('wood'), x: 9.0, y: 14.6 }); w.solid[I(9, 14)] = 1;
thing('chopping', 9.8, 15.8); thing('sawhorse', 8.6, 16.6); thing('logpile', 10.9, 17.4);
plants.push({ sp: sprite('hay'), x: 3.2, y: 12.8 }); w.solid[I(3, 12)] = 1;
thing('trough', 5.6, 13.8); thing('tools', 6.5, 11.4); thing('cart', 3.4, 18.0);
thing('washing', 11.3, 10.8, false); w.solid[I(10, 10)] = 1; w.solid[I(12, 10)] = 1;
// the big house: firewood against its west wall, a bucket by the door
plants.push({ sp: sprite('wood'), x: 16.3, y: 13.0 }); w.solid[I(16, 12)] = 1; thing('bucket', 23.4, 13.5, false);
// the inn's courtyard: a rail and a trough before the stable, a cart of barrels, sacks by the cellar door
thing('hitch', 32.6, 17.6); thing('trough', 34.4, 17.9); thing('cart', 33.0, 19.9); thing('sacks', 30.7, 18.8);
// the green: buckets at the well, apples and sacks at the stall
thing('bucket', 16.3, 17.6, false); thing('bucket', 18.8, 17.5, false); thing('apples', 19.4, 19.4, false); thing('sacks', 22.2, 19.2);
// the smithy's yard: anvil, charcoal by the forge, grindstone, a wheel waiting for its tyre, the quenching trough
thing('anvil', 21.2, 30.4); thing('coal', 18.6, 29.7); thing('grindstone', 24.9, 30.5); thing('cartwheel', 25.5, 28.8); thing('trough', 22.6, 31.4);
// the cottage: hives along the garden's south fence, a barrow and tools at the gate, a bucket at the corner
thing('hives', 13.2, 31.9); thing('barrow', 14.9, 24.5); thing('tools', 16.6, 24.7); thing('bucket', 9.7, 30.3, false);
// the woodcutters' clearing at the end of the lane
thing('logpile', 13.6, 3.3); thing('chopping', 15.4, 4.0); plant('stump', 12.4, 4.7); plant('stump', 16.5, 2.8);
// the place on the bank where water is drawn
thing('bucket', 35.9, 18.3, false);
// storage against the walls on the yard side: what a household keeps outside
{
  const cl = mulberry32(55), kinds = ['barrel', 'crate', 'sacks', 'wood', 'bucket', 'tools'];
  for (const st of w.structures) {
    if (!['house', 'inn', 'smithy', 'barn', 'stable'].includes(st.kind) || !st.door) continue;
    for (let k = 0; k < 3; k++) {
      const side = cl() < 0.5 ? -1 : 1, x = side < 0 ? st.x - 1 : st.x + st.w, y = st.y + st.h - 1 - Math.floor(cl() * 2);
      if (!inside(x, y) || w.solid[I(x, y)] || w.paving[I(x, y)] === Paving.Path || w.paving[I(x, y)] === Paving.Road || w.biome[I(x, y)] !== Biome.Grass) continue;
      const kind = kinds[Math.floor(cl() * kinds.length)];
      if (kind === 'barrel' || kind === 'crate') prop(kind, x, y, 1, 1, Math.floor(cl() * 2));
      else if (kind === 'wood') { plants.push({ sp: sprite('wood'), x: x + 0.5, y: y + 0.9 }); w.solid[I(x, y)] = 1; }
      else thing(kind, x + 0.5, y + 0.9);
    }
  }
}
fenceModels(w);
// the village core is trodden mud: round every building and yard, grass only further out; puddles in it
const puddles: { x: number; y: number }[] = [];
{
  const B = new Set(['house', 'inn', 'smithy', 'barn', 'stable', 'leanto', 'shed']), dist = new Float32Array(N).fill(99), q: number[] = [];
  for (const st of w.structures) if (B.has(st.kind)) for (let y = st.y; y < st.y + st.h; y++) for (let x = st.x; x < st.x + st.w; x++) { const i = I(Math.floor(x), Math.floor(y)); dist[i] = 0; q.push(i); }
  for (let h = 0; h < q.length; h++) {
    const i = q[h], x = i % SIZE, y = (i / SIZE) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= SIZE || yy >= SIZE) continue; const j = I(xx, yy); if (dist[j] > dist[i] + 1) { dist[j] = dist[i] + 1; q.push(j); } }
  }
  const mr = mulberry32(99);
  for (let y = 0; y < VIEW_H; y++) for (let x = 0; x < SIZE; x++) {
    const i = I(x, y);
    if (dist[i] <= 2 + Math.sin(x * 0.9 + y * 1.3) * 0.9 && !w.solid[i] && !w.paving[i] && w.biome[i] === Biome.Grass) w.paving[i] = Paving.Yard;
  }
  for (let y = 0; y < VIEW_H; y++) for (let x = 0; x < SIZE; x++) if ((w.paving[I(x, y)] === Paving.Yard || w.paving[I(x, y)] === Paving.Path) && mr() < 0.06) puddles.push({ x: x + 0.3 + mr() * 0.4, y: y + 0.3 + mr() * 0.4 });
}
// art direction: wood, plaster and stone in the palette's own tones, whatever the generator picked
const TAME: Record<string, readonly [number, number, number]> = { plank: R.wood[3], log: R.wood[3], wood: R.wood[3], barrel: R.wood[3], painted: R.wood[3], timber: R.plaster[4], stone: R.stone[3], brick: R.tile[2] };
for (const st of w.structures) for (const v of st.model?.vols ?? []) {
  if (v.roof && v.roof.mat !== 'flat' && (st.kind === 'leanto' || st.kind === 'shed')) { v.roof.mat = 'shingle'; v.roof.tint = [...R.wood[3]] as typeof v.roof.tint; }
  if (st.kind === 'fence' || st.kind === 'fencev' || st.kind === 'gate') v.tint = [...(v.open && v.h <= 1 ? R.wood[4] : R.wood[3])] as typeof v.tint;
  else if (st.kind === 'barn' && v.wall === 'painted') v.tint = [...R.wood[3]] as typeof v.tint;
  if (v.roof && (st.kind === 'barn' || st.kind === 'stable') && v.roof.mat !== 'flat') { v.roof.mat = st.kind === 'barn' ? 'thatch' : 'shingle'; v.roof.tint = [...(st.kind === 'barn' ? R.thatch[2] : R.wood[3])] as typeof v.roof.tint; }
  else if (TAME[v.wall]) v.tint = [...TAME[v.wall]] as typeof v.tint;
}

// ------------------------------------------------------------------ trees and growth
plant('oak', 10.2, 19.2, true); plant('birch', 33.8, 9.6, true); plant('birch', 32.6, 26.8, true); plant('oak', 28.5, 31.5, true); plant('autumn', 3.4, 25.5, true);
const forestFloor: { x: number; y: number }[] = [];
const forest = (x: number, y: number) => {
  const north = 5.6 + Math.sin(x * 0.33) * 1.4 + Math.sin(x * 0.11) * 1.1 - y;
  const west = 1.4 + Math.sin(y * 0.42) * 1.0 - x;
  return Math.max(north, west, x - (waterField(x, y) > 0 ? 99 : 40.5));
};
for (let gy = 0; gy < VIEW_H + 1; gy += 1.45)
  for (let gx = 0; gx < SIZE; gx += 1.6) {
    const x = gx + rnd() * 1.6, y = gy + rnd() * 1.4 + 0.8, f = forest(x, y);
    const east = x > 38;
    if (f > 0.3 || (f > -1.2 && rnd() < 0.3) || (east && rnd() < 0.75)) {
      const r = rnd();
      const kind = east ? (r < 0.7 ? 'spruce' : 'birch') : y < 8 ? (r < 0.4 ? 'oak' : r < 0.68 ? 'spruce' : r < 0.9 ? 'birch' : 'autumn') : r < 0.55 ? 'oak' : 'spruce';
      if (plant(rnd() < 0.03 ? 'dead' : kind, x, y, true, f > 0.6 ? 0 : 1) && (f > -0.2 || east)) forestFloor.push({ x, y });
    }
    // where the forest gives way to the meadow: young trees, bushes, ferns, now and then a fallen trunk
    if ((f > -2 && f < 0.4) || (east && rnd() < 0.3)) {
      if (rnd() < 0.3) plant(rnd() < 0.5 ? 'sapling' : rnd() < 0.6 ? 'saplingB' : 'saplingS', gx + rnd() * 2, gy + rnd() * 1.8 + 0.6);
      if (rnd() < 0.08) plant('log', gx + rnd() * 2, gy + rnd() * 1.8 + 0.6);
    }
    const ux = gx + rnd() * 2, uy = gy + rnd() * 1.8 + 0.5, uf = forest(ux, uy);
    if (((uf > -2.2 && uf < 1.5) || ux > 38) && rnd() < 0.6) plant(rnd() < 0.5 ? 'bush' : rnd() < 0.85 ? 'fern' : 'boulder', ux, uy);
  }
// reeds and ferns along the brook, boulders where the current has left them
for (let k = 0; k + 1 < river.length; k += 2) {
  const [x, y, hw] = river[k];
  if (y < 0 || y > VIEW_H) continue;
  if (rnd() < 0.5) plant('reeds', x - hw - 0.3 - rnd() * 0.3, y + 0.5);
  if (rnd() < 0.4) plant('reeds', x + hw + 0.3 + rnd() * 0.3, y + 0.5);
  if (rnd() < 0.07) plant('boulder', x - hw - 0.8, y + 0.9);
  if (rnd() < 0.1) plant('fern', x + hw + 1, y + 0.8);
}
// cabbages on the garden ridges, herbs by the farmhouse door
for (let y = 26; y < 30; y++) for (let x = 12; x < 16; x++) for (const dx of [0.3, 0.8]) if (rnd() < 0.8) plants.push({ sp: sprite('cabbage'), x: x + dx, y: y + 0.45 });
for (const x of [11.3, 11.8, 12.3, 12.8]) plants.push({ sp: sprite('cabbage'), x, y: 15.5 });

// the ground knows what stands on it: weeds at walls and fences, leaves under trees, mud and straw where work is done
const hints: GroundHint[] = [];
for (const st of w.structures) {
  if (st.kind === 'fence' || st.kind === 'fencev') for (let k = 0; k < Math.max(st.w, st.h); k++) hints.push({ x: st.x + (st.kind === 'fence' ? k + 0.5 : 0.5), y: st.y + (st.kind === 'fence' ? 1 : k + 0.5), r: 0.7, kind: 'weeds' });
  else if (st.model && ['house', 'inn', 'smithy', 'barn', 'stable'].includes(st.kind)) { hints.push({ x: st.x - 0.2, y: st.y + st.h - 0.2, r: 1, kind: 'weeds' }); hints.push({ x: st.x + st.w + 0.2, y: st.y + st.h - 0.5, r: 1, kind: 'weeds' }); }
}
for (const p of plants) if (p.sp.r >= 0.3 && p.sp.pix.w > 100) hints.push({ x: p.x, y: p.y, r: 1.6, kind: 'leaves' });
for (const f of forestFloor) hints.push({ x: f.x, y: f.y - 0.3, r: 1.9, kind: 'forest' });
hints.push({ x: WELL[0], y: WELL[1] + 0.3, r: 1, kind: 'mud' });
for (const pd of puddles) hints.push({ x: pd.x, y: pd.y, r: 0.28, kind: 'puddle' });
hints.push({ x: 9.8, y: 15.9, r: 0.9, kind: 'straw' }, { x: 8.6, y: 16.6, r: 0.8, kind: 'straw' }, { x: 15.4, y: 4, r: 0.9, kind: 'straw' }, { x: 4, y: 12.8, r: 1.6, kind: 'straw' },
  { x: 5.6, y: 14, r: 0.8, kind: 'mud' }, { x: 34.4, y: 18.1, r: 0.9, kind: 'mud' }, { x: 21.5, y: 30.5, r: 1.4, kind: 'mud' }, { x: 32.6, y: 17.9, r: 1.2, kind: 'straw' });

// ------------------------------------------------------------------ drawing
class Sample extends Phaser.Scene {
  private actor!: LayeredActor;
  private shadow!: Phaser.GameObjects.Ellipse;
  private pos: WPos = { x: 18.5, y: 21.2 };
  private target: WPos | null = null;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private grade: GradeFX | null = null;
  private stuck = 0;
  private hood = true;
  private n = 0;
  private chimneys: [number, number][] = [];
  private puffs: { c: Phaser.GameObjects.Arc; age: number; life: number; x: number; y: number; vx: number }[] = [];

  preload(): void { this.load.image('g12', new URL('../assets/test/dum-g12.png', location.href).href); }

  /** Smoke from the chimneys: puffs rising, drifting with the wind, growing and thinning out. */
  private smoke(dt: number): void {
    for (const p of this.puffs) {
      p.age += dt / 1000;
      if (p.age > p.life) p.age -= p.life;
      const t = p.age / p.life;
      p.c.setPosition(p.x + p.vx * t * 20 + Math.sin(t * 5 + p.x) * 2, p.y - t * 36).setRadius(2 + t * 7).setAlpha((1 - t) * 0.4 * Math.min(1, t * 6));
    }
  }
  private water: number[] = [];
  private waterW = 0;
  private waterMask = new Uint8Array(0);
  private glints: { r: Phaser.GameObjects.Rectangle; age: number; life: number; vy: number; len: number }[] = [];
  private flowRnd = mulberry32(77);

  private respawn(g: { r: Phaser.GameObjects.Rectangle; age: number; life: number; vy: number; len: number }, first = false) {
    const i = this.water[Math.floor(this.flowRnd() * this.water.length)];
    g.len = (1 + Math.floor(this.flowRnd() * 3)) * A;
    g.life = 1.6 + this.flowRnd() * 2.4;
    g.age = first ? this.flowRnd() * g.life : 0;
    g.vy = (5 + this.flowRnd() * 8) * A;
    g.r.setPosition(i % this.waterW, Math.floor(i / this.waterW)).setSize(1, g.len);
    return g;
  }

  /** Move the current along: each streak drifts down, fades in and out, and starts again elsewhere. */
  private flow(dt: number): void {
    for (const g of this.glints) {
      g.age += dt / 1000;
      g.r.y += (g.vy * dt) / 1000;
      const yy = Math.round(g.r.y + g.len), xx = Math.round(g.r.x);
      if (g.age > g.life || !this.waterMask[yy * this.waterW + xx]) { this.respawn(g); continue; }
      g.r.setAlpha(Math.sin((Math.PI * g.age) / g.life) * 0.55);
    }
  }

  constructor() { super('sample'); }

  async create(): Promise<void> {
    const cam = this.cameras.main;
    const layers = paintGround(w, 0, 0, SIZE - 1, VIEW_H - 1, A, hints, { ways, water: waterField });
    const shade = new Uint8Array(layers.W * layers.H);
    const mark = (x: number, y: number, v: number) => { if (x >= 0 && y >= 0 && x < layers.W && y < layers.H && shade[y * layers.W + x] < v) shade[y * layers.W + x] = v; };
    // shadows of buildings and props from their 3D shape, all from the same sun
    const LEVEL = [0, 1, 2, 2, 3];
    for (const st of w.structures) {
      if (!st.model) continue;
      const sh = groundShadowCached(st.model, SUN.kx, SUN.ky, false);
      const bx = (st.x * 16 + sh.x0) * A, by = (st.y * 16 + sh.y0) * A;
      for (let y = 0; y < sh.h; y++) for (let x = 0; x < sh.w; x++) { const v = sh.data[y * sh.w + x]; if (v) for (let j = 0; j < A; j++) for (let i = 0; i < A; i++) mark(bx + x * A + i, by + y * A + j, LEVEL[v]); }
    }
    for (const p of plants) {
      const s = p.sp.shadow;
      if (!s) continue;
      const fx = Math.round(toPx(p.x)), fy = Math.round(toPx(p.y));
      for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (s.data[y * s.w + x]) mark(fx + s.dx + x, fy + s.dy + y, 2);
    }
    { const gx = toPx(G12.cx), gy = toPx(G12.cy);
      // walls up to the eaves, then the roof narrowing to its ridge
      for (let h = 0; h <= 120; h += 2) {
        const narrow = h > 70 ? (h - 70) / 50 : 0, half = 100 * (1 - narrow * 0.85), depth = 64 * (1 - narrow * 0.6);
        for (let y = Math.round(gy - depth + SUN.ky * h); y <= gy + SUN.ky * h; y++) for (let x = Math.round(gx - half + SUN.kx * h); x <= gx + half + SUN.kx * h; x++) mark(x, y, 2);
      } }
    this.addPix(groundPix(layers, shade), 0, 0, 0);
    this.add.image(toPx(G12.cx) - 150, toPx(G12.cy) + 4 - 296, 'g12').setOrigin(0).setDepth(10 + (toPx(G12.cy) + 4) / 1e5);

    // the footbridge: deck, abutments and posts on the ground, railings standing with the figures
    let bx0 = 1e9, bx1 = -1, by0 = 1e9, by1 = -1;
    for (let y = 0; y < VIEW_H; y++) for (let x = 0; x < SIZE; x++) if (w.paving[I(x, y)] === Paving.Bridge) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
    if (bx1 >= 0) {
      const L = (bx1 - bx0 + 1) * T + 16 * A, D = (by1 - by0 + 1) * T - 3 * A;
      const left = bx0 * T - 8 * A, top = by0 * T + A;
      const b = bridgeArt(L, D, A, w.seed);
      this.addPix(b.deck, left, top, 0.5);
      // its shade on the water, the same sun as everything else
      const sh = this.add.rectangle(left + b.shade[0], top + b.shade[1], b.shade[2], b.shade[3], Phaser.Display.Color.GetColor(...SHADOW), 0.35).setOrigin(0).setDepth(0.4);
      void sh;
      this.addPix(b.railN, left + b.railNAt[0], top + b.railNAt[1], 10 + (top + b.footN) / 1e5);
      this.addPix(b.railS, left + b.railSAt[0], top + b.railSAt[1], 10 + (top + b.footS) / 1e5);
    }
    // the current: thin light streaks drifting downstream over open water, fading in and out
    this.water = waterPixels(layers);
    this.waterW = layers.W;
    this.waterMask = new Uint8Array(layers.W * layers.H);
    for (const i of this.water) this.waterMask[i] = 1;
    const glintCol = Phaser.Display.Color.GetColor(...R.water[5]);
    if (this.water.length) for (let k = 0; k < 110; k++) this.glints.push(this.respawn({ r: this.add.rectangle(0, 0, 1, 1, glintCol, 1).setOrigin(0).setDepth(0.3), age: 0, life: 1, vy: 0, len: 1 }, true));

    // buildings split along the back of their footprint: behind it under the figures, the rest over them
    for (const st of w.structures) {
      if (!st.model) continue;
      const r = renderModel(st.model, A);
      const img = snap(r.pix.outlined());
      const left = Math.round(toPx(st.x + st.w / 2) - r.pix.w / 2) - 1, top = toPx(st.y + st.h) - r.pix.h - 1;
      if (['house', 'inn', 'smithy'].includes(st.kind)) for (const [cx, cy] of r.chimneys) this.chimneys.push([left + cx + 1, top + cy + 1]);
      if (['house', 'smithy', 'inn'].includes(st.kind)) this.split(st.model, img, left, top, toPx(st.x), toPx(st.y));
      else this.addPix(img, left, top, 10 + (toPx(st.y + st.h) - T / 2) / 1e5);
    }
    // a stone step at every door
    for (const st of w.structures) {
      if (!st.door || !st.model || !['house', 'inn', 'smithy'].includes(st.kind)) continue;
      const step = doorStep(14 * A, A);
      this.addPix(step, toPx(st.door.x + 0.5) - step.w / 2, toPx(st.door.y) - T + 2 * A, 0.8);
    }
    for (const p of plants) {
      const fx = Math.round(toPx(p.x)), fy = Math.round(toPx(p.y));
      this.addPix(p.sp.pix, fx - p.sp.ax, fy - p.sp.ay, 10 + fy / 1e5);
    }

    const smokeCol = Phaser.Display.Color.GetColor(196, 192, 184), pr = mulberry32(5);
    for (const [x, y] of this.chimneys) for (let k = 0; k < 7; k++) {
      const life = 2.6 + pr() * 0.8;
      this.puffs.push({ c: this.add.circle(x, y, 2, smokeCol, 0).setDepth(31), age: (k / 7) * life, life, x, y, vx: 0.6 + pr() * 0.6 });
    }
    // the figure, with the same shadow colour as everything else
    this.shadow = this.add.ellipse(0, 0, 11 * A, 4 * A, Phaser.Display.Color.GetColor(...SHADOW), 0.45).setDepth(5);
    this.actor = await LayeredActor.load(this, new URL('../assets/postavy/poutnik/', location.href).href);
    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('UP,DOWN,LEFT,RIGHT,W,A,S,D,SHIFT') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.on('keydown-ONE', () => { this.hood = !this.hood; this.actor.wear([...this.actor.wearing.filter((n) => n !== 'hood' && n !== 'helmet'), this.hood ? 'hood' : 'helmet']); });
    kb.on('keydown-TWO', () => this.actor.toggle('shield'));
    kb.on('keydown-THREE', () => this.actor.toggle('sword'));
    kb.on('keydown-FOUR', () => this.actor.toggle('cloak'));
    kb.on('keydown-FIVE', () => this.actor.toggle('armor'));
    kb.on('keydown-G', () => { if (this.grade) { cam.resetPostPipeline(); this.grade = null; } else this.addGrade(); });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => { this.target = { x: fromPx(p.worldX), y: fromPx(p.worldY) }; this.stuck = 0; });
    if (params.has('grade')) this.addGrade();
    cam.setBounds(0, 0, SIZE * T, VIEW_H * T);
    this.fit();
    this.scale.on('resize', () => this.fit());
    (window as unknown as { __world: unknown }).__world = w;
    (window as unknown as { __sample: unknown }).__sample = { scene: this, actor: this.actor, pos: () => this.pos, walkTo: (x: number, y: number) => { this.target = { x, y }; } };
  }

  /** A building in two layers: what is behind its footprint's back edge goes under the figures. */
  private split(m: Model, img: Pix, left: number, top: number, boxX: number, boxY: number): void {
    const a = Math.floor((left - boxX) / A), edge1 = backEdge(m, a, a + Math.ceil(img.w / A) + 1);
    const under = new Pix(img.w, img.h), over = new Pix(img.w, img.h);
    for (let x = 0; x < img.w; x++) {
      const k = Math.floor((left + x - boxX) / A) - a, ey = boxY + edge1[Math.max(0, Math.min(edge1.length - 1, k))] * A - top;
      for (let y = 0; y < img.h; y++) {
        const i = (y * img.w + x) * 4;
        if (img.data[i + 3]) (y >= ey ? under : over).data.set(img.data.subarray(i, i + 4), i);
      }
    }
    this.addPix(under, left, top, 1);
    this.addPix(over, left, top, 30);
  }

  private addGrade(): void {
    if (this.renderer.type !== Phaser.WEBGL) return;
    try {
      (this.renderer as Phaser.Renderer.WebGL.WebGLRenderer).pipelines.addPostPipeline('WyrmGrade', GradeFX);
      this.cameras.main.setPostPipeline('WyrmGrade');
      this.grade = this.cameras.main.getPostPipeline('WyrmGrade') as GradeFX;
      this.grade.grade = gradeAt(HOUR);
    } catch { this.grade = null; }
  }

  private addPix(p: Pix, x: number, y: number, depth: number): void {
    const key = `p${this.n++}`;
    this.textures.addCanvas(key, p.toCanvas());
    this.add.image(Math.round(x), Math.round(y), key).setOrigin(0).setDepth(depth);
  }

  private fit(): void {
    const { width, height } = this.scale.gameSize;
    // about 12 tiles across the shorter side, whole-number zoom
    const z = Number(params.get('zoom')) || Math.max(1, Math.round(Math.min(width, height) / (T * 12)));
    this.cameras.main.setZoom(z);
    const hud = document.getElementById('hud');
    if (hud) hud.innerHTML = `<b>${sampleText().title}</b> · ${sampleText().info(z, `${HOUR}:00`)}<br>${sampleText().help}`;
  }

  update(_t: number, dt: number): void {
    if (!this.actor) return;
    this.flow(dt);
    this.smoke(dt);
    const k = this.keys;
    let vx = (k.RIGHT.isDown || k.D.isDown ? 1 : 0) - (k.LEFT.isDown || k.A.isDown ? 1 : 0);
    let vy = (k.DOWN.isDown || k.S.isDown ? 1 : 0) - (k.UP.isDown || k.W.isDown ? 1 : 0);
    if (vx || vy) this.target = null;
    else if (this.target) {
      const dx = this.target.x - this.pos.x, dy = this.target.y - this.pos.y, d = Math.hypot(dx, dy);
      if (d < 0.08 || this.stuck > 300) this.target = null; else { vx = dx / d; vy = dy / d; }
    }
    const len = Math.hypot(vx, vy);
    const speed = (k.SHIFT.isDown ? 5.8 : 3.2) * (dt / 1000); // tiles per frame
    let moved = 0;
    if (len) {
      const next = moveBody(w, this.pos, (vx / len) * speed, (vy / len) * speed, PERSON);
      moved = Math.hypot(next.x - this.pos.x, next.y - this.pos.y);
      this.stuck = moved < speed * 0.2 ? this.stuck + dt : 0;
      this.pos = next;
    }
    this.actor.x = Math.round(toPx(this.pos.x));
    this.actor.y = Math.round(toPx(this.pos.y));
    this.shadow.setPosition(this.actor.x + 2 * A, this.actor.y);
    this.actor.update(dt, len ? dirOf(vx, vy) : this.actor.dir, moved > 0 ? moved / (dt / 1000) / 3.2 : 0);
    const cam = this.cameras.main, z = cam.zoom;
    cam.setScroll(Math.round(this.actor.x * z) / z - cam.width / 2, Math.round((this.actor.y - 22) * z) / z - cam.height / 2);
  }
}

new Phaser.Game({
  type: params.has('canvas') ? Phaser.CANVAS : Phaser.AUTO,
  parent: 'game',
  pixelArt: true,
  roundPixels: true,
  backgroundColor: '#1c1826',
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
  scene: [Sample],
});
