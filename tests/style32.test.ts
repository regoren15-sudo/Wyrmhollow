import { describe, expect, it } from 'vitest';
import { R, palRamp, snap } from '../src/gfx/hd/palette';
import { Pix } from '../src/gfx/pixel';
import { birch, oak, spruce } from '../src/gfx/hd/flora';
import { mulberry32 } from '../src/world/rng';

describe('32 px art style', () => {
  it('snaps to the palette and keeps palette colours as they are', () => {
    const p = new Pix(2, 1);
    p.set(0, 0, R.grass[3]); p.set(1, 0, [250, 10, 200]);
    snap(p);
    expect([...p.data.slice(0, 3)]).toEqual([...R.grass[3]]);
    const all = Object.values(R).flat().map((c) => c.join(','));
    expect(all).toContain([...p.data.slice(4, 7)].join(','));
  });
  it('builds material ramps from the palette', () => {
    const r = palRamp(R.thatch[3]);
    expect(r).toHaveLength(8);
    expect(r[4]).toEqual(R.thatch[3]);
    expect(r[5]).toEqual(R.thatch[4]);
  });
  it('trees are deterministic and stand on their feet', () => {
    for (const f of [oak, birch, spruce]) {
      const a = f(mulberry32(5), 2), b = f(mulberry32(5), 2);
      expect(Buffer.from(a.pix.data).equals(Buffer.from(b.pix.data))).toBe(true);
      expect(a.ax).toBeGreaterThan(0); expect(a.ay).toBeLessThan(a.pix.h);
      expect(a.shadow?.data.some((v) => v)).toBe(true);
    }
  });
});
