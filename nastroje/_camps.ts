import { generateWorld } from '../src/world/generator';
const out: string[] = [];
for (const seed of [42, 7, 1234, 99, 5]) {
  const w = generateWorld(seed);
  for (const c of w.pois.filter(p => p.kind === 'camp')) out.push(`${seed}:${c.x},${c.y}:${c.style}:${c.radius}`);
}
console.log(out.join('\n'));
