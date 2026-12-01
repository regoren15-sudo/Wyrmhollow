import { World, canStep, canStep8, isWalkable } from './types';

export interface Pt { x: number; y: number }

/**
 * A* on the tile grid. Returns the steps after `from`, or null if unreachable within the budget.
 * With `diagonal` it moves in 8 directions and prefers routes that hug the straight line to the
 * goal and turn as little as possible, so a tap far away gives a natural, direct walk.
 */
export function findPath(w: World, from: Pt, to: Pt, maxNodes = 6000, diagonal = false): Pt[] | null {
  if (!isWalkable(w, to.x, to.y)) return null;
  const key = (x: number, y: number) => y * w.size + x;
  const start = key(from.x, from.y), goal = key(to.x, to.y);
  if (start === goal) return [];
  const g = new Map<number, number>([[start, 0]]);
  const came = new Map<number, number>();
  // simple binary heap of [f, node]
  const heap: [number, number][] = [];
  const push = (f: number, n: number) => {
    heap.push([f, n]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  const lx = to.x - from.x, ly = to.y - from.y, ll = Math.hypot(lx, ly) || 1;
  const h = (n: number) => {
    const dx = Math.abs((n % w.size) - to.x), dy = Math.abs(((n / w.size) | 0) - to.y);
    if (!diagonal) return dx + dy;
    // octile distance, plus a hair for straying from the straight line (breaks ties towards it)
    const px = (n % w.size) - from.x, py = ((n / w.size) | 0) - from.y;
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy) + Math.abs(px * ly - py * lx) / ll * 0.01;
  };
  const DIRS8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const DIRS4 = DIRS8.slice(0, 4);
  push(h(start), start);
  let visited = 0;
  while (heap.length && visited++ < maxNodes) {
    const [, cur] = pop();
    if (cur === goal) {
      const out: Pt[] = [];
      for (let n = goal; n !== start; n = came.get(n)!) out.push({ x: n % w.size, y: (n / w.size) | 0 });
      return out.reverse();
    }
    const cx = cur % w.size, cy = (cur / w.size) | 0, cg = g.get(cur)!;
    const pc = came.get(cur);
    const pdx = pc === undefined ? 0 : cx - (pc % w.size), pdy = pc === undefined ? 0 : cy - ((pc / w.size) | 0);
    for (const [dx, dy] of diagonal ? DIRS8 : DIRS4) {
      const nx = cx + dx, ny = cy + dy;
      if (!(diagonal ? canStep8(w, cx, cy, nx, ny) : canStep(w, cx, cy, nx, ny))) continue;
      // a small cost for every change of direction keeps the route clean
      const turn = diagonal && pc !== undefined && (dx !== pdx || dy !== pdy) ? 0.05 : 0;
      const nk = key(nx, ny), ng = cg + (dx && dy ? Math.SQRT2 : 1) + turn;
      if (ng < (g.get(nk) ?? Infinity)) {
        g.set(nk, ng);
        came.set(nk, cur);
        push(ng + h(nk), nk);
      }
    }
  }
  return null;
}
