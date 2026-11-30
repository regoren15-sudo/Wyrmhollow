// Generates the world off the main thread so the page stays responsive while it loads.
import { generateWorld } from './generator';

self.onmessage = (e: MessageEvent<{ seed: number }>) => {
  const w = generateWorld(e.data.seed);
  const buffers = [w.biome, w.deco, w.elevation, w.level, w.ramp, w.paving, w.solid].map((a) => a.buffer as ArrayBuffer);
  (self as unknown as Worker).postMessage(w, buffers);
};
