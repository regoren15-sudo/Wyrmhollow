// Background thread: generates the world once, then paints map chunks on request,
// so the game itself never stutters while new parts of the map appear.
import { BuildingSprites } from '../gfx/buildings';
import { NatureSprites } from '../gfx/nature';
import { CHUNK, ChunkLights, chunkLights, invalidateWorldIndexes, renderChunk } from '../gfx/terrain';
import { generateWorld } from '../world/generator';
import { WorldStream, fetchSource } from '../world/store/stream';
import type { World } from '../world/types';

export type ToWorker =
  | { type: 'gen'; seed: number }
  /** Paint from the saved map at `base` (it streams in here independently of the main thread). */
  | { type: 'open'; base: string }
  /** Paint this world (the editor's working copy; sent again after edits). */
  | { type: 'adopt'; world: World }
  /** Where the hero is heading: load the map data there before it is needed. */
  | { type: 'near'; x: number; y: number; r: number }
  | { type: 'chunk'; cx: number; cy: number; sun: number };

export type FromWorker =
  | { type: 'world'; world: World }
  | { type: 'opened' }
  | { type: 'chunkfail'; cx: number; cy: number }
  | { type: 'failed'; message: string }
  | { type: 'chunk'; cx: number; cy: number; sun: number; ground: ImageBitmap; over: ImageBitmap; lights: ChunkLights }
  | { type: 'nochunks' };

let world: World | null = null;
let stream: WorldStream | null = null;
/** Tiles of map data needed around a render chunk: buildings and posts reach into neighbours. */
const MARGIN = 24;
let nature: NatureSprites | null = null;
let buildings: BuildingSprites | null = null;
const canPaint = typeof OffscreenCanvas !== 'undefined';
const post = (m: FromWorker, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'near') { stream?.want(m.x, m.y, m.r); return; }
  if (m.type === 'adopt') {
    world = m.world;
    stream = null;
    invalidateWorldIndexes(world);
    post(canPaint ? { type: 'opened' } : { type: 'nochunks' });
    return;
  }
  if (m.type === 'open') {
    try {
      stream = await WorldStream.open(fetchSource(m.base));
      world = stream.world;
      stream.onLoad.push(() => invalidateWorldIndexes(stream!.world));
      post(canPaint ? { type: 'opened' } : { type: 'nochunks' });
    } catch (err) {
      post({ type: 'failed', message: String(err) });
    }
    return;
  }
  if (m.type === 'gen') {
    world = generateWorld(m.seed);
    post({ type: 'world', world }); // structured clone: we keep our own copy for painting
    if (!canPaint) post({ type: 'nochunks' });
    return;
  }
  if (m.type === 'chunk' && world && canPaint) {
    // saved map: wait for the data under (and around) this chunk before painting it
    if (stream) {
      try {
        await stream.ensureRect(m.cx * CHUNK - MARGIN, m.cy * CHUNK - MARGIN, (m.cx + 1) * CHUNK + MARGIN, (m.cy + 1) * CHUNK + MARGIN);
      } catch (err) {
        console.error('Wyrmhollow: map data for a chunk failed to load', err);
        post({ type: 'chunkfail', cx: m.cx, cy: m.cy });
        return;
      }
    }
    nature ??= new NatureSprites();
    buildings ??= new BuildingSprites();
    const imgs = renderChunk(world, nature, buildings, m.cx, m.cy, m.sun);
    const toBitmap = (c: HTMLCanvasElement) => (c as unknown as OffscreenCanvas).transferToImageBitmap();
    const ground = toBitmap(imgs.ground), over = toBitmap(imgs.over);
    post({ type: 'chunk', cx: m.cx, cy: m.cy, sun: m.sun, ground, over, lights: chunkLights(world, buildings, m.cx, m.cy) }, [ground, over]);
  }
};
