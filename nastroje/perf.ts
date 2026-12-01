// Dev tool: `npx vite` and open /nastroje/perf.html. Times sprite generation and chunk painting.
import { BuildingSprites } from '../src/gfx/buildings';
import { NatureSprites } from '../src/gfx/nature';
import { renderChunk } from '../src/gfx/terrain';
import { generateWorld } from '../src/world/generator';
import { CHUNK } from '../src/gfx/terrain';

const out = document.getElementById('out')!;
const w = generateWorld(42);
let t = performance.now();
const nature = new NatureSprites();
const tNature = performance.now() - t;
const buildings = new BuildingSprites();
// a chunk with a bandit camp and one with a castle wall: the busiest kind of ground
const which = new URLSearchParams(location.search).get('at') ?? 'village';
const camp = w.pois.find((p) => p.kind === which)!;
const cx0 = Math.floor(camp.x / CHUNK), cy0 = Math.floor(camp.y / CHUNK);
const times: number[] = [];
for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
  t = performance.now();
  renderChunk(w, nature, buildings, cx0 + dx, cy0 + dy);
  times.push(performance.now() - t);
}
// paint them again: sprites are cached now, this is the steady-state cost
const warm: number[] = [];
for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
  t = performance.now();
  renderChunk(w, nature, buildings, cx0 + dx + 3, cy0 + dy + 3);
  warm.push(performance.now() - t);
}
const r = { natureSprites: Math.round(tNature), firstChunks: times.map(Math.round), chunkWarmAvg: Math.round(warm.reduce((a, b) => a + b, 0) / warm.length) };
out.textContent = JSON.stringify(r);
(window as unknown as { __perf: unknown }).__perf = r;
