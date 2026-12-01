/**
 * Image sprites for characters, animals and monsters: animated spritesheets drawn outside the code
 * (by hand, in any pixel-art tool) and layered at run time, e.g. body + boots + armour + helmet +
 * sword + shield. The renderer never needs to change for new art: drop in a PNG with its JSON.
 *
 * A layer is one PNG sheet plus a manifest (LayerSheet). Frames are laid out in rows: every
 * animation takes one row per direction (in DIRS order of its direction set) with its frames left to
 * right. All layers of one character share frame size, anchor, animations and directions, so their
 * frames line up and play together.
 *
 * Pure data and maths (no Phaser): used by the game, the tools and tests.
 */

/** Directions, clockwise from facing the viewer. 8-way sheets use all, 4-way sheets every other one. */
export const DIRS8 = ['s', 'sw', 'w', 'nw', 'n', 'ne', 'e', 'se'] as const;
export const DIRS4 = ['s', 'w', 'n', 'e'] as const;
export type Dir = (typeof DIRS8)[number];

export interface AnimDef {
  /** First row of this animation in the sheet. */
  row: number;
  frames: number;
  fps: number;
  loop?: boolean;
}

export interface LayerSheet {
  format: 1;
  /** Image file, relative to the manifest. */
  image: string;
  /** Frame size in art pixels (default animation frame: 64×64; bigger frames allowed). */
  frame: [number, number];
  /** The point of the frame that stands on the ground (the feet), in pixels from the top-left. */
  anchor: [number, number];
  /** 8: all directions drawn; 4: s, w, n, e; 'mirror-e': the east-facing frames are the west ones flipped. */
  dirs: 8 | 4 | 'mirror-e';
  animations: Record<string, AnimDef>;
  /** Slot this layer fills (body, feet, torso, head, back, main-hand, off-hand...). */
  slot: string;
  /** Drawing order per direction (higher in front); `default` for directions not listed. */
  z: Partial<Record<Dir | 'default', number>>;
}

/** A character: which layers it wears, in which art scale its sheets are drawn. */
export interface CharacterDef {
  format: 1;
  name: string;
  /** Art pixels per logical unit the sheets are drawn for (2: 32 px tiles). */
  art: number;
  /** Size of the figure itself inside the frame (w, h), for reference. */
  figure: [number, number];
  /** All layers available, by name → manifest file. */
  layers: Record<string, string>;
  /** Layers worn by default. */
  wear: string[];
}

/** The directions a sheet has rows for (mirrored sheets have rows for s, w, n only). */
export function sheetDirs(s: LayerSheet): readonly Dir[] {
  return s.dirs === 8 ? DIRS8 : s.dirs === 4 ? DIRS4 : (['s', 'w', 'n'] as const);
}

/** The direction a movement (dx, dy, screen y down) faces, in 8 directions. */
export function dirOf(dx: number, dy: number): Dir {
  const a = Math.atan2(dx, dy); // 0 = facing down the screen (south, towards the viewer)
  const k = Math.round(a / (Math.PI / 4));
  return (['s', 'se', 'e', 'ne', 'n', 'nw', 'w', 'sw'] as const)[((k % 8) + 8) % 8];
}

/** The nearest direction a sheet actually has, and whether to flip it horizontally. */
export function resolveDir(s: LayerSheet, d: Dir): { dir: Dir; flip: boolean } {
  if (s.dirs === 8) return { dir: d, flip: false };
  // fold diagonals to the side they lean to (walking diagonally shows the side view)
  const four: Record<Dir, Dir> = { s: 's', n: 'n', w: 'w', e: 'e', sw: 'w', nw: 'w', se: 'e', ne: 'e' };
  const f = four[d];
  if (s.dirs === 'mirror-e' && f === 'e') return { dir: 'w', flip: true };
  return { dir: f, flip: false };
}

/** Index of a frame in the sheet (row-major), for an animation, direction and frame number. */
export function frameIndex(s: LayerSheet, cols: number, anim: string, d: Dir, frame: number): number {
  const a = s.animations[anim] ?? Object.values(s.animations)[0];
  const row = a.row + Math.max(0, sheetDirs(s).indexOf(resolveDir(s, d).dir));
  return row * cols + (frame % a.frames);
}

/** Drawing order of a layer facing a direction. */
export function layerZ(s: LayerSheet, d: Dir): number {
  const r = resolveDir(s, d).dir;
  return s.z[d] ?? s.z[r] ?? s.z.default ?? 0;
}

/** Check a manifest; returns the problems (empty when fine). */
export function checkSheet(s: LayerSheet, imageW: number, imageH: number): string[] {
  const out: string[] = [];
  if (s.format !== 1) out.push('unknown format');
  const [fw, fh] = s.frame;
  if (imageW % fw || imageH % fh) out.push(`image ${imageW}×${imageH} is not a whole number of ${fw}×${fh} frames`);
  const cols = Math.floor(imageW / fw), rows = Math.floor(imageH / fh), n = sheetDirs(s).length;
  for (const [k, a] of Object.entries(s.animations)) {
    if (a.frames > cols) out.push(`${k}: ${a.frames} frames but only ${cols} columns`);
    if (a.row + n > rows) out.push(`${k}: rows ${a.row}..${a.row + n - 1} beyond the image`);
  }
  if (s.anchor[0] < 0 || s.anchor[1] < 0 || s.anchor[0] > fw || s.anchor[1] > fh) out.push('anchor outside the frame');
  return out;
}
