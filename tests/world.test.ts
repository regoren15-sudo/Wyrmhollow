import { describe, expect, it } from 'vitest';
import { generateWorld, reachable } from '../src/world/generator';
import { findPath } from '../src/world/pathfind';
import { Biome, isWalkable } from '../src/world/types';

describe('world generator', () => {
  const w = generateWorld(1234, 256);

  it('is deterministic for a seed', () => {
    const again = generateWorld(1234, 256);
    expect(again.biome).toEqual(w.biome);
    expect(again.deco).toEqual(w.deco);
    expect(again.start).toEqual(w.start);
  });

  it('differs between seeds', () => {
    expect(generateWorld(99, 256).biome).not.toEqual(w.biome);
  });

  it('is a continent surrounded by sea', () => {
    for (let i = 0; i < w.size; i++) {
      expect(w.biome[i]).toBe(Biome.Deep); // top row
      expect(w.biome[(w.size - 1) * w.size + i]).toBe(Biome.Deep); // bottom row
    }
  });

  it('starts the hero on open, well-connected ground', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const ww = generateWorld(seed, 256);
      expect(isWalkable(ww, ww.start.x, ww.start.y)).toBe(true);
      expect(reachable(ww, ww.start.x, ww.start.y, 3000)).toBe(3000);
    }
  });
});

describe('pathfinding', () => {
  it('finds a walkable route of adjacent steps', () => {
    const w = generateWorld(7, 256);
    const goal = { x: w.start.x + 2, y: w.start.y + 2 };
    const path = findPath(w, w.start, goal)!;
    expect(path).not.toBeNull();
    expect(path.at(-1)).toEqual(goal);
    let prev = w.start;
    for (const p of path) {
      expect(Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y)).toBe(1);
      expect(isWalkable(w, p.x, p.y)).toBe(true);
      prev = p;
    }
  });
});
