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
import { GroundHint, groundPix, paintGround, waterPixels } from '../src/gfx/hd/ground';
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
const SIZE = 44, VIEW_H = 36, N = SIZE * SIZE;
const w: World = {
  seed: 32, size: SIZE, biome: new Uint8Array(N).fill(Biome.Grass), deco: new Uint8Array(N), elevation: new Float32Array(N).fill(0.45), level: new Uint8Array(N),
  ramp: new Uint8Array(N), paving: new Uint8Array(N), solid: new Uint8Array(N), region: new Uint8Array(N).fill(255), pois: [], structures: [], roads: [], stakes: [], regions: [], start: { x: 18, y: 21 },
};
const I = (x: number, y: number) => y * SIZE + x;
const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < SIZE && y < VIEW_H;

// a brook from north to south, a cart road across it on a plank bridge
// the brook meanders and changes width; narrow where the road crosses it
const riverC = (y: number) => 36 + Math.sin(y * 0.17) * 1.6 + Math.sin(y * 0.41 + 1) * 0.5;
const riverHW = (y: number) => (Math.abs(y - 20.5) < 2.5 ? 1 : 1.1 + 0.45 * Math.sin(y * 0.29 + 2));
const riverX = (y: number) => Math.round(riverC(y) - riverHW(y));
for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (Math.abs(x + 0.5 - riverC(y + 0.5)) < riverHW(y + 0.5)) w.biome[I(x, y)] = Biome.River;
const roadY = (x: number) => (x < 29 ? 20 + Math.round(Math.sin(x * 0.17 + 1) * 0.8) : 20);
for (let x = 0; x < SIZE; x++) for (const y of [roadY(x), roadY(x) + 1]) w.paving[I(x, y)] = w.biome[I(x, y)] === Biome.River ? Paving.Bridge : Paving.Road;
// the village green: trodden earth in an uneven oval, cobbled round the well
for (let y = 11; y <= 20; y++)
  for (let x = 11; x <= 24; x++) {
    const e = ((x + 0.5 - 17.6) / 5.4) ** 2 + ((y + 0.5 - 16.4) / 3.7) ** 2 + Math.sin(x * 1.7 + y * 0.9) * 0.12;
    if (e < 1 && !w.paving[I(x, y)]) w.paving[I(x, y)] = e < 0.5 ? Paving.Plaza : Paving.Yard;
  }

let uid = 0;
const add = (s: Structure) => { s.uid = `u${uid++}`; w.structures.push(s); return s; };
const style = { base: 'farm', region: 'oakvale', snow: false };

/** A path of trodden earth from (x, y) straight to the nearest paved tile in direction dy. */
function pathFrom(x: number, y: number, dy: number): void {
  for (let yy = y; yy >= 0 && yy < SIZE; yy += dy) {
    const pv = w.paving[I(x, yy)];
    if (pv && pv !== Paving.Yard && yy !== y) break;
    if (!w.solid[I(x, yy)]) w.paving[I(x, yy)] = yy === y ? Paving.Yard : Paving.Path;
  }
}
/** A building from the generator, its box's bottom centre at (cx, cy); walls block, the doorstep does not. */
function building(kind: Kind, seed: number, cx: number, cy: number, angle: number, opts: DesignOpts): Structure {
  const m = place(design(mulberry32(seed), kind, style, opts), angle);
  const x = cx - Math.floor(m.tw / 2), y = cy - m.th;
  const st = add({ kind, x, y, w: m.tw, h: m.th, variant: 0, theme: 'farm|oakvale', model: m, door: { x: x + m.door[0], y: y + m.door[1] } });
  m.mask.forEach((row, ty) => [...row].forEach((c, tx) => { if (c === '#') w.solid[I(x + tx, y + ty)] = 1; }));
  const d = st.door!;
  w.solid[I(d.x, d.y)] = 0;
  pathFrom(d.x, d.y, d.y < roadY(d.x) ? 1 : -1);
  return st;
}
function prop(kind: string, x: number, y: number, ww = 1, hh = 1, variant = 0, angle = 0): Structure {
  const st = add({ kind: kind as Structure['kind'], x, y, w: ww, h: hh, variant, theme: 'farm' });
  st.model = propModel(kind, ww, hh, variant, 'farm', angle) ?? undefined;
  for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + ww; xx++) w.solid[I(xx, yy)] = 1;
  return st;
}

const thatch = { roof: 'thatch' as const, roofTint: R.thatch[3] };
building('house', 11, 9, 17, 0, { size: 1, ...thatch, wall: 'timber', wallTint: R.plaster[4] });
building('house', 23, 17, 12, 0, { size: 2, roof: 'shingle', roofTint: R.wood[3], wall: 'plank', wallTint: R.wood[3] });
building('inn', 3, 27, 16, 0, { size: 1, roof: 'tile', roofTint: R.tile[3], wall: 'timber', wallTint: R.plaster[4] });
building('smithy', 5, 23, 29, Math.PI, { size: 1, roof: 'slate', roofTint: R.slate[3] });
building('house', 7, 7, 30, 0, { size: 0, ...thatch, wall: 'stone', wallTint: R.stone[4] });

w.solid[I(17, 15)] = 1; // the well (drawn below with the plants)
prop('leanto', 4, 14, 2, 2, 0);
prop('shed', 29, 27, 2, 2, 1);
prop('stall', 19, 16, 2, 1, 1);
prop('barrel', 32, 14); prop('barrel', 32, 15, 1, 1, 1); prop('crate', 31, 15, 1, 1, 1);
prop('table', 28, 18); prop('logseat', 27, 18);
prop('barrel', 27, 25, 1, 1, 1); prop('workbench', 19, 25);

// a kitchen garden behind a fence, its gate towards the road
const gx0 = 11, gy0 = 24, gx1 = 16, gy1 = 29, gate = 13;
add({ kind: 'fence', x: gx0, y: gy0, w: gate - gx0, h: 1, variant: 0 });
add({ kind: 'gate', x: gate, y: gy0, w: 1, h: 1, variant: 0 });
add({ kind: 'fence', x: gate + 1, y: gy0, w: gx1 - gate, h: 1, variant: 0 });
add({ kind: 'fence', x: gx0, y: gy1, w: gx1 - gx0 + 1, h: 1, variant: 0 });
add({ kind: 'fencev', x: gx0, y: gy0 + 1, w: 1, h: gy1 - gy0 - 1, variant: 0 });
add({ kind: 'fencev', x: gx1, y: gy0 + 1, w: 1, h: gy1 - gy0 - 1, variant: 0 });
for (let y = gy0; y <= gy1; y++) for (let x = gx0; x <= gx1; x++) {
  if (y === gy0 || y === gy1 || x === gx0 || x === gx1) { if (!(x === gate && y === gy0)) w.solid[I(x, y)] = 1; }
  else w.paving[I(x, y)] = Paving.Garden;
}
pathFrom(gate, gy0 - 1, -1);
fenceModels(w);
// art direction: wood, plaster and stone in the palette's own tones, whatever the generator picked
const TAME: Record<string, readonly [number, number, number]> = { plank: R.wood[3], log: R.wood[3], wood: R.wood[3], barrel: R.wood[3], painted: R.wood[3], timber: R.plaster[4], stone: R.stone[3], brick: R.tile[2] };
const tame = () => { for (const st of w.structures) for (const v of st.model?.vols ?? []) {
  // sheds get honest shingle roofs, not mossy patches
  if (v.roof && v.roof.mat !== 'flat' && (st.kind === 'leanto' || st.kind === 'shed')) { v.roof.mat = 'shingle'; v.roof.tint = [...R.wood[3]] as typeof v.roof.tint; }
  // fences and gates: one timber throughout, posts and rails alike, caps a shade lighter
  if (st.kind === 'fence' || st.kind === 'fencev' || st.kind === 'gate') v.tint = [...(v.open && v.h <= 1 ? R.wood[4] : R.wood[3])] as typeof v.tint;
  else if (TAME[v.wall]) v.tint = [...TAME[v.wall]] as typeof v.tint;
} };
tame();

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
function plant(kind: string, x: number, y: number, block = false): boolean {
  const tx = Math.floor(x), ty = Math.floor(y - 0.2);
  if (!free(tx, ty, block ? 1 : 0)) return false;
  const sp = sprite(kind);
  plants.push({ sp, x, y });
  if (block || sp.r >= 0.3) w.solid[I(tx, ty)] = 1;
  return true;
}
{ const wl = wellArt(A); plants.push({ sp: { ...wl, r: 0.45, shadow: ovalShadow(24 * A / 2, 9 * A / 2, 16 * A / 2, 2 * A) }, x: 17.5, y: 15.9 }); }
// ------------------------------------------------------------------ village life, each thing where its work is done
const things = new Map<string, Sprite>();
function thing(kind: string, x: number, y: number, solid = true): void {
  let sp = things.get(kind);
  if (!sp) { sp = VILLAGE[kind](A); things.set(kind, sp); }
  plants.push({ sp, x, y });
  if (solid) w.solid[I(Math.floor(x), Math.floor(y - 0.2))] = 1;
}
/** A trodden path along a line of points (tiles): only over open grass. */
function trail(pts: [number, number][]): void {
  for (let k = 0; k + 1 < pts.length; k++) {
    const [ax, ay] = pts[k], [bx, by] = pts[k + 1], n = Math.ceil(Math.hypot(bx - ax, by - ay) * 3);
    for (let j = 0; j <= n; j++) {
      const x = Math.floor(ax + ((bx - ax) * j) / n), y = Math.floor(ay + ((by - ay) * j) / n);
      if (inside(x, y) && !w.solid[I(x, y)] && !w.paving[I(x, y)] && w.biome[I(x, y)] === Biome.Grass) w.paving[I(x, y)] = Paving.Path;
    }
  }
}
// firewood: logs dragged from the forest, sawn on the horse, split on the block, stacked under the woodshed
thing('logpile', 2.4, 18.3); thing('sawhorse', 4.6, 18.5); thing('chopping', 6.1, 17.9);
// herbs by the kitchen door of the first cottage
for (const x of [11, 12]) w.paving[I(x, 17)] = Paving.Garden;
const herbBed: [number, number][] = [[11.3, 17.5], [11.8, 17.5], [12.3, 17.5], [12.8, 17.5]];
// behind the big house: the wash hung out between two posts; a farmyard on its east side, hay and a trough for the beasts
thing('washing', 16.6, 6.9, false); w.solid[I(15, 6)] = 1; w.solid[I(17, 6)] = 1;
const fy0 = 7, fy1 = 11, fx0 = 20, fx1 = 25, fgate = 22;
add({ kind: 'fence', x: fx0, y: fy0, w: fx1 - fx0 + 1, h: 1, variant: 0 });
add({ kind: 'fence', x: fx0, y: fy1, w: fgate - fx0, h: 1, variant: 0 });
add({ kind: 'gate', x: fgate, y: fy1, w: 1, h: 1, variant: 0 });
add({ kind: 'fence', x: fgate + 1, y: fy1, w: fx1 - fgate, h: 1, variant: 0 });
add({ kind: 'fencev', x: fx0, y: fy0 + 1, w: 1, h: fy1 - fy0 - 1, variant: 0 });
add({ kind: 'fencev', x: fx1, y: fy0 + 1, w: 1, h: fy1 - fy0 - 1, variant: 0 });
for (let y = fy0; y <= fy1; y++) for (let x = fx0; x <= fx1; x++) {
  if (y === fy0 || y === fy1 || x === fx0 || x === fx1) { if (!(x === fgate && y === fy1)) w.solid[I(x, y)] = 1; }
  else w.paving[I(x, y)] = Paving.Yard;
}
pathFrom(fgate, fy1 + 1, 1);
plants.push({ sp: sprite('hay'), x: 21.9, y: 9.7 }); w.solid[I(21, 9)] = 1;
thing('tools', 22.9, 9.6); thing('trough', 23.9, 10.7);
// the inn: a rail and a trough for travellers' horses by the road, a cart of barrels being unloaded, sacks by the cellar
thing('hitch', 29.7, 18.7); thing('trough', 31.5, 18.9); thing('cart', 33.0, 17.6); thing('sacks', 31.4, 16.8);
// the well: buckets set down at its foot; the stall: apples and sacks
thing('bucket', 16.3, 16.7, false); thing('bucket', 18.8, 16.6, false); thing('apples', 19.2, 17.6, false); thing('sacks', 21.4, 17.3);
// the smithy: anvil before the door, charcoal by the forge, grindstone by the bench, a wheel waiting for its tyre
thing('anvil', 27.2, 29.5); thing('coal', 27.6, 28.2); thing('grindstone', 18.3, 26.9); thing('cartwheel', 19.5, 28.6);
// the kitchen garden: hives along its south fence, a barrow and a rake at the gate
thing('hives', 13.0, 31.0); thing('barrow', 14.8, 23.5); thing('tools', 16.2, 23.7);
// paths where people really walk: into the forest to the woodcutters' place, down to the brook for water
trail([[17.5, 7.6], [16.5, 5.5], [15, 3.6]]);
for (let y = 2; y <= 4; y++) for (let x = 12; x <= 16; x++) if (!w.paving[I(x, y)] && (x - 14) ** 2 + (y - 3) ** 2 * 2 < 6) w.paving[I(x, y)] = Paving.Path;
thing('logpile', 13.6, 3.2); thing('chopping', 15.4, 3.9); plant('stump', 12.4, 4.6); plant('stump', 16.4, 2.8);
trail([[30.5, 21.5], [31.6, 22.6], [32.5, 23.7]]);
thing('bucket', 32.7, 23.4, false);
fenceModels(w);
tame();

// a few trees placed by hand around the village
plant('oak', 11.6, 12.6, true); plant('birch', 32.6, 9.4, true); plant('birch', 32.2, 26.5, true); plant('oak', 31, 31.5, true);
plant('autumn', 3.4, 24.5, true); plant('hay', 26.5, 31.2); plant('wood', 4.6, 16.2); plant('stump', 29.5, 23.6);
// forest: north, west, and across the brook; trees on a loose grid, undergrowth along its edge
const forestFloor: { x: number; y: number }[] = [];
const forest = (x: number, y: number) => {
  const north = 6.5 + Math.sin(x * 0.33) * 1.6 + Math.sin(x * 0.11) * 1.2 - y;
  const west = 2.6 + Math.sin(y * 0.42) * 1.1 - x;
  const east = x - (riverC(y) + 3.6);
  return Math.max(north, west, east);
};
for (let gy = 0; gy < VIEW_H + 1; gy += 1.9)
  for (let gx = 0; gx < SIZE; gx += 2.1) {
    const x = gx + rnd() * 1.6, y = gy + rnd() * 1.4 + 0.8, f = forest(x, y);
    if (f > 0.3 || (f > -1.2 && rnd() < 0.3)) {
      const east = x > riverC(y);
      const r = rnd();
      const kind = east ? (r < 0.75 ? 'spruce' : 'birch') : y < 9 ? (r < 0.4 ? 'oak' : r < 0.68 ? 'spruce' : r < 0.9 ? 'birch' : 'autumn') : r < 0.55 ? 'oak' : 'spruce';
      if (plant(rnd() < 0.03 ? 'dead' : kind, x, y, true) && f > -0.2) forestFloor.push({ x, y });
    }
    // young trees and fallen wood where the forest gives way to the meadow
    if (f > -2 && f < 0.4 && rnd() < 0.3) plant(rnd() < 0.5 ? 'sapling' : rnd() < 0.6 ? 'saplingB' : 'saplingS', gx + rnd() * 2, gy + rnd() * 1.8 + 0.6);
    if (f > -0.5 && rnd() < 0.08) plant('log', gx + rnd() * 2, gy + rnd() * 1.8 + 0.6);
    // undergrowth: bushes, ferns, now and then a boulder, thickest just outside the trees
    const ux = gx + rnd() * 2, uy = gy + rnd() * 1.8 + 0.5, uf = forest(ux, uy);
    if (uf > -2.2 && uf < 1.5 && rnd() < 0.7) plant(rnd() < 0.5 ? 'bush' : rnd() < 0.85 ? 'fern' : 'boulder', ux, uy);
  }
// reeds along the brook, boulders on its banks
for (let y = 0; y < VIEW_H; y++) {
  const l = riverC(y + 0.5) - riverHW(y + 0.5), r = riverC(y + 0.5) + riverHW(y + 0.5);
  if (rnd() < 0.55) plant('reeds', l - 0.35 - rnd() * 0.3, y + 0.5 + rnd() * 0.4);
  if (rnd() < 0.4) plant('reeds', r + 0.3 + rnd() * 0.3, y + 0.5 + rnd() * 0.4);
  if (rnd() < 0.08) plant('boulder', l - 0.8, y + 0.9);
  if (rnd() < 0.12) plant('fern', r + 0.9, y + 0.8);
}
// cabbages on the garden ridges
for (let y = gy0 + 1; y < gy1; y++) for (let x = gx0 + 1; x < gx1; x++) for (const dx of [0.3, 0.8]) if (rnd() < 0.8) plants.push({ sp: sprite('cabbage'), x: x + dx, y: y + 0.45 });
for (const [x, y] of herbBed) plants.push({ sp: sprite('cabbage'), x, y });

// the ground knows what stands on it: weeds at walls and fences, leaves under trees, mud and straw where work is done
const hints: GroundHint[] = [];
for (const st of w.structures) {
  if (st.kind === 'fence' || st.kind === 'fencev') for (let k = 0; k < Math.max(st.w, st.h); k++) hints.push({ x: st.x + (st.kind === 'fence' ? k + 0.5 : 0.5), y: st.y + (st.kind === 'fence' ? 1 : k + 0.5), r: 0.7, kind: 'weeds' });
  else if (st.model && ['house', 'inn', 'smithy'].includes(st.kind)) { hints.push({ x: st.x - 0.2, y: st.y + st.h - 0.2, r: 1, kind: 'weeds' }); hints.push({ x: st.x + st.w + 0.2, y: st.y + st.h - 0.5, r: 1, kind: 'weeds' }); }
}
for (const p of plants) if (p.sp.r >= 0.3 && p.sp.pix.w > 100) hints.push({ x: p.x, y: p.y, r: 1.6, kind: 'leaves' });
for (const f of forestFloor) hints.push({ x: f.x, y: f.y - 0.3, r: 1.9, kind: 'forest' });
hints.push({ x: 6.1, y: 17.9, r: 0.9, kind: 'straw' }, { x: 4.6, y: 18.5, r: 0.8, kind: 'straw' }, { x: 15.4, y: 3.9, r: 0.9, kind: 'straw' }, { x: 22.5, y: 9.8, r: 1.4, kind: 'straw' }, { x: 23.9, y: 10.9, r: 0.8, kind: 'mud' }, { x: 31.5, y: 19.1, r: 0.9, kind: 'mud' }, { x: 17.5, y: 16.6, r: 1, kind: 'mud' }, { x: 23, y: 26.6, r: 1.6, kind: 'mud' }, { x: 20, y: 17.3, r: 1.2, kind: 'straw' }, { x: 26.5, y: 31.4, r: 1.4, kind: 'straw' });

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
    const layers = paintGround(w, 0, 0, SIZE - 1, VIEW_H - 1, A, hints);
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
    this.addPix(groundPix(layers, shade), 0, 0, 0);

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
      if (['house', 'smithy', 'inn'].includes(st.kind)) this.split(st.model, img, left, top, toPx(st.x), toPx(st.y));
      else this.addPix(img, left, top, 10 + (toPx(st.y + st.h) - T / 2) / 1e5);
    }
    // a stone step at every door
    for (const st of w.structures) {
      if (!st.door || !['house', 'inn', 'smithy'].includes(st.kind)) continue;
      const step = doorStep(14 * A, A);
      this.addPix(step, toPx(st.door.x + 0.5) - step.w / 2, toPx(st.door.y) - T + 2 * A, 0.8);
    }
    for (const p of plants) {
      const fx = Math.round(toPx(p.x)), fy = Math.round(toPx(p.y));
      this.addPix(p.sp.pix, fx - p.sp.ax, fy - p.sp.ay, 10 + fy / 1e5);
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
