import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CharacterDef, LayerSheet, checkSheet, dirOf, frameIndex, layerZ, resolveDir } from '../src/gfx/sheets';

const sheet = (dirs: LayerSheet['dirs']): LayerSheet => ({
  format: 1, image: 'x.png', frame: [64, 64], anchor: [32, 58], dirs, slot: 'body',
  animations: { idle: { row: 0, frames: 4, fps: 4 }, walk: { row: dirs === 8 ? 8 : dirs === 4 ? 4 : 3, frames: 8, fps: 10 } }, z: { default: 10, n: 20 },
});

describe('sprite sheets', () => {
  it('turns any movement into one of 8 directions', () => {
    expect(dirOf(0, 1)).toBe('s');
    expect(dirOf(0, -1)).toBe('n');
    expect(dirOf(1, 0)).toBe('e');
    expect(dirOf(-1, 0)).toBe('w');
    expect(dirOf(1, 1)).toBe('se');
    expect(dirOf(-0.3, -1)).toBe('n');
  });
  it('folds directions to what a sheet has', () => {
    expect(resolveDir(sheet(4), 'ne')).toEqual({ dir: 'e', flip: false });
    expect(resolveDir(sheet('mirror-e'), 'e')).toEqual({ dir: 'w', flip: true });
    expect(resolveDir(sheet(8), 'nw')).toEqual({ dir: 'nw', flip: false });
  });
  it('finds frames row by row', () => {
    const s = sheet(4);
    expect(frameIndex(s, 8, 'idle', 's', 0)).toBe(0);
    expect(frameIndex(s, 8, 'walk', 'w', 3)).toBe(5 * 8 + 3);
    expect(frameIndex(s, 8, 'walk', 'e', 9)).toBe(7 * 8 + 1);
    expect(layerZ(s, 'n')).toBe(20);
    expect(layerZ(s, 'sw')).toBe(10);
  });
  it('reports broken sheets', () => {
    expect(checkSheet(sheet(4), 512, 512)).toEqual([]);
    expect(checkSheet(sheet(4), 500, 512).length).toBeGreaterThan(0);
    expect(checkSheet(sheet(8), 512, 512).length).toBeGreaterThan(0); // 8 directions need 16 rows
  });
  it('the sample character is a valid set of sheets', () => {
    const dir = 'public/assets/postavy/poutnik';
    const def = JSON.parse(readFileSync(join(dir, 'postava.json'), 'utf8')) as CharacterDef;
    expect(def.wear.every((n) => n in def.layers)).toBe(true);
    for (const file of Object.values(def.layers)) {
      const s = JSON.parse(readFileSync(join(dir, file), 'utf8')) as LayerSheet;
      const png = readFileSync(join(dir, s.image));
      const w = png.readUInt32BE(16), h = png.readUInt32BE(20); // IHDR
      expect(checkSheet(s, w, h), file).toEqual([]);
    }
    expect(readdirSync(dir).filter((f) => f.endsWith('.png')).length).toBe(Object.keys(def.layers).length);
  });
});
