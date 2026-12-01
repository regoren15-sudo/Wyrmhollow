// Dev tool: `npx vite` → /nastroje/pole.html — every crop at every stage, a kitchen garden and fenced
// rings with gates on all sides, drawn by the game's own chunk renderer. ?scale=3&sun=3
import { BuildingSprites } from '../src/gfx/buildings';
import { NatureSprites } from '../src/gfx/nature';
import { CHUNK, renderChunk } from '../src/gfx/terrain';
import { fenceModels } from '../src/world/poi';
import { Biome, Paving, Structure, World } from '../src/world/types';

const params = new URLSearchParams(location.search);
const S = Number(params.get('scale') ?? 3), size = 64, n = size * size;
const w: World = {
  seed: 7, size, biome: new Uint8Array(n).fill(Biome.Grass), deco: new Uint8Array(n), elevation: new Float32Array(n).fill(0.45), level: new Uint8Array(n),
  ramp: new Uint8Array(n), paving: new Uint8Array(n), solid: new Uint8Array(n), region: new Uint8Array(n).fill(255), pois: [], structures: [], roads: [], stakes: [], regions: [], start: { x: 1, y: 1 },
};
const rect = (x: number, y: number, ww: number, hh: number, pv: number) => { for (let yy = y; yy < y + hh; yy++) for (let xx = x; xx < x + ww; xx++) w.paving[yy * size + xx] = pv; };
// 5 x 5 fields: the renderer picks crop and stage from each field's corner, so lay out many and label none
for (let r = 0; r < 5; r++) for (let c = 0; c < 6; c++) rect(2 + c * 6, 2 + r * 5, 5, 4, Paving.Field);
rect(40, 3, 5, 3, Paving.Garden);
const put = (kind: Structure['kind'], x: number, y: number, ww = 1, hh = 1) => { w.structures.push({ kind, x, y, w: ww, h: hh, variant: 0 }); };
// a ring with a gate on each side
const ring = (x0: number, y0: number, x1: number, y1: number, gate: 'n' | 's' | 'e' | 'w') => {
  const g = gate === 'n' ? [x0 + 2, y0] : gate === 's' ? [x0 + 2, y1] : gate === 'w' ? [x0, y0 + 2] : [x1, y0 + 2];
  const runH = (y: number) => { let s0 = x0; for (let x = x0; x <= x1 + 1; x++) if (x > x1 || (g[1] === y && g[0] === x)) { if (x > s0) put('fence', s0, y, x - s0, 1); s0 = x + 1; } };
  const runV = (x: number) => { let s0 = y0 + 1; for (let y = y0 + 1; y <= y1; y++) if (y === y1 || (g[0] === x && g[1] === y)) { if (y > s0) put('fencev', x, s0, 1, y - s0); s0 = y + 1; } };
  runH(y0); runH(y1); runV(x0); runV(x1);
  put('gate', g[0], g[1]);
};
ring(39, 2, 45, 6, 's');
ring(40, 10, 46, 16, 'n');
ring(40, 20, 46, 26, 'e');
ring(48, 20, 54, 26, 'w');
fenceModels(w);
const nature = new NatureSprites(), buildings = new BuildingSprites();
const cv = document.getElementById('c') as HTMLCanvasElement;
const cols = size / CHUNK;
cv.width = size * 16 * S; cv.height = 32 * 16 * S;
const g = cv.getContext('2d')!;
g.imageSmoothingEnabled = false;
for (let cy = 0; cy < 2; cy++) for (let cx = 0; cx < cols; cx++) {
  const img = renderChunk(w, nature, buildings, cx, cy, Number(params.get('sun') ?? 3));
  g.drawImage(img.ground, cx * 256 * S, cy * 256 * S, 256 * S, 256 * S);
  g.drawImage(img.over, cx * 256 * S, cy * 256 * S, 256 * S, 256 * S);
}
(window as unknown as { __done: boolean }).__done = true;
