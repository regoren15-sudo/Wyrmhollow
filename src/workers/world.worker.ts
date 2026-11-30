// Background thread: generates the world once, then paints map chunks on request,
// so the game itself never stutters while new parts of the map appear.
import { BuildingSprites } from '../gfx/buildings';
import { NatureSprites } from '../gfx/nature';
import { ChunkLights, chunkLights, renderChunk } from '../gfx/terrain';
import { generateWorld } from '../world/generator';
import type { World } from '../world/types';

export type ToWorker =
  | { type: 'gen'; seed: number }
  | { type: 'chunk'; cx: number; cy: number; sun: number };

export type FromWorker =
  | { type: 'world'; world: World }
  | { type: 'chunk'; cx: number; cy: number; sun: number; ground: ImageBitmap; over: ImageBitmap; lights: ChunkLights }
  | { type: 'nochunks' };

let world: World | null = null;
let nature: NatureSprites | null = null;
let buildings: BuildingSprites | null = null;
const canPaint = typeof OffscreenCanvas !== 'undefined';
const post = (m: FromWorker, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'gen') {
    world = generateWorld(m.seed);
    post({ type: 'world', world }); // structured clone: we keep our own copy for painting
    if (!canPaint) post({ type: 'nochunks' });
    return;
  }
  if (m.type === 'chunk' && world && canPaint) {
    nature ??= new NatureSprites();
    buildings ??= new BuildingSprites();
    const imgs = renderChunk(world, nature, buildings, m.cx, m.cy, m.sun);
    const toBitmap = (c: HTMLCanvasElement) => (c as unknown as OffscreenCanvas).transferToImageBitmap();
    const ground = toBitmap(imgs.ground), over = toBitmap(imgs.over);
    post({ type: 'chunk', cx: m.cx, cy: m.cy, sun: m.sun, ground, over, lights: chunkLights(world, buildings, m.cx, m.cy) }, [ground, over]);
  }
};
