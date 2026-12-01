/**
 * How the world is drawn: the one place where world positions turn into screen (art) pixels.
 *
 * The world is measured in tiles and logical units (world/space: UNITS per tile); it never knows
 * how big anything is drawn. ART is how many art pixels one logical unit gets: 1 draws a tile as
 * 16×16 (the game today), 2 draws it as 32×32 with twice the detail. Game code converts positions
 * with toPx / fromPx only, so a change of ART needs no change of game logic.
 */
import { UNITS, WPos } from '../world/space';

/** Art pixels per logical unit. */
export let ART = 1;
export function setArt(a: number): void { ART = a; }

/** Art pixels per tile. */
export const tilePx = () => UNITS * ART;
/** World tiles → art pixels (positions or lengths). */
export const toPx = (t: number) => t * UNITS * ART;
/** Art pixels → world tiles. */
export const fromPx = (px: number) => px / (UNITS * ART);
/** A world position in art pixels. */
export const posPx = (p: WPos) => ({ x: toPx(p.x), y: toPx(p.y) });
