// Dev tool: `npx vite` → /nastroje/ves32.html — the sample village laid out as a village: the generated
// buildings (scripts/vzory-budov.ts SCENES, FLUX Klein) round a green, a road along the south, a brook with a
// mill and a bridge. Built on nastroje/ukazka32.ts (same drawing, same parameters: ?nova, ?time, ?canvas, ?lang).
import Phaser from 'phaser';
import { initLang, objText, sampleText } from '../src/i18n';
import { DesignOpts, Kind, Model, PROPORTIONS_A, design, place, propModel, setProportions } from '../src/world/arch';
import { fenceModels } from '../src/world/poi';
import { mulberry32 } from '../src/world/rng';
import { Biome, Paving, Structure, World } from '../src/world/types';
import { PERSON, WPos, moveBody } from '../src/world/space';
import { OBJECTS, Usable, WorldObject, nearestUsable, pickFor, usableVerb } from '../src/world/objects';
import { backEdge, groundShadowCached, renderModel } from '../src/gfx/render3d';
import { GroundHint, RampTexture, Way, groundPix, groundTexture, paintGround, waterPixels } from '../src/gfx/hd/ground';
import { bridgeArt, doorStep, ovalShadow, wellArt } from '../src/gfx/hd/props';
import { VILLAGE } from '../src/gfx/hd/village';
import { SUN, Sprite, fallenLog, birch, boulder, bush, cabbage, deadTree, fern, haystack, oak, reeds, spruce, stump, treeFromImage, woodpile } from '../src/gfx/hd/flora';
import { R, SHADOW, snap } from '../src/gfx/hd/palette';
import { Pix } from '../src/gfx/pixel';
import { fromPx, setArt, toPx } from '../src/gfx/scale';
import { dirOf } from '../src/gfx/sheets';
import { LayeredActor } from '../src/game/LayeredActor';
import { GradeFX, gradeAt } from '../src/game/GradeFX';
import { Ambience } from '../src/game/Ambience';
import bigSmithyMeta from '../public/assets/test/kovarna-velka-k1.json';
import bigInnMeta from '../public/assets/test/hostinec-velky-k1.json';
import bigRowMeta from '../public/assets/test/radove-domy-velke-k1.json';
import bigGateMeta from '../public/assets/test/brana-velka-k1.json';
import bigMillMeta from '../public/assets/test/mlyn-velky-k1.json';
import bigChapelMeta from '../public/assets/test/kaple-velka-k1.json';
import bigCottageMeta from '../public/assets/test/chalupa-velka-k1.json';
import bigBarnMeta from '../public/assets/test/stodola-velka-k1.json';
import bigFarmMeta from '../public/assets/test/dlouhy-dum-velky-k1.json';

const params = new URLSearchParams(location.search);
// ?nova: everything in the new look at once (the generated nature, ground textures and repainted buildings);
// any single parameter given as well overrides its default here
const NEW_LOOK: Record<string, string> = {
  trava: '1', hlina: '1', cesta: '1', dub: '1,2,3,4', briza: '1,2,3,4', smrk: '1,2,3', ker: '4,5,6', kapradi: '3,4', rakos: '3,4,5',
  kamen: '3,4,5', parez: '3,4', kmen: '3,4', vetve: '1,2,3,4', houby: '1,2,3', budovy: '1',
};
if (params.has('nova')) for (const [k, v] of Object.entries(NEW_LOOK)) if (!params.has(k)) params.set(k, v);
initLang(params.get('lang'));
const A = 2; // art pixels per logical unit: 32 px tiles
setArt(A);
setProportions(PROPORTIONS_A);
const T = 16 * A;
const HOUR = Number(params.get('time') ?? 10);

// ------------------------------------------------------------------ the place
// A village round its green (user, 2 Dec 2026: the buildings were slapped side by side with no sense; make a
// pretty village of the ones there are). The camera looks north, so every building shows its front to the
// south and is reached from the south: two rows face what lies before them.
//  - the north row faces the green: the farmhouse, the inn in the middle, the cottage; behind them, across
//    their back yards, the farm's barn, the gate on the lane to the woods and the chapel with its graveyard;
//  - the south row faces the road: the smithy at the west entry where travellers come in, the row of
//    houses, the mill on the brook at the east end by the bridge;
//  - two lanes join the road to the green between the south row's houses; one lane goes on north between
//    the farm and the inn, through the gate to the woodcutters' clearing.
// Between the buildings there is room: lanes, the farmyard, the inn's garden, an orchard, kitchen gardens.
const L = (v: number) => v;
const SIZE = 62, VIEW_H = 50, N = SIZE * SIZE;
const TOWN = true;
const w: World = {
  seed: 32, size: SIZE, biome: new Uint8Array(N).fill(Biome.Grass), deco: new Uint8Array(N), elevation: new Float32Array(N).fill(0.45), level: new Uint8Array(N),
  ramp: new Uint8Array(N), paving: new Uint8Array(N), solid: new Uint8Array(N), region: new Uint8Array(N).fill(255), pois: [], structures: [], roads: [], stakes: [], regions: [], start: { x: 26, y: 31 },
};
const I = (x: number, y: number) => y * SIZE + x;
const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < SIZE && y < VIEW_H;

// ---- the brook down the east side: narrow over the riffle where the bridge is, wide in the pools
const RIVER: [number, number, number][] = [[57, -2, 1.5], [55.6, 6, 1.7], [57.6, 14, 1.5], [58.6, 22, 1.9], [56.8, 30, 1.4], [56.2, 37, 1.2], [56.4, 43, 1.0], [56.8, 48, 1.0], [58.2, 55, 1.6], [57.2, 64, 1.5]];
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

// ---- ways: a line each; tiles under it are marked so nothing grows on it, the bridge over the brook
const ways: Way[] = [];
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
// the road along the south: in from the west past the smithy, out east over the bridge by the mill
way([[-1, 47.4], [8, 47.1], [18, 47.5], [28, 47.2], [38, 47.5], [48, 47.1], [54, 47], [59, 46.8], [63, 46.3]], 2.3, 'road');

// ---- the green: grass in a long oval between the two rows, setts round the well
const WELL: [number, number] = [29.5, 32.4];
for (let y = 0; y < VIEW_H; y++) for (let x = 0; x < SIZE; x++) {
  const e = ((x + 0.5 - WELL[0]) / 3.2) ** 2 + ((y + 0.5 - WELL[1]) / 2.1) ** 2 + Math.sin(x * 1.3 + y * 0.7) * 0.08;
  if (e < 1) w.paving[I(x, y)] = Paving.Plaza;
}
w.solid[I(Math.floor(WELL[0]), Math.floor(WELL[1] - 0.9))] = 1;

let uid = 0;
const add = (s: Structure) => { s.uid = `u${uid++}`; w.structures.push(s); return s; };
/** A fence ring with a gate; `open` sides are left out. Inside becomes `inner` paving. */
function fenced(x0: number, y0: number, x1: number, y1: number, gate: [number, number], inner: Paving | 0, open: ('n' | 's' | 'w' | 'e')[] = []): void {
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
    else if (inner && !w.solid[I(x, y)] && !w.paving[I(x, y)]) w.paving[I(x, y)] = inner;
  }
}
const front = (st: Structure): [number, number] => [st.door!.x + 0.5, st.door!.y + 0.3];

/**
 * The generated buildings (scripts/vzory-budov.ts SCENES, painted by FLUX Klein, public/assets/test/<name>.*):
 * footprint, solid mask and door from the picture's JSON; the front edge on `bottom`, centred on `cx`.
 */
interface GenHouse {
  name: string; dx: number; pix?: Pix; ax: number; ay: number;
  scene?: { earth: Pix; props: { pix: Pix; foot: number; group: string }[] };
  /** tiles of its earth, painted by the terrain */ yard?: number[];
  /** sockets in picture pixels: chimney tops, glowing spots (a hearth); what each group of things is */
  chimneys?: [number, number][]; glows?: [number, number][]; kinds?: Record<string, string>;
  windows?: [number, number, number, number][];
}
const GEN = new Map<Structure, GenHouse>();
interface Meta { tiles: number[]; mask: string[]; door: number[] }
function house(meta: Meta, name: string, cx: number, bottom: number, kind: Structure['kind'] = 'house', solidCols?: (tx: number, tw: number) => boolean): Structure {
  const [tw, th] = meta.tiles;
  const st = add({ kind, x: Math.round(cx - tw / 2), y: bottom - th, w: tw, h: th, variant: 0, theme: 'farm|oakvale' });
  for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) if (meta.mask[ty][tx] === '#' || solidCols?.(tx, tw)) w.solid[I(st.x + tx, st.y + ty)] = 1;
  st.door = { x: st.x + meta.door[0], y: st.y + meta.door[1] };
  w.solid[I(st.door.x, st.door.y)] = 0;
  GEN.set(st, { name, dx: 0, ax: 0, ay: 0 });
  return st;
}
// north row, facing the green
const farm = house(bigFarmMeta, 'dlouhy-dum-velky-k1', 9, 27);
const inn = house(bigInnMeta, 'hostinec-velky-k1', 30, 27, 'inn');
const cottage = house(bigCottageMeta, 'chalupa-velka-k1', 47, 27);
// behind it: the farm's barn across its yard, the gate on the lane north (its passage open), the chapel
// with its graveyard (left columns, walled) and belfry (right) closed, only the chapel door reached
const barn = house(bigBarnMeta, 'stodola-velka-k1', 6, 13, 'barn');
const gate = house(bigGateMeta, 'brana-velka-k1', 19.5, 13);
const chapel = house(bigChapelMeta, 'kaple-velka-k1', 46, 14, 'house', (tx, tw) => tx < 3 || tx >= tw - 2);
// south row, facing the road
const smithy = house(bigSmithyMeta, 'kovarna-velka-k1', 10, 43, 'smithy');
const row = house(bigRowMeta, 'radove-domy-velke-k1', 28, 43);
const mill = house(bigMillMeta, 'mlyn-velky-k1', 47, 43);

// ---- the farmyard between the barn and the farmhouse: earth, fenced on the west, open to the lane
fenced(1, 13, 14, 20, [-9, -9], Paving.Yard, ['n', 'e', 's']);
// ---- the inn's kitchen garden behind it, its gate to the lane; kitchen gardens south of the road
const GARDENS: [number, number, number, number][] = [[25, 14, 35, 19], [3, 49, 13, 53], [21, 49, 33, 53]];
fenced(25, 14, 35, 19, [26, 14], Paving.Garden);
fenced(3, 49, 13, 53, [5, 49], Paving.Garden);
fenced(21, 49, 33, 53, [24, 49], Paving.Garden);
// ---- the woodcutters' clearing at the end of the lane
for (let y = 0; y < VIEW_H; y++) for (let x = 0; x < SIZE; x++) if (!w.paving[I(x, y)] && (x + 0.5 - 19.5) ** 2 / 6 + (y + 0.5 - 4.6) ** 2 / 2.4 < 1) w.paving[I(x, y)] = Paving.Yard;

// ---- the ways between them, each with somewhere to go
const LANE = gate.x + 6; // through the gate's passage (its open columns)
way([[18, 47], [18.2, 41], [18.0, 36.5], [LANE - 0.2, 30], [LANE, 24], [LANE, 14], [LANE, 9], [LANE + 0.6, 5.5]], 1.1, 'path'); // road → green → gate → clearing
way([[38.4, 47], [38.6, 41], [38.2, 36]], 1.0, 'path'); // road → green, east of the row houses
way([[38.2, 36], [33, 33.4], [WELL[0] + 1.2, WELL[1] + 0.6]], 0.8, 'path');
way([[18.4, 35.5], [24, 33.2], [WELL[0] - 1.6, WELL[1] + 0.3]], 0.8, 'path');
way([front(farm), [front(farm)[0] + 1.2, 28.6], [LANE - 0.4, 29.6]], 0.8, 'path'); // farmhouse door to the lane
way([front(inn), [front(inn)[0] + 0.4, 29.4], [WELL[0] - 1.2, WELL[1] - 1.4]], 0.9, 'path'); // inn door to the well
way([front(cottage), [front(cottage)[0] - 0.6, 29.6], [40.2, 31.4], [38.4, 35.6]], 0.8, 'path'); // cottage door to the east lane
way([[40.2, 31.4], [40.2, 24], [40.6, 18.5], [43.2, 16.2], front(chapel)], 0.8, 'path'); // up between the inn and the cottage to the chapel
way([front(barn), [barn.door!.x + 1.5, 15.2], [LANE - 0.4, 16.2]], 0.9, 'path'); // barn doors across the yard to the lane
way([[LANE + 0.3, 13.6], [26.5, 13.5]], 0.7, 'path'); // the lane to the inn's garden gate
way([front(smithy), [front(smithy)[0] + 0.2, 46.2]], 1.0, 'path'); // the south row's doors to the road
way([front(row), [front(row)[0] + 0.1, 46.2]], 0.9, 'path');
way([front(mill), [front(mill)[0], 46.2]], 0.9, 'path');
way([[5.5, 49], [5.6, 48.3]], 0.7, 'path'); way([[24.5, 49], [24.4, 48.3]], 0.7, 'path'); // garden gates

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
/**
 * Imported pictures instead of the drawn plants, swapped in place so every planted one follows:
 * ?duby=1,2 (public/assets/test/strom-gN.png), ?ker=, ?kapradi=, ?rakos=, ?kamen=, ?parez= (<name>-gN.png).
 */
const IMAGE_PLANTS: Record<string, [pool: string, prefix: string]> = {
  duby: ['oak', 'strom'], dub: ['oak', 'dub'], briza: ['birch', 'briza'], smrk: ['spruce', 'smrk'], ker: ['bush', 'ker'], kapradi: ['fern', 'kapradi'], rakos: ['reeds', 'rakos'], kamen: ['boulder', 'kamen'],
  parez: ['stump', 'parez'], kmen: ['log', 'kmen'], suchy: ['dead', 'suchy'],
};
/** Imported pictures (public/assets/test/<prefix>-gN.png + .json with the anchor) as sprites. */
async function imageSprites(prefix: string, ids: string[], flat = false): Promise<Sprite[]> {
  return Promise.all(ids.map(async (id) => {
    const base = new URL(`../assets/test/${prefix}-g${id}`, location.href).href;
    const [meta, p] = await Promise.all([fetch(`${base}.json`).then((r) => r.json()), loadPix(`${base}.png`)]);
    const sp = treeFromImage(p, meta.anchor[0], meta.anchor[1], 0);
    return flat ? { ...sp, shadow: undefined } : sp; // things lying on the ground cast no shadow of their own
  }));
}
async function useImageOaks(): Promise<void> {
  for (const [param, [kind, prefix]] of Object.entries(IMAGE_PLANTS)) {
    const ids = params.get(param)?.split(',').filter(Boolean);
    const pool = pools.get(kind);
    if (!ids?.length || !pool) continue;
    const images = await imageSprites(prefix, ids);
    pool.forEach((sp, k) => Object.assign(sp, images[k % images.length], { r: sp.r }));
  }
  await scatterLitter();
}

/**
 * Things that only exist as imported pictures, each where it has a reason to be (docs/styl-32.md §9):
 * ?vetve=1,2: fallen branches under the crowns (about every other tree, one or two, within the crown);
 * ?zlomeny=1,2: now and then a tree snapped off, among the trees of the forest edge (blocks the way);
 * ?houby=1,2: mushrooms at the feet of stumps, fallen logs and broken trees.
 */
async function scatterLitter(): Promise<void> {
  const ids = (name: string) => params.get(name)?.split(',').filter(Boolean) ?? [];
  const [branches, broken, mushrooms] = await Promise.all([imageSprites('vetve', ids('vetve'), true), imageSprites('zlomeny', ids('zlomeny')), imageSprites('houby', ids('houby'), true)]);
  if (!branches.length && !broken.length && !mushrooms.length) return;
  const r = mulberry32(7070);
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const treeKinds = ['oak', 'autumn', 'birch', 'spruce', 'dead'].flatMap((k) => pools.get(k) ?? []);
  const isTree = (sp: Sprite) => treeKinds.includes(sp);
  const feet = ['stump', 'log'].flatMap((k) => pools.get(k) ?? []);
  const taken = (x: number, y: number) => plants.some((p) => Math.abs(p.x - x) < 0.45 && Math.abs(p.y - y) < 0.3);
  // a point around a plant: d tiles away, the ground foreshortened (FORE 0.64)
  const around = (p: Plant, d0: number, d1: number): [number, number] => { const a = r() * Math.PI * 2, d = d0 + r() * (d1 - d0); return [p.x + Math.cos(a) * d, p.y + Math.sin(a) * d * 0.64]; };
  const put = (sp: Sprite, x: number, y: number, solid = false) => {
    const tx = Math.floor(x), ty = Math.floor(y - 0.2);
    if (!free(tx, ty) || taken(x, y)) return false;
    plants.push({ sp, x, y });
    if (solid) w.solid[I(tx, ty)] = 1;
    return true;
  };
  for (const p of [...plants]) {
    if (!isTree(p.sp)) continue;
    if (branches.length && r() < 0.55) for (let k = 0, n = r() < 0.35 ? 2 : 1; k < n; k++) put(pick(branches), ...around(p, 0.5, 1.4));
    if (broken.length && r() < 0.08) { const [x, y] = around(p, 1.4, 2.4); if (put(pick(broken), x, y, true)) feet.push(plants[plants.length - 1].sp); }
  }
  if (mushrooms.length) for (const p of [...plants]) if (feet.includes(p.sp) && r() < 0.6) put(pick(mushrooms), ...around(p, 0.35, 0.8));
}
/** A PNG as pixels. */
async function loadPix(url: string): Promise<Pix> {
  const bmp = await fetch(url).then((r) => r.blob()).then(createImageBitmap);
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d')!; g.drawImage(bmp, 0, 0);
  const p = new Pix(bmp.width, bmp.height); p.data.set(g.getImageData(0, 0, bmp.width, bmp.height).data);
  return p;
}
/** ?trava=N, ?hlina=N, ?cesta=N: the ground uses the imported texture public/assets/teren/<material>-N.png. */
/**
 * ?budovy: buildings, fences and small structures repainted by the generator (scripts/comfy_variants.py --kind
 * budova) from their own renders: public/assets/test/budovy/budova-<index>-<kind>.png, index = the structure's
 * place in w.structures (mapa/zdroje/vzory/budovy/seznam.json). Same size as the render, so it simply takes its place.
 */
const repainted = new Map<number, Pix>();
async function loadRepainted(): Promise<void> {
  if (!params.has('budovy')) return;
  await Promise.all(w.structures.map(async (st, idx) => {
    const name = `budova-${String(idx).padStart(2, '0')}-${st.kind}`;
    const res = await fetch(new URL(`../assets/test/budovy/${name}.png`, location.href).href, { cache: 'no-cache' });
    if (!res.ok || !res.headers.get('content-type')?.includes('image')) return;
    repainted.set(idx, await loadPix(URL.createObjectURL(await res.blob())));
  }));
}
async function loadGenHouses(): Promise<void> {
  await Promise.all([...GEN.values()].map(async (g) => {
    const base = new URL(`../assets/test/${g.name}`, location.href).href;
    const [meta, p] = await Promise.all([fetch(`${base}.json`).then((r) => r.json()), loadPix(`${base}.png`)]);
    Object.assign(g, { pix: p, ax: meta.anchor[0], ay: meta.anchor[1], chimneys: meta.chimneys ?? [], glows: meta.glows ?? [], kinds: meta.objects ?? {}, windows: meta.windows ?? [] });
    const asset = (f: string) => loadPix(new URL(`../assets/test/${f}`, location.href).href);
    if (meta.split) {
      // the split scene: the building and the things generated apart, the earth only from the template
      const [lab, things, tpl] = await Promise.all([asset(meta.labels), asset(meta.split.veci), asset(meta.split.vzor)]);
      cutSplit(g, p, things, tpl, lab, meta.groups, meta.hide ?? []);
    } else if (meta.labels) cutScene(g, p, await asset(meta.labels), meta.groups, meta.hide ?? []);
  }));
}
/**
 * The earth round a scene is the game's own: the picture's earth only says where it lies. Every tile it
 * mostly covers becomes yard paving, so the terrain painter draws it with the same dirt as the paths and
 * yards and blends it into them (and whatever improves the paths improves it too). ?zemsceny draws the
 * generated earth instead, for comparison.
 */
function earthToYard(): void {
  if (params.has('zemsceny')) return;
  for (const [st, g] of GEN) {
    if (!g.scene) continue;
    const [gx, gy] = genFoot(st), left = gx - g.ax, top = gy - g.ay, e = g.scene.earth;
    const count = new Map<number, number>();
    for (let y = 0; y < e.h; y++) for (let x = 0; x < e.w; x++) {
      if (!e.data[(y * e.w + x) * 4 + 3]) continue;
      const tx = Math.floor(fromPx(left + x)), ty = Math.floor(fromPx(top + y));
      if (inside(tx, ty)) count.set(I(tx, ty), (count.get(I(tx, ty)) ?? 0) + 1);
    }
    // only where feet and work wear it bare (user, 2 Dec 2026: earth mainly at the doors and where work is
    // done): under the building's own roofs, round its doors, round its things; the rest stays grass (the
    // terrain wears it down to trodden, muddy grass towards the earth)
    const spots: [number, number, number][] = [];
    if (st.door) spots.push([st.door.x + 0.5, st.door.y + 0.4, 1.9]);
    for (const t of g.scene.props) {
      let sx = 0, n = 0;
      for (let k = 0; k < t.pix.w * t.pix.h; k++) if (t.pix.data[k * 4 + 3] && Math.floor(k / t.pix.w) >= t.foot - 3) { sx += k % t.pix.w; n++; }
      if (n) spots.push([fromPx(left + sx / n), fromPx(top + t.foot) - 0.3, 1.5]);
    }
    const worn = (i: number) => {
      const tx = i % SIZE, ty = Math.floor(i / SIZE);
      if (tx >= st.x && tx < st.x + st.w && ty >= st.y && ty < st.y + st.h) return true;
      return spots.some(([x, y, r]) => ((tx + 0.5 - x) / 1.25) ** 2 + (ty + 0.5 - y) ** 2 < r * r);
    };
    g.yard = [];
    for (const [i, n] of count) if (n > T * T * 0.25 && w.biome[i] === Biome.Grass && (params.has('velkedvory') || worn(i))) {
      if (!w.paving[i]) w.paving[i] = Paving.Yard;
      if (w.paving[i] === Paving.Yard) g.yard.push(i);
    }
  }
}
/**
 * A scene (scripts/vzory-budov.ts SCENES): one picture of a house, its earth and its things, cut apart along
 * the label picture of its render. The house stays the building (anchored by its own front edge), the earth
 * goes under everything with a ragged edge into the grass, every thing is sorted by its own foot.
 */
function cutScene(g: GenHouse, p: Pix, lab: Pix, groups: string[], hide: string[] = []): void {
  const layer = () => new Pix(p.w, p.h);
  const house = layer(), earth = layer(), things = new Map<number, Pix>();
  for (let k = 0; k < p.w * p.h; k++) {
    if (!p.data[k * 4 + 3] || !lab.data[k * 4 + 3]) continue;
    const gi = Math.round(lab.data[k * 4] / 16), name = groups[gi];
    if (hide.includes(name)) continue; // a thing the generator spoilt (meta.hide): the terrain shows instead
    const to = name === 'dum' ? house : name === 'zem' ? earth : things.get(gi) ?? things.set(gi, layer()).get(gi)!;
    to.data.set(p.data.subarray(k * 4, k * 4 + 4), k * 4);
  }
  // a pale flat slab the generator paints at the foot of a wall (a doorstep of the wrong colour) is ground:
  // pale grey pixels in the lowest rows of the building, in runs at least 8 wide, leave it for the terrain
  {
    const bottom = new Int32Array(p.w).fill(-1);
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (house.data[(y * p.w + x) * 4 + 3]) bottom[x] = y;
    const pale = (k: number) => {
      const r = house.data[k * 4], gg = house.data[k * 4 + 1], b = house.data[k * 4 + 2];
      return house.data[k * 4 + 3] > 0 && 0.3 * r + 0.59 * gg + 0.11 * b >= 118 && Math.max(r, gg, b) - Math.min(r, gg, b) < 34;
    };
    for (let y = 0; y < p.h; y++) {
      let run = 0;
      for (let x = 0; x <= p.w; x++) {
        const ok = x < p.w && bottom[x] >= 0 && y > bottom[x] - 12 && pale(y * p.w + x);
        if (ok) { run++; continue; }
        if (run >= 8) for (let k = x - run; k < x; k++) house.data[(y * p.w + k) * 4 + 3] = 0;
        run = 0;
      }
    }
  }
  // the earth's edge frays into the grass: edge pixels drop out here and there
  const src = earth.data.slice(), opaque = (x: number, y: number) => x >= 0 && y >= 0 && x < p.w && y < p.h && src[(y * p.w + x) * 4 + 3] > 0;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    if (!opaque(x, y) || house.data[(y * p.w + x) * 4 + 3]) continue;
    let d = 9;
    for (let r = 1; r <= 3 && d === 9; r++) if (!opaque(x - r, y) || !opaque(x + r, y) || !opaque(x, y - r) || !opaque(x, y + r)) d = r;
    const h = ((x * 73856093) ^ (y * 19349663)) >>> 0;
    if (d <= 3 && h % 6 < 4 - d) earth.data[(y * p.w + x) * 4 + 3] = 0;
  }
  let x0 = p.w, x1 = 0, y1 = 0;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (house.data[(y * p.w + x) * 4 + 3]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const props = [...things].map(([gi, t]) => { let f = 0; for (let k = 0; k < p.w * p.h; k++) if (t.data[k * 4 + 3]) f = Math.max(f, Math.floor(k / p.w)); return { pix: t, foot: f + 1, group: groups[gi] }; });
  Object.assign(g, { pix: house, ax: Math.round((x0 + x1) / 2), ay: y1 + 1, scene: { earth, props } });
}
/**
 * A split scene (decision of 2 Dec 2026): the generator paints the building alone and the things alone, never
 * the earth. The building is the whole first picture; each thing is cut from the second along the template's
 * labels; the earth is the template's own 'zem' (where it lies and its light and shade under roofs), and the
 * terrain paints it with the game's dirt. The building and the things share the template's canvas, so they
 * stand where the template put them.
 */
function cutSplit(g: GenHouse, house: Pix, thingsPic: Pix, tpl: Pix, lab: Pix, groups: string[], hide: string[] = []): void {
  const layer = () => new Pix(house.w, house.h);
  const earth = layer(), things = new Map<number, Pix>();
  for (let k = 0; k < house.w * house.h; k++) {
    if (!lab.data[k * 4 + 3]) continue;
    const gi = Math.round(lab.data[k * 4] / 16), name = groups[gi];
    if (name === 'zem') { if (tpl.data[k * 4 + 3]) earth.data.set(tpl.data.subarray(k * 4, k * 4 + 4), k * 4); continue; }
    if (name === 'dum' || hide.includes(name) || !thingsPic.data[k * 4 + 3]) continue;
    const t = things.get(gi) ?? things.set(gi, layer()).get(gi)!;
    t.data.set(thingsPic.data.subarray(k * 4, k * 4 + 4), k * 4);
  }
  let x0 = house.w, x1 = 0, y1 = 0;
  for (let y = 0; y < house.h; y++) for (let x = 0; x < house.w; x++) if (house.data[(y * house.w + x) * 4 + 3]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const props = [...things].map(([gi, t]) => { let f = 0; for (let k = 0; k < t.w * t.h; k++) if (t.data[k * 4 + 3]) f = Math.max(f, Math.floor(k / t.w)); return { pix: t, foot: f + 1, group: groups[gi] }; });
  Object.assign(g, { pix: house, ax: Math.round((x0 + x1) / 2), ay: y1 + 1, scene: { earth, props } });
}
/** Where a generated building's anchor stands: the middle of its footprint's front edge, its plinth a little in front. */
const genFoot = (st: Structure): [number, number] => [Math.round(toPx(st.x + st.w / 2 + (GEN.get(st)?.dx ?? 0))), toPx(st.y + st.h) + 2 * A];
async function terrainTexture(material: string, ramps: ('grass' | 'dirt' | 'stone')[]): Promise<RampTexture | undefined> {
  const id = params.get(material);
  return id ? groundTexture(await loadPix(new URL(`../assets/teren/${material}-${id}.png`, location.href).href), ramps) : undefined;
}
{ const wl = wellArt(A); plants.push({ sp: { ...wl, r: 0.45, shadow: ovalShadow(24 * A / 2, 9 * A / 2, 16 * A / 2, 2 * A) }, x: WELL[0], y: WELL[1] }); }

// ------------------------------------------------------------------ village life, each thing where its work is done
const things = new Map<string, Sprite>();
function thing(kind: string, x0: number, y0: number, solid = true): void {
  const x = L(x0), y = L(y0);
  let sp = things.get(kind);
  if (!sp) { sp = VILLAGE[kind](A); things.set(kind, sp); }
  plants.push({ sp, x, y });
  if (solid) w.solid[I(Math.floor(x), Math.floor(y - 0.2))] = 1;
}
const pile = (kind: string, x: number, y: number) => { plants.push({ sp: sprite(kind), x, y }); w.solid[I(Math.floor(x), Math.floor(y - 0.4))] = 1; };
// the farmyard: hay by the barn, water, firewood sawn and stacked against the farmhouse's end, washing on a line
pile('hay', 3.4, 16.2); thing('trough', 6.4, 17.6); thing('tools', 12.6, 15.6);
thing('chopping', 15.6, 19.0); thing('sawhorse', 14.4, 18.2); pile('wood', 14.6, 26.6); thing('logpile', 15.8, 21.4);
thing('washing', 9.6, 21.2, false); w.solid[I(8, 21)] = 1; w.solid[I(10, 21)] = 1;
// the inn: a cart of barrels by its east end, a hitching rail and a trough on the green before it
thing('cart', 39.4, 27.6); thing('hitch', 34.6, 29.2); thing('trough', 36.4, 29.4);
// the green: buckets at the well, a stall of apples and sacks on market day
thing('bucket', 28.2, 33.6, false); thing('bucket', 31.0, 33.4, false); thing('apples', 24.8, 31.2, false); thing('sacks', 25.8, 31.0);
// the inn's garden: hives along its back fence, a barrow at its gate
thing('hives', 33.6, 15.6); thing('hives', 31.8, 15.6); thing('barrow', 27.6, 13.4);
// the smithy: the grindstone by the road for passers-by's blades
thing('grindstone', 16.4, 45.4);
// the usable things of the village (src/world/objects.ts); the scenes add theirs when they are cut
const OBJS: WorldObject[] = [{ uid: 'grindstone', kind: 'grindstone', x: 16.4, y: 45.4 }, { uid: 'well', kind: 'well', x: WELL[0], y: WELL[1] + 0.3 }];
// kitchen gardens south of the road: tools at their gates
thing('tools', 7.4, 48.6); thing('bucket', 26.4, 48.7, false);
// the woodcutters' clearing at the end of the lane
thing('logpile', 17.2, 4.4); thing('chopping', 21.6, 5.2); plant('stump', 16.2, 6.2); plant('stump', 22.8, 3.6);
// the place on the bank by the bridge where water is drawn
thing('bucket', 54.4, 45.0, false);
fenceModels(w);
for (const st of w.structures) for (const v of st.model?.vols ?? []) if (st.kind === 'fence' || st.kind === 'fencev' || st.kind === 'gate') v.tint = [...(v.open && v.h <= 1 ? R.wood[4] : R.wood[3])] as typeof v.tint;

// ------------------------------------------------------------------ trees and growth
// a lime on the green, an orchard between the farm and the smithy, a birch by the chapel, oaks on the meadow
plant('oak', 14.2, 33.6, true); plant('oak', 44.6, 33.2, true);
for (const [x, y] of [[2.6, 31.4], [6.4, 31.0], [10.4, 31.6], [3.4, 35.6], [7.6, 35.4], [11.6, 36.0]] as [number, number][]) plant('autumn', x, y, true);
plant('birch', 51.6, 12.6, true); plant('birch', 38.6, 12.0, true); plant('oak', 53.4, 30.4, true);
const forestFloor: { x: number; y: number }[] = [];
/** How deep in the forest a point of the map is (> 0 inside): north of the village, a strip west, beyond the brook. */
const forest = (x: number, y: number) => {
  const north = 6.2 + Math.sin(x * 0.27) * 1.3 + Math.sin(x * 0.09) * 1.1 - y - ((x - 19.5) ** 2 < 16 && y > 2 ? 3 : 0);
  const west = 0.9 + Math.sin(y * 0.35) * 0.8 - x;
  return Math.max(north, west, x - (waterField(x, y) > 0 ? 99 : 59.8));
};
for (let gy = 0; gy < VIEW_H + 1; gy += 1.9)
  for (let gx = 0; gx < SIZE; gx += 2.1) {
    const x = gx + rnd() * 1.6, y = gy + rnd() * 1.4 + 0.8, f = forest(x, y);
    const east = x > 59.8;
    if (f > 0.3 || (f > -1.2 && rnd() < 0.3) || (east && rnd() < 0.75)) {
      const r = rnd();
      const kind = east ? (r < 0.7 ? 'spruce' : 'birch') : r < 0.4 ? 'oak' : r < 0.68 ? 'spruce' : r < 0.9 ? 'birch' : 'autumn';
      if (plant(rnd() < 0.03 ? 'dead' : kind, x, y, true) && (f > -0.2 || east)) forestFloor.push({ x, y });
    }
    if ((f > -2 && f < 0.4) || (east && rnd() < 0.3)) {
      if (rnd() < 0.3) plant(rnd() < 0.5 ? 'sapling' : rnd() < 0.6 ? 'saplingB' : 'saplingS', gx + rnd() * 2, gy + rnd() * 1.8 + 0.6);
      if (rnd() < 0.08) plant('log', gx + rnd() * 2, gy + rnd() * 1.8 + 0.6);
    }
    const ux = gx + rnd() * 2, uy = gy + rnd() * 1.8 + 0.5, uf = forest(ux, uy);
    if (((uf > -2.2 && uf < 1.5) || ux > 59.8) && rnd() < 0.6) plant(rnd() < 0.5 ? 'bush' : rnd() < 0.85 ? 'fern' : 'boulder', ux, uy);
  }
// a few bushes along the backs of the yards and the fences
for (const [x, y] of [[0.8, 22.4], [16.4, 10.4], [24.6, 21.6], [36.6, 21.4], [52.8, 22.8], [53.6, 38.4], [0.8, 40.6], [36.4, 44.4]] as [number, number][]) plant('bush', x, y);
// reeds and ferns along the brook, boulders where the current has left them
for (let k = 0; k + 1 < river.length; k += 2) {
  const [x, y, hw] = river[k];
  if (y < 0 || y > VIEW_H) continue;
  if (rnd() < 0.5) plant('reeds', x - hw - 0.3 - rnd() * 0.3, y + 0.5);
  if (rnd() < 0.4) plant('reeds', x + hw + 0.3 + rnd() * 0.3, y + 0.5);
  if (rnd() < 0.07) plant('boulder', x - hw - 0.8, y + 0.9);
  if (rnd() < 0.1) plant('fern', x + hw + 1, y + 0.8);
}
// cabbages on the garden ridges
for (const [x0, y0, x1, y1] of GARDENS) for (let y = y0 + 1; y < y1; y++) for (let x = x0 + 1; x < x1; x++) for (const dx of [0.3, 0.8]) if (rnd() < 0.8) plants.push({ sp: sprite('cabbage'), x: x + dx, y: y + 0.45 });

// the ground knows what stands on it: weeds at walls and fences, leaves under trees, mud and straw where work is done
const hints: GroundHint[] = [];
for (const st of w.structures) {
  if (st.kind === 'fence' || st.kind === 'fencev') for (let k = 0; k < Math.max(st.w, st.h); k++) hints.push({ x: st.x + (st.kind === 'fence' ? k + 0.5 : 0.5), y: st.y + (st.kind === 'fence' ? 1 : k + 0.5), r: 0.7, kind: 'weeds' });
  else if (GEN.has(st)) { hints.push({ x: st.x - 0.2, y: st.y + st.h - 0.2, r: 1, kind: 'weeds' }); hints.push({ x: st.x + st.w + 0.2, y: st.y + st.h - 0.5, r: 1, kind: 'weeds' }); }
}
for (const p of plants) if (p.sp.r >= 0.3 && p.sp.pix.w > 100) hints.push({ x: p.x, y: p.y, r: 1.6, kind: 'leaves' });
for (const f of forestFloor) hints.push({ x: f.x, y: f.y - 0.3, r: 1.9, kind: 'forest' });
hints.push({ x: WELL[0], y: WELL[1] + 0.3, r: 1, kind: 'mud' });
hints.push(...([{ x: 4, y: 16.4, r: 1.6, kind: 'straw' }, { x: 6.4, y: 17.8, r: 0.9, kind: 'mud' }, { x: 15.2, y: 18.8, r: 1, kind: 'straw' }, { x: 19.5, y: 5, r: 1.2, kind: 'straw' },
  { x: 35.4, y: 29.6, r: 1.2, kind: 'mud' }, { x: 39.4, y: 27.8, r: 1, kind: 'straw' }, { x: 16.4, y: 45.6, r: 0.9, kind: 'mud' }] as GroundHint[]));

// ------------------------------------------------------------------ drawing
class Sample extends Phaser.Scene {
  private actor!: LayeredActor;
  private shadow!: Phaser.GameObjects.Ellipse;
  private pos: WPos = { x: 26, y: 31.2 };
  private target: WPos | null = null;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private grade: GradeFX | null = null;
  private stuck = 0;
  private hood = true;
  /** usable things: their pictures (for the highlight), the one in reach, the one being walked to */
  private objImg = new Map<string, Phaser.GameObjects.Image>();
  private near: Usable | null = null;
  private going: Usable | null = null;
  private prompt?: Phaser.GameObjects.Text;
  private sparks: { r: Phaser.GameObjects.Rectangle; vx: number; vy: number; life: number }[] = [];
  private amb!: Ambience;
  /** roofs one can walk under (an open shed): the footprint in tiles and the over-layer cut in cells */
  private roofs: { x0: number; y0: number; x1: number; y1: number; cells: { img: Phaser.GameObjects.Image; cx: number; cy: number }[] }[] = [];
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
    await useImageOaks();
    await loadRepainted();
    await loadGenHouses();
    earthToYard();
    const cam = this.cameras.main;
    const layers = paintGround(w, 0, 0, SIZE - 1, VIEW_H - 1, A, hints, {
      ways, water: waterField, grassTexture: await terrainTexture('trava', ['grass']),
      dirtTexture: await terrainTexture('hlina', ['dirt', 'stone']), roadTexture: await terrainTexture('cesta', ['dirt', 'stone']),
      // trampled muddy grass round the yards (?bahno=N tiles wide, 0 = off)
      mudRim: Number(params.get('bahno') ?? (TOWN ? 1.8 : 0)),
    });
    const shade = new Uint8Array(layers.W * layers.H);
    const mark = (x: number, y: number, v: number) => { if (x >= 0 && y >= 0 && x < layers.W && y < layers.H && shade[y * layers.W + x] < v) shade[y * layers.W + x] = v; };
    // shadows of buildings and props from their 3D shape, all from the same sun
    const LEVEL = [0, 1, 2, 2, 3];
    for (const st of w.structures) {
      const g = GEN.get(st);
      if (g?.pix) {
        // a generated picture has no 3D shape: each column of the building's own outline casts its height along
        // the sun, so the shadow follows the silhouette (a gable, a low shed, a gap), not a box round the picture.
        // Its edge is soft and ragged: a band of half shade, never a ruled line across the earth.
        const p = g.pix, [gx, gy] = genFoot(st), left = gx - g.ax, top = gy - g.ay;
        const cast = new Uint8Array(layers.W * layers.H);
        // the picture shows depth and height together: about half of a column is height; smoothed over a few
        // columns, so a ragged roof edge does not cast a comb
        const colH = new Float32Array(p.w), colB = new Int32Array(p.w).fill(-1);
        for (let x = 0; x < p.w; x++) {
          let t = -1, b = -1;
          for (let y = 0; y < p.h; y++) if (p.data[(y * p.w + x) * 4 + 3]) { if (t < 0) t = y; b = y; }
          if (t >= 0) { colB[x] = Math.min(b, g.ay); colH[x] = (colB[x] - t) * 0.5; }
        }
        for (let x = 0; x < p.w; x++) {
          if (colB[x] < 0) continue;
          let sum = 0, n = 0;
          for (let k = -4; k <= 4; k++) if (colB[x + k] >= 0) { sum += colH[x + k]; n++; }
          const H = sum / n, base = top + colB[x], sx = left + x;
          for (let h = 0; h <= H; h += 1) {
            const cx = Math.round(sx + SUN.kx * h), cy = Math.round(base + SUN.ky * h);
            // a little wider than a column, so slanted neighbours close up (no hatching along the rim)
            for (let y = cy - Math.max(3 * A, Math.round(H * 0.5)); y <= cy; y++) for (let xx = cx; xx <= cx + 2; xx++) if (xx >= 0 && y >= 0 && xx < layers.W && y < layers.H) cast[y * layers.W + xx] = 1;
          }
        }
        // full shade inside, half shade on a ragged rim two to four pixels wide
        for (let y = 1; y < layers.H - 1; y++) for (let x = 1; x < layers.W - 1; x++) {
          const i = y * layers.W + x;
          if (!cast[i]) continue;
          const rag = ((x * 73856093) ^ (y * 19349663)) >>> 0, r = A + (rag % 3);
          let rim = false;
          for (let k = 1; k <= r && !rim; k++) rim = !cast[i + k] || !cast[i - k] || !cast[i + k * layers.W] || !cast[i - k * layers.W];
          mark(x, y, rim ? 1 : 2);
        }
        continue;
      }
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
    // the new look: contact shade round every foot (as in nastroje/priroda.ts), so things stand in the grass
    if (params.has('trava')) for (const p of plants) {
      const fx = Math.round(toPx(p.x)), fy = Math.round(toPx(p.y));
      const rx = Math.max(5, Math.min(18, p.sp.pix.w * 0.42)), ry = Math.max(2.5, rx * 0.34);
      for (let y = Math.floor(-ry * 1.3); y <= Math.ceil(ry * 1.3); y++)
        for (let x = Math.floor(-rx * 1.3); x <= Math.ceil(rx * 1.3); x++) {
          const d = (x / rx) ** 2 + (y / ry) ** 2, rag = (((fx + x) * 73856093) ^ ((fy + y) * 19349663)) >>> 0;
          if (d <= 1 + (rag % 7) / 14) mark(fx + x, fy + y, d < 0.35 ? 2 : 1);
        }
    }
    // contact shade along the foot of every generated building (darkest right under the wall)
    for (const st of w.structures) {
      const g = GEN.get(st);
      if (!g?.pix) continue;
      const [gx, gy] = genFoot(st);
      for (let x = 0; x < g.pix.w; x++) {
        let b = -1;
        for (let y = g.pix.h - 1; y >= 0 && b < 0; y--) if (g.pix.data[(y * g.pix.w + x) * 4 + 3]) b = y;
        const sx = gx - g.ax + x;
        if (g.scene) {
          // a scene's walls stand where they stand, not on its anchor line: the shade goes under each column's
          // own foot, and only a little (the yard round it is lit ground, not a dark band)
          if (b < 0) continue;
          const fy = gy - g.ay + b;
          for (let d = 1; d < 3; d++) mark(sx, fy + d, d < 2 ? 2 : 1);
          continue;
        }
        if (b < g.ay - 8) continue;
        for (let d = 0; d < 5; d++) mark(sx, gy + d, d < 2 ? 3 : 2);
      }
    }
    const ground = groundPix(layers, shade);
    this.addPix(ground, 0, 0, 0);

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

    // the air: clouds' shadows, smoke, fire, the hour's light (sources are added with the buildings)
    this.amb = new Ambience(this, { worldW: SIZE * T, worldH: VIEW_H * T, hour: HOUR, art: A, seed: w.seed, wind: 1 });
    // buildings split along the back of their footprint: behind it under the figures, the rest over them
    for (const st of w.structures) {
      const g = GEN.get(st);
      if (g?.pix) { this.genHouse(st, g, ground); continue; }
      if (!st.model) continue;
      const r = renderModel(st.model, A);
      // ?budovy: the repainted picture of this structure (same size and place as its render), if there is one
      const img = repainted.get(w.structures.indexOf(st)) ?? snap(r.pix.outlined());
      const left = Math.round(toPx(st.x + st.w / 2) - r.pix.w / 2) - 1, top = toPx(st.y + st.h) - r.pix.h - 1;
      if (['house', 'smithy', 'inn'].includes(st.kind)) this.split(st.model, img, left, top, toPx(st.x), toPx(st.y));
      else this.addPix(img, left, top, 10 + (toPx(st.y + st.h) - T / 2) / 1e5);
      // drawn buildings breathe too (outlined: one pixel of margin)
      if (['house', 'smithy', 'inn'].includes(st.kind)) {
        for (const [x, y] of r.chimneys) this.amb.addChimney(left + x + 1, top + y + 1 - 2 * A);
        this.litWindows(img, r.windows.map(([x, y, ww, hh]) => [x + 1, y + 1, ww, hh]), left, top);
      }
    }
    // a stone step at every door
    for (const st of w.structures) {
      if (!st.door || !['house', 'inn', 'smithy'].includes(st.kind) || GEN.has(st)) continue;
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
    kb.on('keydown-E', () => this.useNear());
    // the hint over the thing in reach: crisp small text in the world, above everything
    this.prompt = this.add.text(0, 0, '', { fontFamily: 'monospace', fontSize: '7px', color: '#f4ead2', backgroundColor: '#1c1826cc', padding: { x: 2, y: 1 } })
      // sharp text by a higher resolution in WebGL; the canvas renderer would draw it that many times bigger
      .setResolution(this.renderer.type === Phaser.WEBGL ? 6 : 1).setOrigin(0.5, 1).setDepth(60).setVisible(false);
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => { this.target = { x: fromPx(p.worldX), y: fromPx(p.worldY) }; this.stuck = 0; });
    if (params.has('grade')) this.addGrade();
    cam.setBounds(0, 0, SIZE * T, VIEW_H * T);
    this.fit();
    this.scale.on('resize', () => this.fit());
    (window as unknown as { __world: unknown }).__world = w;
    (window as unknown as { __sample: unknown }).__sample = { scene: this, actor: this.actor, world: w, pos: () => this.pos, walkTo: (x: number, y: number) => { this.target = { x, y }; } };
  }

  /**
   * A generated building, set into the ground and split in two layers like split(): the wall foot sinks a few
   * pixels under a ragged edge of the ground itself, the lowest courses darkened by splashed dirt; everything
   * below the back edge of the footprint goes under the figures, the rest (the roof behind) over them.
   */
  private genHouse(st: Structure, g: GenHouse, ground: Pix): void {
    // a scene stands on its own painted earth: nothing to sink into the grass
    const p = g.pix!, SINK = g.scene ? 0 : 3;
    const [gx, gy] = genFoot(st), left = gx - g.ax, top = gy - g.ay + SINK, foot = g.ay - SINK;
    const img = new Pix(p.w, p.h);
    img.data.set(p.data);
    if (g.scene) {
      this.addPix(params.has('zemsceny') ? g.scene.earth : this.innerEarth(g, p, ground, left, top), left, top, 0.6);
      for (const t of g.scene.props) {
        const im = this.addPix(t.pix, left, top, 10 + (top + t.foot) / 1e5);
        // the thing is in the way: the tile under its foot
        let sx = 0, n = 0;
        for (let k = 0; k < t.pix.w * t.pix.h; k++) if (t.pix.data[k * 4 + 3] && Math.floor(k / t.pix.w) >= t.foot - 3) { sx += k % t.pix.w; n++; }
        if (!n) continue;
        const fx = fromPx(left + sx / n), fy = fromPx(top + t.foot);
        // (never on the doorstep: a bench painted before the door must not shut the house)
        const tx = Math.floor(fx), ty = Math.floor(fromPx(top + t.foot - 4));
        if (!(st.door && st.door.x === tx && st.door.y === ty)) w.solid[I(tx, ty)] = 1;
        // and it is a thing of the world, if the scene says what it is
        const kind = g.kinds?.[t.group];
        if (kind) { const uid = `${g.name}:${t.group}`; OBJS.push({ uid, kind, x: fx, y: fy }); this.objImg.set(uid, im); }
      }
      // a glowing spot (the forge hearth): a thing of the world too, and a light
      g.glows?.forEach(([x, y], k) => {
        OBJS.push({ uid: `${g.name}:glow${k}`, kind: 'forge', x: fromPx(left + x), y: fromPx(top + y + 10 * A) });
        this.amb.addFire(left + x, top + y, OBJECTS.forge.light!.radius * T);
      });
    }
    // the air round it: smoke from its chimneys, its windows lit after dark
    for (const [x, y] of g.chimneys ?? []) this.amb.addChimney(left + x, top + y - 2 * A);
    this.litWindows(p, g.windows ?? [], left, top);
    for (let x = 0; x < p.w && !g.scene; x++) {
      let b = -1;
      for (let y = p.h - 1; y >= 0 && b < 0; y--) if (p.data[(y * p.w + x) * 4 + 3]) b = y;
      if (b < foot - 4) continue; // eaves and overhangs: nothing to sink
      const h = ((left + x) * 73856093 ^ gy * 19349663) >>> 0, rag = foot - 1 + (h % 3) - ((h >> 3) % 5 === 0 ? 1 : 0);
      for (let y = Math.max(0, rag - 7); y <= b; y++) {
        const i = (y * p.w + x) * 4;
        if (!img.data[i + 3]) continue;
        const sx = left + x, sy = top + y;
        if (y >= rag && sx >= 0 && sy >= 0 && sx < ground.w && sy < ground.h) {
          img.data.set(ground.data.subarray((sy * ground.w + sx) * 4, (sy * ground.w + sx) * 4 + 4), i);
        } else if (y < rag) {
          const k = 0.72 + 0.04 * (rag - y); // dirt splash fading upwards
          for (let c = 0; c < 3; c++) img.data[i + c] = Math.round(img.data[i + c] * Math.min(1, k));
        }
      }
    }
    if (g.scene && params.get('oplisk') !== '0') this.mudSplash(img, p, left, top, ground);
    // back edge of the footprint, a little into it so a figure walking past the side is not cut
    const ey = toPx(st.y) + 4 * A - top;
    const under = new Pix(p.w, p.h), over = new Pix(p.w, p.h);
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const i = (y * p.w + x) * 4;
      if (!img.data[i + 3]) continue;
      // a scene's water (a millrace) runs into the brook: on the brook itself the brook is drawn
      if (g.scene && y >= ey && w.biome[I(Math.floor(fromPx(left + x)), Math.floor(fromPx(top + y)))] === Biome.River) continue;
      (y >= ey ? under : over).data.set(img.data.subarray(i, i + 4), i);
    }
    this.addPix(under, left, top, 1);
    if (!g.scene) { this.addPix(over, left, top, 30); return; }
    // a scene has places to walk under (the forge shed): the band of the over-layer a figure standing inside
    // the footprint can be hidden by is cut into cells, which fade round the figure; the rest stays whole
    const CW = 16 * A / 2, CH = 16 * A, b0 = Math.max(0, toPx(st.y) - 34 * A - top), b1 = Math.min(p.h, ey);
    const rest = new Pix(p.w, p.h), cells: { img: Phaser.GameObjects.Image; cx: number; cy: number }[] = [];
    for (let y = 0; y < p.h; y++) if (y < b0 || y >= b1) rest.data.set(over.data.subarray(y * p.w * 4, (y + 1) * p.w * 4), y * p.w * 4);
    for (let cy = b0; cy < b1; cy += CH) for (let cx = 0; cx < p.w; cx += CW) {
      const cw = Math.min(CW, p.w - cx), ch = Math.min(CH, b1 - cy), c = new Pix(cw, ch);
      let any = false;
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
        const i = ((cy + y) * p.w + cx + x) * 4;
        if (over.data[i + 3]) { c.data.set(over.data.subarray(i, i + 4), (y * cw + x) * 4); any = true; }
      }
      if (any) cells.push({ img: this.addPix(c, left + cx, top + cy, 30), cx: left + cx + cw / 2, cy: top + cy + ch / 2 });
    }
    this.addPix(rest, left, top, 30);
    this.roofs.push({ x0: st.x, y0: st.y, x1: st.x + st.w, y1: st.y + st.h, cells });
  }

  /**
   * A village house stands in mud: the foot of its walls is splashed with it. Per column of the picture, up from
   * the wall's foot: thick wet mud at the bottom, then clots thinning out upwards, a few flung specks above.
   * Over earth the splash is high, over grass it is low and faint. (`?oplisk=0` turns it off.)
   */
  private mudSplash(img: Pix, p: Pix, left: number, top: number, ground: Pix): void {
    const hs = (x: number, y: number, k: number) => ((((x * 73856093) ^ (y * 19349663) ^ (k * 83492791)) >>> 0) % 1000) / 1000;
    // wet mud dark at the foot, dried clay lighter and greyer higher up, where it splashed and dried
    const WET: [number, number, number][] = [[44, 32, 24], [56, 41, 30], [66, 49, 34]], DRY: [number, number, number][] = [[104, 84, 62], [118, 98, 74], [92, 74, 54]];
    for (let x = 0; x < p.w; x++) {
      let b = -1;
      for (let y = p.h - 1; y >= 0 && b < 0; y--) if (p.data[(y * p.w + x) * 4 + 3]) b = y;
      if (b < 0) continue;
      // how muddy the ground at the foot is: brown earth → 1, green grass → ~0.3
      const sx = left + x, sy = Math.min(ground.h - 1, top + b + 3);
      let earth = 0.6;
      if (sx >= 0 && sx < ground.w && sy >= 0) { const j = (sy * ground.w + sx) * 4; earth = ground.data[j] >= ground.data[j + 1] ? 1 : 0.3; }
      // the splash's height wanders along the wall in soft waves and single tongues
      const wave = Math.sin((left + x) * 0.21) * 0.5 + Math.sin((left + x) * 0.073 + 1.3) * 0.5;
      const H = Math.round((12 + 4 * A + wave * 5 + hs(sx, 0, 1) * 4) * earth);
      for (let y = Math.max(0, b - Math.round(H * 1.7)); y <= b; y++) {
        const i = (y * p.w + x) * 4;
        if (!img.data[i + 3]) continue;
        const t = (b - y) / Math.max(1, H); // 0 at the foot, 1 at the splash's top
        const clot = hs(sx >> 1, (top + y) >> 1, 7); // clumps of 2 px
        let a: number;
        if (t <= 0.3) a = 0.92;
        else if (t <= 1) a = clot < (1 - t) * 1.2 ? 0.85 - t * 0.25 : clot < (1 - t) * 1.8 ? 0.45 : 0;
        else a = hs(sx, top + y, 9) < 0.08 * earth ? 0.75 : 0; // flung specks
        if (!a) continue;
        const pick = Math.floor(hs(sx >> 1, (top + y) >> 1, 11) * 3), m = t < 0.45 + (clot - 0.5) * 0.3 ? WET[pick] : DRY[pick];
        for (let c = 0; c < 3; c++) img.data[i + c] = Math.round(img.data[i + c] * (1 - a) + m[c] * a);
      }
    }
  }

  /**
   * Under a roof the figure is seen through it: the cells of the over-layer round its body fade (softly at the
   * rim), and come back once it steps out from under.
   */
  private seeThrough(dt: number): void {
    const fx = toPx(this.pos.x), fy = toPx(this.pos.y) - 11 * A; // the middle of the body
    const k = Math.min(1, dt / 120);
    for (const r of this.roofs) {
      const inside = this.pos.x >= r.x0 && this.pos.x < r.x1 && this.pos.y >= r.y0 && this.pos.y < r.y1;
      for (const c of r.cells) {
        let to = 1;
        if (inside) {
          const d = Math.hypot((c.cx - fx) / (22 * A), (c.cy - fy) / (24 * A));
          to = d < 1 ? 0.3 : d < 1.6 ? 0.3 + 0.7 * (d - 1) / 0.6 : 1;
        }
        c.img.alpha += (to - c.img.alpha) * k;
      }
    }
  }

  /**
   * The earth a scene keeps: only what lies inside the building (a gate's vaulted passage, the floor under a
   * shed), between its own pixels on the row. It takes the colour of the game's dirt round it and keeps only
   * its light and shade from the picture, so nothing of the generator's own earth colour is left (a pale
   * doorstep, a reddish floor). Gaps under a roof, where the picture shows nothing, become shaded floor too.
   */
  private innerEarth(g: GenHouse, p: Pix, ground: Pix, left: number, top: number): Pix {
    const e = g.scene!.earth, out = new Pix(e.w, e.h);
    const lum = (r: number, gg: number, b: number) => 0.3 * r + 0.59 * gg + 0.11 * b;
    // the game's dirt here: the terrain under this scene's yard tiles
    let dr = 0, dg = 0, db = 0, dn = 0;
    for (const i of g.yard ?? []) for (let yy = 2; yy < T; yy += 4) for (let xx = 2; xx < T; xx += 4) {
      const sx = toPx(i % SIZE) + xx, sy = toPx(Math.floor(i / SIZE)) + yy;
      if (sx >= ground.w || sy >= ground.h) continue;
      const k = (sy * ground.w + sx) * 4;
      dr += ground.data[k]; dg += ground.data[k + 1]; db += ground.data[k + 2]; dn++;
    }
    if (!dn) { dr = 112; dg = 92; db = 70; dn = 1; }
    const dirt = [dr / dn, dg / dn, db / dn];
    // the picture's earth in the open, its light level the reference for "lit dirt"
    let le = 0, ln = 0;
    for (let y = g.ay; y < e.h; y++) for (let x = 0; x < e.w; x++) { const i = (y * e.w + x) * 4; if (e.data[i + 3]) { le += lum(e.data[i], e.data[i + 1], e.data[i + 2]); ln++; } }
    le = ln ? le / ln : 110;
    // the terrain's own dirt at a pixel: where the tile there is yard, the ground itself (its texture, its
    // shadows); elsewhere (a tile under the roof that stayed grass) the same spot of the nearest yard tile
    const yard = g.yard ?? [];
    const dirtAt = (x: number, y: number): number[] => {
      const sx = left + x, sy = top + y, tx = Math.floor(sx / T), ty = Math.floor(sy / T);
      let ti = tx >= 0 && ty >= 0 && tx < SIZE && ty < VIEW_H && w.paving[I(tx, ty)] === Paving.Yard ? I(tx, ty) : -1;
      if (ti < 0) {
        let bd = 1e9;
        for (const j of yard) { const d = (j % SIZE - tx) ** 2 + (Math.floor(j / SIZE) - ty) ** 2; if (d < bd) { bd = d; ti = j; } }
      }
      if (ti < 0) return dirt;
      const px = (ti % SIZE) * T + (((sx % T) + T) % T), py = Math.floor(ti / SIZE) * T + (((sy % T) + T) % T);
      if (px >= ground.w || py >= ground.h) return dirt;
      const k = (py * ground.w + px) * 4;
      return [ground.data[k], ground.data[k + 1], ground.data[k + 2]];
    };
    const put = (i: number, f: number) => {
      const q = i / 4, d = dirtAt(q % e.w, Math.floor(q / e.w));
      for (let c = 0; c < 3; c++) out.data[i + c] = Math.round(d[c] * f);
      out.data[i + 3] = 255;
    };
    const things = g.scene!.props;
    const thingAt = (i: number) => things.some((t) => t.pix.data[i + 3]);
    for (let y = 0; y < Math.min(e.h, g.ay - 3); y++) {
      let x0 = -1, x1 = -1;
      for (let x = 0; x < p.w; x++) if (p.data[(y * p.w + x) * 4 + 3]) { if (x0 < 0) x0 = x; x1 = x; }
      if (x0 < 0) continue;
      for (let x = x0; x <= x1; x++) {
        const i = (y * e.w + x) * 4;
        if (p.data[i + 3] || thingAt(i)) continue;
        // the picture's light and shade, softened: deep under a roof at most, never a dark stain
        if (e.data[i + 3]) { put(i, Math.max(0.62, Math.min(1.0, 0.25 + 0.75 * lum(e.data[i], e.data[i + 1], e.data[i + 2]) / le))); continue; }
        // a hole: under a roof (the building above it in this column) it is floor in deep shade
        let roof = false;
        for (let k = 1; k <= 40 && !roof; k++) roof = y - k >= 0 && p.data[((y - k) * p.w + x) * 4 + 3] > 0;
        if (roof && y > g.ay - 60) put(i, 0.62);
      }
    }
    return snap(out);
  }

  /**
   * After dark the windows are lit: within each window the template knows of, the picture's own dark glass
   * turns warm (the darker the pane, the brighter its light), frames and mullions stay as painted. A painted
   * picture may have moved a window: where the template's place shows no dark glass, nothing is lit.
   */
  private litWindows(pic: Pix, rects: number[][], left: number, top: number): void {
    if (!this.amb.dark || !rects.length) return;
    const lit = new Pix(pic.w, pic.h);
    let any = false;
    for (const [x0, y0, ww, hh] of rects) {
      const px: number[] = [];
      let area = 0;
      for (let y = Math.max(0, y0); y < Math.min(pic.h, y0 + hh); y++) for (let x = Math.max(0, x0); x < Math.min(pic.w, x0 + ww); x++) {
        const i = (y * pic.w + x) * 4;
        if (!pic.data[i + 3]) continue;
        area++;
        const l = 0.3 * pic.data[i] + 0.59 * pic.data[i + 1] + 0.11 * pic.data[i + 2];
        if (l < 78) px.push(i, l);
      }
      if (!area || px.length / 2 < area * 0.3) continue; // no glass here in this picture
      any = true;
      for (let k = 0; k < px.length; k += 2) {
        const i = px[k], t = Math.max(0, Math.min(1, 1 - px[k + 1] / 78)); // darker glass, brighter light
        const c = [214 + 41 * t, 132 + 86 * t, 62 + 84 * t];
        for (let ch = 0; ch < 3; ch++) lit.data[i + ch] = Math.round(c[ch]);
        lit.data[i + 3] = 255;
      }
      this.amb.addLamp(left + x0 + ww / 2, top + y0 + hh / 2);
    }
    if (!any) return;
    const key = `p${this.n++}`;
    this.textures.addCanvas(key, snap(lit).toCanvas());
    this.amb.addEmission(key, left, top);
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

  private addPix(p: Pix, x: number, y: number, depth: number): Phaser.GameObjects.Image {
    const key = `p${this.n++}`;
    this.textures.addCanvas(key, p.toCanvas());
    return this.add.image(Math.round(x), Math.round(y), key).setOrigin(0).setDepth(depth);
  }

  private fit(): void {
    const { width, height } = this.scale.gameSize;
    // about 12 tiles across the shorter side, whole-number zoom
    const z = Number(params.get('zoom')) || Math.max(1, Math.round(Math.min(width, height) / (T * 12)));
    this.cameras.main.setZoom(z);
    const hud = document.getElementById('hud');
    if (hud) hud.innerHTML = `<b>${sampleText().title}</b> · ${sampleText().info(z, `${HOUR}:00`)}<br>${sampleText().help}`;
  }

  /** E: use the thing in reach. Walk to its use point first, then turn to it and do the first verb one can. */
  private useNear(): void {
    const u = this.near;
    if (!u) return;
    const [px, py] = [u.obj.x + u.def.use[0], u.obj.y + u.def.use[1]];
    if (Math.hypot(px - this.pos.x, py - this.pos.y) > 0.3) { this.going = u; this.target = { x: px, y: py }; this.stuck = 0; return; }
    this.perform(u);
  }

  private perform(u: Usable): void {
    const tx = objText(), carries = this.actor.wearing;
    const verb = usableVerb(u.def, carries);
    const face = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }[u.def.facing];
    this.actor.update(0, dirOf(face[0], face[1]), 0); // face the thing
    // what one cannot do yet says so (the grindstone without a sword), then the rest goes on
    const blocked = u.def.verbs.find((v) => u.def.requires?.[v] && !carries.includes(u.def.requires[v]!));
    let msg: string;
    if (verb === 'read') msg = tx.epitaphs[pickFor(u.obj.uid, tx.epitaphs.length)];
    else if (verb === 'look' || !verb) msg = tx.look[u.obj.kind] ?? tx.names[u.obj.kind] ?? '';
    else msg = tx.done[verb] ?? '';
    if (blocked && verb === 'look') msg += ` ${tx.needs(u.def.requires![blocked]!)}`;
    this.say(msg);
    // a little life in it: sparks off a stone or iron, a splash of water
    const fx = toPx(u.obj.x), fy = toPx(u.obj.y) - 6 * A;
    if (verb === 'sharpen' || verb === 'repair') this.burst(fx, fy, [0xffd27a, 0xffa040, 0xfff3c0], 18, -1);
    if (verb === 'wash' || verb === 'draw') this.burst(fx, fy, [0xa8d0e8, 0xe0f0ff], 12, 1);
    if (verb === 'chop' || verb === 'take') this.burst(fx, fy, [0xc8a070, 0x8a6040], 8, 1);
  }

  private burst(x: number, y: number, cols: number[], n: number, up: number): void {
    for (let k = 0; k < n; k++) {
      const a = Math.PI * (up < 0 ? 1 + Math.random() : 1.1 + Math.random() * 0.8);
      const sp = 40 + Math.random() * 70;
      this.sparks.push({ r: this.add.rectangle(x, y, A, A, cols[k % cols.length]).setDepth(40), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.35 + Math.random() * 0.35 });
    }
  }

  private say(text: string): void {
    let el = document.getElementById('msg');
    if (!el) {
      el = document.createElement('div');
      el.id = 'msg';
      el.style.cssText = 'position:fixed;left:50%;bottom:14%;transform:translateX(-50%);max-width:70%;padding:6px 12px;background:#1c1826dd;color:#f4ead2;font:14px/1.4 Georgia,serif;border:1px solid #6b5a3a;border-radius:3px;text-align:center;transition:opacity .4s;pointer-events:none';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.style.opacity = '1';
    clearTimeout((el as unknown as { t?: number }).t);
    (el as unknown as { t?: number }).t = window.setTimeout(() => { el!.style.opacity = '0'; }, 3200);
  }

  /** The thing in reach: highlighted, with its hint; arriving at a use point does the deed. */
  private things(dt: number): void {
    const u = nearestUsable(OBJS, this.pos.x, this.pos.y);
    if (u?.obj.uid !== this.near?.obj.uid) {
      if (this.near) this.objImg.get(this.near.obj.uid)?.preFX?.clear();
      if (u) this.objImg.get(u.obj.uid)?.preFX?.addGlow(0xffe6a0, 1.5, 0, false, 0.1, 4);
      this.near = u;
    }
    if (u && this.prompt) {
      const tx = objText(), verb = usableVerb(u.def, this.actor.wearing);
      this.prompt.setText(`${tx.key} · ${verb ? tx.verbs[verb] : tx.verbs.look} — ${tx.names[u.obj.kind] ?? u.obj.kind}`)
        .setPosition(Math.round(toPx(u.obj.x)), Math.round(toPx(u.obj.y) - 22 * A)).setVisible(true);
    } else this.prompt?.setVisible(false);
    if (this.going && !this.target) { const g = this.going; this.going = null; this.perform(g); }
    for (const s of this.sparks) { s.life -= dt / 1000; s.vy += 260 * (dt / 1000); s.r.x += s.vx * (dt / 1000); s.r.y += s.vy * (dt / 1000); s.r.setAlpha(Math.max(0, s.life * 2)); }
    this.sparks = this.sparks.filter((s) => (s.life > 0 ? true : (s.r.destroy(), false)));
  }

  update(_t: number, dt: number): void {
    if (!this.actor) return;
    this.flow(dt);
    this.things(dt);
    this.amb.update(dt);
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
    this.seeThrough(dt);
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
