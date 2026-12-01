import Phaser from 'phaser';
import './style.css';
import { initLang, t } from './i18n';
import { WorldScene } from './game/WorldScene';
import { Hud } from './ui/hud';
import { invalidateWorldIndexes, renderOverview } from './gfx/terrain';
import { generateWorld } from './world/generator';
import { WorldStream, fetchSource } from './world/store/stream';
import { seedFromString } from './world/rng';
import type { World } from './world/types';
import type { FromWorker, ToWorker } from './workers/world.worker';

async function boot(): Promise<void> {
  const params = new URLSearchParams(location.search);
  initLang(params.get('lang'));
  const loading = document.getElementById('loading')!;
  loading.textContent = t().loading;
  let dots = 0;
  const spin = setInterval(() => { dots = (dots + 1) % 4; loading.textContent = t().loading.replace('…', '') + '.'.repeat(dots); }, 350);

  try { await document.fonts.load('16px Pixelify'); } catch { /* fall back to default font */ }
  await new Promise((r) => setTimeout(r, 30)); // let the loading text paint

  // The game plays the saved, permanent world (public/world, made with `npm run bake` and later the
  // editor). ?seed=N still generates a fresh world in memory: a developer tool, not the game.
  const seedParam = params.get('seed');
  let painter: Worker | null = null;
  let world: World;
  let stream: WorldStream | null = null;
  let overview: HTMLCanvasElement | null = null;
  if (seedParam) {
    const seed = seedFromString(seedParam);
    world = await generated(seed, (w) => { painter = w; }, () => { painter = null; });
  } else {
    const base = new URL('world/', location.href).href;
    try {
      stream = await WorldStream.open(fetchSource(base));
    } catch (err) {
      clearInterval(spin);
      loading.textContent = t().mapError;
      console.error(err);
      return;
    }
    const s = stream;
    world = s.world;
    s.onLoad.push(() => invalidateWorldIndexes(s.world));
    const [, worker, ov] = await Promise.all([
      // the hero's surroundings are in memory before the game starts
      s.ensureRect(world.start.x - 80, world.start.y - 80, world.start.x + 80, world.start.y + 80),
      openPainter(base),
      loadImage(new URL('overview.png', base).href),
    ]);
    // ?mainpaint: paint on the main thread (tests the path used when a browser has no OffscreenCanvas)
    if (params.has('mainpaint')) worker?.terminate();
    painter = params.has('mainpaint') ? null : worker;
    overview = ov;
  }
  // debug: ?at=x,y starts the hero elsewhere (handy for testing biomes)
  const at = params.get('at')?.split(',').map(Number);
  if (at && at.length === 2 && at.every(Number.isFinite)) {
    world.start = { x: at[0], y: at[1] };
    await stream?.ensureRect(at[0] - 80, at[1] - 80, at[0] + 80, at[1] + 80).catch(() => {});
  }
  const hud = new Hud(world, overview ?? renderOverview(world));

  // Pixel-perfect canvas: one canvas pixel is exactly k screen pixels (k a whole number), so the
  // browser never resamples the picture. Dense phone screens (dpr > 2) draw at half the device
  // resolution and let CSS double it with nearest-neighbour scaling: just as sharp, far fewer pixels.
  const canvasSize = () => {
    const dpr = window.devicePixelRatio || 1;
    const k = dpr > 2.2 ? 2 : 1;
    return { w: Math.max(1, Math.floor((window.innerWidth * dpr) / k)), h: Math.max(1, Math.floor((window.innerHeight * dpr) / k)), zoom: k / dpr };
  };
  const cs = canvasSize();
  const game = new Phaser.Game({
    // ?canvas forces the Canvas 2D renderer (the fallback for browsers without WebGL)
    type: params.has('canvas') ? Phaser.CANVAS : Phaser.AUTO,
    parent: 'game',
    pixelArt: true,
    roundPixels: true,
    backgroundColor: '#1c1826',
    scale: { mode: Phaser.Scale.NONE, width: cs.w, height: cs.h, zoom: cs.zoom },
    scene: [],
    callbacks: {
      postBoot: (game) => {
        game.scene.add('world', WorldScene, true, {
          world, painter, stream,
          onMove: (s: Parameters<Hud['update']>[0]) => hud.update(s),
          onReady: () => { clearInterval(spin); loading.remove(); },
          onClock: (c: Parameters<Hud['setClock']>[0]) => hud.setClock(c),
        });
      },
    },
  });
  const fit = () => {
    const c = canvasSize();
    game.scale.resize(c.w, c.h);
    game.scale.setZoom(c.zoom);
  };
  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', () => setTimeout(fit, 200));
}

/** Generate a world from a seed in the background thread (developer mode, ?seed=). */
function generated(seed: number, gotPainter: (w: Worker) => void, noPainter: () => void): Promise<World> {
  return new Promise<World>((resolve) => {
    try {
      const worker = new Worker(new URL('./workers/world.worker.ts', import.meta.url), { type: 'module' });
      worker.addEventListener('message', (e: MessageEvent<FromWorker>) => {
        if (e.data.type === 'world') { gotPainter(worker); resolve(e.data.world); }
        if (e.data.type === 'nochunks') noPainter(); // no OffscreenCanvas: paint on the main thread
      });
      worker.onerror = () => { noPainter(); resolve(generateWorld(seed)); };
      worker.postMessage({ type: 'gen', seed } satisfies ToWorker);
    } catch {
      resolve(generateWorld(seed));
    }
  });
}

/** A background thread that streams the same saved map and paints chunks; null = paint here. */
function openPainter(base: string): Promise<Worker | null> {
  return new Promise((resolve) => {
    try {
      const worker = new Worker(new URL('./workers/world.worker.ts', import.meta.url), { type: 'module' });
      worker.addEventListener('message', (e: MessageEvent<FromWorker>) => {
        if (e.data.type === 'opened') resolve(worker);
        if (e.data.type === 'nochunks' || e.data.type === 'failed') { worker.terminate(); resolve(null); }
      });
      worker.onerror = () => resolve(null);
      worker.postMessage({ type: 'open', base } satisfies ToWorker);
    } catch {
      resolve(null);
    }
  });
}

function loadImage(src: string): Promise<HTMLCanvasElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      c.getContext('2d')!.drawImage(img, 0, 0);
      resolve(c);
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

boot();
