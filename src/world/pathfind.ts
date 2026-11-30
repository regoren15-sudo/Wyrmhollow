import { World, canStep, isWalkable } from './types';

export interface Pt { x: number; y: number }

/** A* on the tile grid (4 directions). Returns the steps after `from`, or null if unreachable within the budget. */
export function findPath(w: World, from: Pt, to: Pt, maxNodes = 6000): Pt[] | null {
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
  const h = (n: number) => Math.abs((n % w.size) - to.x) + Math.abs(((n / w.size) | 0) - to.y);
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
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (!canStep(w, cx, cy, nx, ny)) continue;
      const nk = key(nx, ny), ng = cg + 1;
      if (ng < (g.get(nk) ?? Infinity)) {
        g.set(nk, ng);
        came.set(nk, cur);
        push(ng + h(nk), nk);
      }
    }
  }
  return null;
}
