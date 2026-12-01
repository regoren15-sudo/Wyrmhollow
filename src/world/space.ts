/**
 * World space: where things are, independent of how big a tile is drawn.
 *
 * - Positions are continuous, in tiles: { x: 12.5, y: 40.5 } is the middle of tile (12, 40). A
 *   character's position is the point under its feet. Tiles are derived from positions, never the
 *   other way round, so movement need not stop on tile centres or keep to eight directions.
 * - UNITS logical units make one tile. 3D models, fine offsets and other sub-tile measures use them;
 *   they are a property of the world, not of the screen. The renderer decides how many screen
 *   pixels a unit gets (gfx: ART), so the art can gain resolution without the world changing.
 * - Bodies: a character occupies a small square (half-size r, in tiles) round its feet. It may stand
 *   where every tile under that square is walkable and reachable from the tile under its feet on the
 *   same level, or by stairs; it may only pass from one tile to the next where a step is allowed.
 *   These are the same rules as tile-by-tile walking (canStep), so both kinds of movement agree.
 *
 * Pure code: no Phaser, no DOM (shared with a future server).
 */
import { World, canStep, inBounds, isWalkable } from './types';

/** Logical units per tile (the world's own scale; 3D models are built in these units). */
export const UNITS = 16;

/** A position in the world, in tiles (fractions allowed). */
export interface WPos { x: number; y: number }

export const tileOf = (p: WPos) => ({ x: Math.floor(p.x), y: Math.floor(p.y) });
export const tileCentre = (t: { x: number; y: number }): WPos => ({ x: t.x + 0.5, y: t.y + 0.5 });
export const dist = (a: WPos, b: WPos) => Math.hypot(a.x - b.x, a.y - b.y);

/** Half-size of a person's footprint (tiles): narrow enough to pass between two trees. */
export const PERSON = 0.28;
/** Half-size of a small animal's footprint. */
export const CRITTER = 0.18;

/** Can a body of half-size r stand with its feet at p? */
export function canStand(w: World, p: WPos, r: number): boolean {
  const c = tileOf(p);
  if (!isWalkable(w, c.x, c.y)) return false;
  const x0 = Math.floor(p.x - r), x1 = Math.floor(p.x + r - 1e-9), y0 = Math.floor(p.y - r), y1 = Math.floor(p.y + r - 1e-9);
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      if (x === c.x && y === c.y) continue;
      if (!inBounds(w, x, y) || !isWalkable(w, x, y)) return false;
      // the square may only overlap a neighbour it could step onto (no hanging over a cliff edge)
      if (Math.abs(x - c.x) + Math.abs(y - c.y) === 1 ? !canStep(w, c.x, c.y, x, y) : !(canStep(w, c.x, c.y, x, c.y) && canStep(w, x, c.y, x, y))) return false;
    }
  return true;
}

/**
 * Move a body from p by (dx, dy) tiles, sliding along whatever stops it (walls, fences, cliffs):
 * each axis is tried on its own, in short sub-steps, so it never tunnels through a thin obstacle.
 * Returns the new position (equal to p when fully blocked).
 */
export function moveBody(w: World, p: WPos, dx: number, dy: number, r: number): WPos {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 0.2));
  let x = p.x, y = p.y;
  const sx = dx / steps, sy = dy / steps;
  for (let k = 0; k < steps; k++) {
    if (sx && passes(w, { x, y }, { x: x + sx, y }, r)) x += sx;
    if (sy && passes(w, { x, y }, { x, y: y + sy }, r)) y += sy;
  }
  return { x, y };
}

/** One short straight move: the new spot must hold the body, and a change of tile must be a legal step. */
function passes(w: World, a: WPos, b: WPos, r: number): boolean {
  const ta = tileOf(a), tb = tileOf(b);
  if ((ta.x !== tb.x || ta.y !== tb.y) && !canStep(w, ta.x, ta.y, tb.x, tb.y)) return false;
  return canStand(w, b, r);
}

/** Nearest spot to p where a body of half-size r can stand (searching outwards), or null. */
export function nearestStand(w: World, p: WPos, r: number, maxTiles = 6): WPos | null {
  if (canStand(w, p, r)) return p;
  const t = tileOf(p);
  for (let d = 1; d <= maxTiles; d++)
    for (let y = t.y - d; y <= t.y + d; y++)
      for (let x = t.x - d; x <= t.x + d; x++) {
        if (Math.max(Math.abs(x - t.x), Math.abs(y - t.y)) !== d) continue;
        const c = tileCentre({ x, y });
        if (canStand(w, c, r)) return c;
      }
  return null;
}
