import { describe, expect, it } from 'vitest';
import { Biome, Deco, World } from '../src/world/types';
import { PERSON, canStand, moveBody, nearestStand, tileCentre, tileOf } from '../src/world/space';

/** A small meadow to walk on, with things placed by the tests. */
function meadow(size = 20): World {
  const n = size * size;
  return {
    seed: 1, size, biome: new Uint8Array(n).fill(Biome.Grass), deco: new Uint8Array(n), elevation: new Float32Array(n), level: new Uint8Array(n),
    ramp: new Uint8Array(n), paving: new Uint8Array(n), solid: new Uint8Array(n), region: new Uint8Array(n).fill(255), pois: [], structures: [], roads: [], stakes: [], regions: [], start: { x: 1, y: 1 },
  };
}

describe('continuous movement in world space', () => {
  it('walks freely in any direction, not only along the grid', () => {
    const w = meadow();
    let p = { x: 5.5, y: 5.5 };
    const a = 0.37; // an odd angle
    for (let k = 0; k < 20; k++) p = moveBody(w, p, Math.cos(a) * 0.1, Math.sin(a) * 0.1, PERSON);
    expect(p.x).toBeCloseTo(5.5 + Math.cos(a) * 2, 5);
    expect(p.y).toBeCloseTo(5.5 + Math.sin(a) * 2, 5);
  });

  it('stops at a wall and slides along it', () => {
    const w = meadow();
    for (let y = 0; y < 20; y++) w.solid[y * 20 + 8] = 1; // a wall along x = 8
    const p = moveBody(w, { x: 6.5, y: 5.5 }, 3, 1, PERSON);
    expect(p.x).toBeLessThanOrEqual(8 - PERSON + 1e-9); // pressed against the wall, not through it
    expect(p.y).toBeCloseTo(6.5, 5); // the sideways part of the move still happened
    expect(canStand(w, p, PERSON)).toBe(true);
  });

  it('never tunnels through a one-tile obstacle, however big the step', () => {
    const w = meadow();
    w.solid[5 * 20 + 10] = 1;
    const p = moveBody(w, { x: 8.5, y: 5.5 }, 6, 0, PERSON);
    expect(p.x).toBeLessThan(10);
  });

  it('goes between two trees with a tile between them, but not through a closed row', () => {
    const w = meadow();
    w.deco[5 * 20 + 9] = Deco.Tree; w.deco[5 * 20 + 11] = Deco.Tree;
    expect(moveBody(w, { x: 10.5, y: 3.5 }, 0, 4, PERSON).y).toBeCloseTo(7.5, 5);
    w.deco[5 * 20 + 10] = Deco.Tree;
    expect(moveBody(w, { x: 10.5, y: 3.5 }, 0, 4, PERSON).y).toBeLessThan(5);
  });

  it('keeps off cliffs unless there are stairs, by the same rules as stepping tile by tile', () => {
    const w = meadow();
    for (let y = 10; y < 20; y++) for (let x = 0; x < 20; x++) w.level[y * 20 + x] = 1; // a step up from row 10
    expect(moveBody(w, { x: 5.5, y: 8.5 }, 0, 3, PERSON).y).toBeLessThan(10);
    w.ramp[9 * 20 + 5] = 1; // stairs at (5, 9)
    expect(moveBody(w, { x: 5.5, y: 8.5 }, 0, 3, PERSON).y).toBeCloseTo(11.5, 5);
  });

  it('derives tiles from positions and finds a place to stand nearby', () => {
    expect(tileOf({ x: 3.99, y: 7.01 })).toEqual({ x: 3, y: 7 });
    expect(tileCentre({ x: 3, y: 7 })).toEqual({ x: 3.5, y: 7.5 });
    const w = meadow();
    w.solid[4 * 20 + 4] = 1;
    const s = nearestStand(w, { x: 4.5, y: 4.5 }, PERSON)!;
    expect(canStand(w, s, PERSON)).toBe(true);
    expect(Math.abs(s.x - 4.5) + Math.abs(s.y - 4.5)).toBeLessThanOrEqual(2);
  });
});
