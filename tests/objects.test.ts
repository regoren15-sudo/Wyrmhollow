import { describe, expect, it } from 'vitest';
import { OBJECTS, nearestUsable, pickFor, usableVerb } from '../src/world/objects';

describe('usable objects', () => {
  const objs = [
    { uid: 'a', kind: 'anvil', x: 10, y: 10 },
    { uid: 'b', kind: 'barrel', x: 11, y: 10 },
    { uid: 'c', kind: 'nothing-known', x: 10.2, y: 10 },
  ];

  it('finds the nearest thing within reach and ignores unknown kinds', () => {
    expect(nearestUsable(objs, 10.1, 10.4)?.obj.uid).toBe('a');
    expect(nearestUsable(objs, 11.2, 10.5)?.obj.uid).toBe('b');
    expect(nearestUsable(objs, 20, 20)).toBeNull();
  });

  it('offers only verbs the user can do with what they carry', () => {
    expect(usableVerb(OBJECTS.grindstone, [])).toBe('look');
    expect(usableVerb(OBJECTS.grindstone, ['sword'])).toBe('sharpen');
    expect(usableVerb(OBJECTS.bench, [])).toBe('sit');
  });

  it('picks flavour deterministically per uid', () => {
    expect(pickFor('grave-1', 5)).toBe(pickFor('grave-1', 5));
    expect(pickFor('x', 1)).toBe(0);
  });
});
