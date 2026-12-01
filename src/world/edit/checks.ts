/**
 * Quality checks for edited map content: can you get in through every door, and from there out to
 * a road? Runs after edits on the touched objects and over any area on request.
 *
 * Pure code (no Phaser, no DOM).
 */
import { Paving, Structure, World, canStep, isWalkable } from '../types';

export type ProblemKind = 'door-blocked' | 'door-isolated' | 'overlap';
export interface Problem { uid: string; kind: ProblemKind; x: number; y: number }

const HAS_DOOR = new Set(['house', 'inn', 'smithy', 'shop', 'barn', 'stable', 'chapel', 'guardhouse', 'sawmill']);
const WAY = new Set<number>([Paving.Road, Paving.Path, Paving.Plaza, Paving.Bridge, Paving.Dock, Paving.Yard]);

/** Problems of one object. `reach`: how many steps from the door a road may be. */
export function objectProblems(w: World, st: Structure, reach = 60): Problem[] {
  const out: Problem[] = [];
  if (!HAS_DOOR.has(st.kind) || !st.door || st.ruined) return out;
  const { x, y } = st.door;
  if (!isWalkable(w, x, y)) { out.push({ uid: st.uid!, kind: 'door-blocked', x, y }); return out; }
  // breadth-first search from the doorstep to the nearest road, path or square
  const seen = new Set<number>([y * w.size + x]);
  let front = [[x, y]], steps = 0, found = false;
  while (front.length && steps <= reach && !found) {
    const next: number[][] = [];
    for (const [px, py] of front) {
      if (steps > 0 && WAY.has(w.paving[py * w.size + px])) { found = true; break; }
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = px + dx, ny = py + dy, k = ny * w.size + nx;
        if (seen.has(k) || !canStep(w, px, py, nx, ny)) continue;
        seen.add(k);
        next.push([nx, ny]);
      }
    }
    front = next;
    steps++;
  }
  if (!found) out.push({ uid: st.uid!, kind: 'door-isolated', x, y });
  return out;
}

/** Problems of every object in a tile rectangle. */
export function areaProblems(w: World, x0: number, y0: number, x1: number, y1: number): Problem[] {
  const out: Problem[] = [];
  for (const st of w.structures) if (st.x <= x1 && st.y <= y1 && st.x + st.w >= x0 && st.y + st.h >= y0) out.push(...objectProblems(w, st));
  return out;
}
