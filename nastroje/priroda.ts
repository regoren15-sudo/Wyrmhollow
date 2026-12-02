// Dev tool: `npx vite` → /nastroje/priroda.html — nature and ground only (no buildings), to compare the drawn
// vegetation with the generated one on the same layout: a meadow, a piece of forest, a stream bank, a road and a
// path, and a small corner of a village green with a well, firewood and a garden bed.
//   ?stara      the old look: ground and plants as drawn in code (src/gfx/hd/ground.ts, flora.ts, village.ts)
//   (default)   the new look: imported textures (public/assets/teren/) and pictures (public/assets/test/<kind>-gN.png)
//   ?zoom=2 ?x=12&y=8   zoom and the tile to centre on (default: the whole scene fitted to the window)
// Everything is placed from one seed, so both looks have the same layout. The world map is untouched.
import Phaser from 'phaser';
import { GroundHint, RampTexture, Way, groundPix, groundTexture, paintGround } from '../src/gfx/hd/ground';
import { Sprite, birch, boulder, bush, cabbage, fallenLog, fern, oak, reeds, spruce, stump, treeFromImage, woodpile } from '../src/gfx/hd/flora';
import { ovalShadow, wellArt } from '../src/gfx/hd/props';
import { VILLAGE } from '../src/gfx/hd/village';
import { R } from '../src/gfx/hd/palette';
import { Pix } from '../src/gfx/pixel';
import { setArt, toPx } from '../src/gfx/scale';
import { mulberry32 } from '../src/world/rng';
import { Biome, Paving, World } from '../src/world/types';

const params = new URLSearchParams(location.search);
const OLD = params.has('stara');
const A = 2;
setArt(A);
const T = 16 * A, W = 32, H = 20, N = W * H;

// ------------------------------------------------------------------ the place
const w: World = {
  seed: 51, size: W, biome: new Uint8Array(N).fill(Biome.Grass), deco: new Uint8Array(N), elevation: new Float32Array(N).fill(0.45), level: new Uint8Array(N),
  ramp: new Uint8Array(N), paving: new Uint8Array(N), solid: new Uint8Array(N), region: new Uint8Array(N).fill(255), pois: [], structures: [], roads: [], stakes: [], regions: [], start: { x: 1, y: 1 },
};
const I = (x: number, y: number) => y * W + x;
// the stream comes down from the forest on the east side, bending
const streamX = (ty: number) => 24.5 + Math.sin(ty * 0.32) * 1.6;
const water = (tx: number, ty: number) => 1 - Math.abs(tx - streamX(ty)) / 2.4;
// the green: setts in the south-west corner, a garden bed beside it
for (let y = 12; y <= 16; y++) for (let x = 1; x <= 6; x++) if ((x - 3.5) ** 2 / 9 + (y - 14) ** 2 / 4 < 1.1) w.paving[I(x, y)] = Paving.Plaza;
for (let y = 12; y <= 13; y++) for (let x = 8; x <= 10; x++) w.paving[I(x, y)] = Paving.Garden;
const ways: Way[] = [
  { pts: [[-2, 17.6], [8, 17.2], [16, 17.8], [23, 17.3], [34, 17.6]], w: 2, kind: 'road' },
  { pts: [[5.5, 15.2], [7.5, 13], [10, 10.5], [12.5, 8], [13.5, 5.5]], w: 1, kind: 'path' },
  { pts: [[10, 10.5], [15, 10.2], [19.5, 10.8], [21.8, 11]], w: 0.9, kind: 'path' },
];
const hints: GroundHint[] = [];
for (let x = 0; x <= 21; x += 3) hints.push({ x: x + 1.5, y: 2.6, r: 3.4, kind: 'forest' });

const isWater = (tx: number, ty: number) => water(tx + 0.5, ty + 0.5) > 0.3;
const nearWay = (x: number, y: number, m: number) => ways.some((wy) => wy.pts.some(([px, py], k) => {
  const q = wy.pts[k + 1];
  if (!q) return false;
  const dx = q[0] - px, dy = q[1] - py, t = Math.max(0, Math.min(1, ((x - px) * dx + (y - py) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(x - px - dx * t, y - py - dy * t) < wy.w / 2 + m;
}));

// ------------------------------------------------------------------ what grows where (one layout for both looks)
type Kind = 'dub' | 'briza' | 'smrk' | 'vrba' | 'ker' | 'kapradi' | 'rakos' | 'kamen' | 'parez' | 'kmen' | 'mladi' | 'trs'
  | 'boruvci' | 'houby' | 'vetve' | 'drevo' | 'zeli' | 'spalek' | 'kozlik' | 'hranice' | 'trakar';
interface Spot { kind: Kind; x: number; y: number; v: number }
const spots: Spot[] = [];
const rnd = mulberry32(5151);
const taken = (x: number, y: number, d: number) => spots.some((s) => Math.abs(s.x - x) < d && Math.abs(s.y - y) < d * 0.7);
const place = (kind: Kind, x: number, y: number, gap = 0.5, way = 0.3) => {
  if (x < 0.3 || y < 0.6 || x > W - 0.3 || y > H - 0.2) return false;
  const tx = Math.floor(x), ty = Math.floor(y - 0.2);
  if (isWater(tx, ty) || w.paving[I(tx, ty)] || nearWay(x, y, way) || taken(x, y, gap)) return false;
  spots.push({ kind, x, y, v: rnd() });
  return true;
};
// the forest: mostly oak and spruce, birches at its light edge; undergrowth, logs and litter under it
for (let k = 0; k < 400 && spots.filter((s) => ['dub', 'smrk', 'briza'].includes(s.kind)).length < 26; k++) {
  const x = rnd() * 22, y = 1 + rnd() * 5;
  const kind: Kind = y > 4.8 && rnd() < 0.6 ? 'briza' : rnd() < 0.55 ? 'dub' : 'smrk';
  place(kind, x, y, 1.6);
}
const trees = spots.filter((s) => ['dub', 'smrk', 'briza'].includes(s.kind));
for (const t of trees) {
  if (rnd() < 0.6) place('vetve', t.x + (rnd() - 0.5) * 2.2, t.y + 0.3 + rnd() * 0.6, 0.6);
  if (rnd() < 0.45) place(rnd() < 0.5 ? 'kapradi' : 'boruvci', t.x + (rnd() - 0.5) * 2, t.y + rnd() * 0.8, 0.5);
}
for (const [x, y] of [[4, 4.5], [9.5, 3.2], [16, 4.4]] as [number, number][]) { place('kmen', x, y, 0.8); place('houby', x + 0.9, y + 0.15, 0.3); }
for (const [x, y] of [[7, 5.6], [18.5, 5.2]] as [number, number][]) { place('parez', x, y, 0.6); place('houby', x - 0.5, y + 0.2, 0.3); }
// the forest edge: bushes, young trees, ferns in a ragged band
for (let x = 0.5; x < 22; x += 1.1 + rnd() * 0.8) {
  const y = 6.3 + rnd() * 1.2;
  place(rnd() < 0.45 ? 'ker' : rnd() < 0.5 ? 'mladi' : 'kapradi', x, y, 0.8);
}
// the meadow: tall grass in drifts (a density field), flower colonies, a lone oak with a boulder, a bush or two
for (let k = 0; k < 900; k++) {
  const x = 1 + rnd() * 20, y = 8 + rnd() * 8.5;
  const dense = Math.sin(x * 0.45 + 1.3) * Math.cos(y * 0.6) + Math.sin(x * 0.17 + y * 0.31) * 0.6;
  // only the densest drifts, kept off the ways: a quarter or so of the meadow stays open to walk and read
  if (dense > 0.75 && rnd() < 0.2) place('trs', x, y, 0.7, 1.1);
}
place('dub', 16.5, 13.8, 1.5); place('kamen', 18, 14.3, 0.6); place('vetve', 15.2, 14.4, 0.5); place('ker', 13, 15.2, 0.7); place('kamen', 8.8, 9.2, 0.5);
// the stream bank: willows leaning over it first, then a few reed clumps and stones, kept away from the willows
// (the willow is the bank's one strong shape; crowded around it everything fights for attention)
place('vrba', streamX(12.5) - 2.6, 12.5, 1.5); place('vrba', streamX(4) + 2.7, 4, 1.5); place('vrba', streamX(15.5) + 2.6, 15.5, 1.5);
const willows = spots.filter((s) => s.kind === 'vrba');
for (let ty = 1; ty < 19; ty += 0.9) {
  const side = rnd() < 0.5 ? -1 : 1, x = streamX(ty) + side * (1.55 + rnd() * 0.3);
  if (willows.some((v) => Math.hypot(v.x - x, (v.y - ty) / 0.64) < 2.2)) continue;
  if (rnd() < 0.3) place('rakos', x, ty, 0.9, 0.2);
  else if (rnd() < 0.1) place('kamen', x + side * 0.2, ty, 0.9, 0.2);
}
// the green: well, firewood and the chopping block by the house side, sawhorse, barrow, cabbages in the bed
const WELL: [number, number] = [3.6, 14.2];
place('hranice', 1.6, 11.6, 0.5, 0); place('spalek', 3.5, 11.9, 0.5, 0); place('kozlik', 5.3, 11.8, 0.5, 0); place('drevo', 7.2, 15.6, 0.5, 0); place('trakar', 7.4, 11.2, 0.5, 0);
for (let y = 12.6; y < 14; y += 0.75) for (let x = 8.4; x < 11; x += 0.8) { w.paving[I(Math.floor(x), Math.floor(y - 0.2))] = 0; place('zeli', x, y, 0.3, 0); w.paving[I(Math.floor(x), Math.floor(y - 0.2))] = Paving.Garden; }

// ------------------------------------------------------------------ the look: drawn (old) or imported (new)
const DRAWN: Partial<Record<Kind, (k: number) => Sprite>> = {
  dub: (k) => oak(mulberry32(100 + k), A, 0.95 + (k % 3) * 0.1), briza: (k) => birch(mulberry32(300 + k), A, 0.9 + (k % 2) * 0.15),
  smrk: (k) => spruce(mulberry32(400 + k), A, 0.85 + (k % 3) * 0.12), vrba: (k) => oak(mulberry32(150 + k), A, 1),
  ker: (k) => bush(mulberry32(600 + k), A, 0.9 + (k % 2) * 0.2, k % 3 === 0 ? R.flower[3] : undefined), kapradi: (k) => fern(mulberry32(700 + k), A),
  rakos: (k) => reeds(mulberry32(800 + k), A), kamen: (k) => boulder(mulberry32(900 + k), A, 0.7 + (k % 3) * 0.25), parez: (k) => stump(mulberry32(950 + k), A),
  kmen: (k) => fallenLog(mulberry32(1400 + k), A), mladi: (k) => oak(mulberry32(1100 + k), A, 0.5), drevo: (k) => woodpile(mulberry32(980 + k), A),
  zeli: (k) => cabbage(mulberry32(990 + k), A), spalek: () => VILLAGE.chopping(A), kozlik: () => VILLAGE.sawhorse(A), hranice: () => VILLAGE.logpile(A), trakar: () => VILLAGE.barrow(A),
  // no drawn version: trs, boruvci, houby, vetve (the old ground draws its own tufts and flowers)
};
/** Imported pictures per kind (ids of public/assets/test/<kind>-gN.png); missing ones fall back to the drawn look. */
const IMPORTED: Partial<Record<Kind, number[]>> = {
  dub: [1, 2, 3, 4], briza: [1, 2, 3, 4], smrk: [1, 2, 3], vrba: [1, 2, 3, 4], mladi: [1],
  ker: [4, 5, 6], kapradi: [3, 4], rakos: [3, 4, 5], kamen: [3, 4, 5], parez: [3, 4], kmen: [3, 4], houby: [1, 2, 3], vetve: [1, 2, 3, 4],
  // trs-g1..3 came out dry brown (read as dead shrubs), kvetiny too small to read: left out
  trs: [4, 5, 6, 7], boruvci: [1, 2, 3], drevo: [1, 2], zeli: [1, 2], kozlik: [1, 2], hranice: [1, 2], trakar: [1, 2],
};
const FLAT: Kind[] = ['vetve', 'houby', 'trs', 'boruvci', 'zeli'];

async function loadPix(url: string): Promise<Pix | null> {
  const res = await fetch(url, { cache: 'no-cache' }); // assets get re-imported while the scene is open
  if (!res.ok || !res.headers.get('content-type')?.includes('image')) return null;
  const bmp = await createImageBitmap(await res.blob());
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d')!; g.drawImage(bmp, 0, 0);
  const p = new Pix(bmp.width, bmp.height); p.data.set(g.getImageData(0, 0, bmp.width, bmp.height).data);
  return p;
}
async function imported(kind: Kind, ids: number[]): Promise<Sprite[]> {
  const out = await Promise.all(ids.map(async (id) => {
    const base = new URL(`../assets/test/${kind}-g${id}`, location.href).href;
    const meta = await fetch(`${base}.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const p = meta && (await loadPix(`${base}.png`));
    if (!p) return null;
    const sp = treeFromImage(p, meta.anchor[0], meta.anchor[1], 0);
    return FLAT.includes(kind) ? { ...sp, shadow: undefined } : sp;
  }));
  return out.filter((s): s is Sprite => !!s);
}
async function terrain(name: string, ramps: ('grass' | 'dirt' | 'stone')[]): Promise<RampTexture | undefined> {
  const p = await loadPix(new URL(`../assets/teren/${name}.png`, location.href).href);
  return p ? groundTexture(p, ramps) : undefined;
}

class Nature extends Phaser.Scene {
  private n = 0;
  constructor() { super('priroda'); }

  async create(): Promise<void> {
    // sprites for every kind
    const sets = new Map<Kind, Sprite[]>();
    const kinds = [...new Set(spots.map((s) => s.kind))];
    for (const kind of kinds) {
      let set: Sprite[] = [];
      if (!OLD && IMPORTED[kind] && params.get(kind) !== '0') set = await imported(kind, params.get(kind)?.split(',').map(Number) ?? IMPORTED[kind]!);
      if (!OLD && !set.length && !DRAWN[kind]) set = await imported(kind, [1, 2, 3, 4]);
      if (!set.length && DRAWN[kind]) set = Array.from({ length: 3 }, (_, k) => DRAWN[kind]!(k));
      sets.set(kind, set);
    }
    const plants = spots.filter((s) => sets.get(s.kind)?.length).map((s) => { const set = sets.get(s.kind)!; return { sp: set[Math.floor(s.v * set.length)], x: s.x, y: s.y }; });
    const well = wellArt(A);
    plants.push({ sp: { ...well, r: 0.45, shadow: ovalShadow(24 * A / 2, 9 * A / 2, 16 * A / 2, 2 * A) }, x: WELL[0], y: WELL[1] });

    // the ground, with every plant's shade on it
    const opts = { ways, water, ...(OLD ? {} : { grassTexture: await terrain('trava-1', ['grass']), dirtTexture: await terrain('hlina-1', ['dirt', 'stone']), roadTexture: await terrain('cesta-1', ['dirt', 'stone']) }) };
    const layers = paintGround(w, 0, 0, W - 1, H - 1, A, hints, opts);
    const shade = new Uint8Array(layers.W * layers.H);
    const mark = (x: number, y: number) => { if (x >= 0 && y >= 0 && x < layers.W && y < layers.H) shade[y * layers.W + x] = Math.max(shade[y * layers.W + x], 2); };
    for (const p of plants) {
      const s = p.sp.shadow;
      if (!s) continue;
      const fx = Math.round(toPx(p.x)), fy = Math.round(toPx(p.y));
      for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (s.data[y * s.w + x]) mark(fx + s.dx + x, fy + s.dy + y);
    }
    // contact shade (docs/styl-32.md §2: "under an object the ground is a step darker"): a ragged oval one step
    // down around every foot, wider for bushes and stones, so things stand in the grass rather than on it
    if (!OLD) for (const p of plants) {
      const fx = Math.round(toPx(p.x)), fy = Math.round(toPx(p.y));
      const rx = Math.max(5, Math.min(18, p.sp.pix.w * 0.42)), ry = Math.max(2.5, rx * 0.34);
      for (let y = Math.floor(-ry * 1.3); y <= Math.ceil(ry * 1.3); y++)
        for (let x = Math.floor(-rx * 1.3); x <= Math.ceil(rx * 1.3); x++) {
          const d = (x / rx) ** 2 + (y / ry) ** 2, j = (fy + y) * layers.W + fx + x;
          const rag = (((fx + x) * 73856093) ^ ((fy + y) * 19349663)) >>> 0;
          if (j < 0 || j >= shade.length || d > 1 + (rag % 7) / 14) continue;
          shade[j] = Math.max(shade[j], d < 0.35 ? 2 : 1);
        }
    }
    this.addPix(groundPix(layers, shade), 0, 0, 0);
    for (const p of plants) {
      const fx = Math.round(toPx(p.x)), fy = Math.round(toPx(p.y));
      this.addPix(p.sp.pix, fx - p.sp.ax, fy - p.sp.ay, 10 + fy / 1e5);
    }

    const cam = this.cameras.main;
    cam.setBounds(0, 0, W * T, H * T);
    const fit = () => {
      const { width, height } = this.scale.gameSize;
      const z = Number(params.get('zoom')) || Math.max(1, Math.floor(Math.min(width / (W * T), height / (H * T)) * 2) / 2);
      cam.setZoom(z);
      if (params.has('x')) cam.centerOn(toPx(Number(params.get('x'))), toPx(Number(params.get('y') ?? 10)));
      else cam.centerOn((W * T) / 2, (H * T) / 2);
      const hud = document.getElementById('hud');
      if (hud) hud.innerHTML = `<b>${OLD ? 'Stará' : 'Nová'} příroda</b> · zvětšení ×${z} · ${OLD ? 'bez ?stara = nová' : '?stara = stará'}`;
    };
    fit();
    this.scale.on('resize', fit);
    (window as unknown as { __priroda: unknown }).__priroda = { scene: this, spots, ready: true };
  }

  private addPix(p: Pix, x: number, y: number, depth: number): void {
    const key = `p${this.n++}`;
    this.textures.addCanvas(key, p.toCanvas());
    this.add.image(Math.round(x), Math.round(y), key).setOrigin(0).setDepth(depth);
  }
}

new Phaser.Game({
  type: params.has('canvas') ? Phaser.CANVAS : Phaser.AUTO,
  parent: 'game',
  pixelArt: true,
  roundPixels: true,
  backgroundColor: '#1c1826',
  scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
  scene: [Nature],
});
