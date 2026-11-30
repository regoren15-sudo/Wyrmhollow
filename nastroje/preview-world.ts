// Usage: npx vite-node nastroje/preview-world.ts [seed] [out.ppm]
import { writeFileSync } from 'node:fs';
import { generateWorld } from '../src/world/generator';

const COLORS: [number, number, number][] = [
  [30, 54, 116], [44, 90, 172], [60, 110, 200], [120, 170, 220], [226, 200, 136], [96, 176, 78],
  [40, 110, 56], [78, 100, 66], [220, 180, 110], [136, 124, 128], [236, 242, 250], [90, 80, 92],
];
const seed = Number(process.argv[2] ?? 1);
const t0 = performance.now();
const w = generateWorld(seed);
console.log('generated in', Math.round(performance.now() - t0), 'ms, start', w.start);
const counts = new Array(12).fill(0);
const buf = Buffer.alloc(w.size * w.size * 3);
for (let i = 0; i < w.size * w.size; i++) {
  counts[w.biome[i]]++;
  let c = COLORS[w.biome[i]];
  if ([1, 2, 3, 10, 11, 12].includes(w.deco[i])) c = [c[0] * 0.6, c[1] * 0.6, c[2] * 0.6];
  if ([4, 15, 16, 23].includes(w.deco[i])) c = [120, 110, 120];
  if (w.deco[i] === 9) c = [70, 62, 72];
  const f = 0.7 + w.level[i] * 0.12;
  c = [c[0] * f, c[1] * f, c[2] * f].map((v) => Math.min(255, v)) as [number, number, number];
  const x = i % w.size, y = (i / w.size) | 0;
  if (y > 0 && w.level[i - w.size] > w.level[i]) c = [30, 20, 20];
  if (w.ramp[i]) c = [255, 230, 0];
  buf.set(c.map(Math.round), i * 3);
  void x;
}
for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) buf.set([255, 0, 0], ((w.start.y + dy) * w.size + w.start.x + dx) * 3);
console.log('biome %', counts.map((c) => ((c / (w.size * w.size)) * 100).toFixed(1)).join(' '));
writeFileSync(process.argv[3] ?? 'world.ppm', Buffer.concat([Buffer.from(`P6 ${w.size} ${w.size} 255\n`), buf]));
