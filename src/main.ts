import Phaser from 'phaser';
import './style.css';
import { initLang, t } from './i18n';
import { WorldScene } from './game/WorldScene';
import { Hud } from './ui/hud';
import { renderOverview } from './gfx/terrain';
import { generateWorld } from './world/generator';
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

  const seedParam = params.get('seed');
  const seed = seedParam ? seedFromString(seedParam) : Math.floor(Math.random() * 1e9);
  if (!seedParam) {
    const u = new URL(location.href);
    u.searchParams.set('seed', String(seed));
    history.replaceState(null, '', u);
  }
  // the world is generated (and later painted) in a background thread
  let painter: Worker | null = null;
  const world = await new Promise<World>((resolve) => {
    try {
      const worker = new Worker(new URL('./workers/world.worker.ts', import.meta.url), { type: 'module' });
      const onMsg = (e: MessageEvent<FromWorker>) => {
        if (e.data.type === 'world') { painter = worker; resolve(e.data.world); }
        if (e.data.type === 'nochunks') painter = null; // no OffscreenCanvas: paint on the main thread
      };
      worker.addEventListener('message', onMsg);
      worker.onerror = () => { painter = null; resolve(generateWorld(seed)); };
      worker.postMessage({ type: 'gen', seed } satisfies ToWorker);
    } catch {
      resolve(generateWorld(seed));
    }
  });
  // debug: ?at=x,y starts the hero elsewhere (handy for testing biomes)
  const at = params.get('at')?.split(',').map(Number);
  if (at && at.length === 2 && at.every(Number.isFinite)) world.start = { x: at[0], y: at[1] };
  const hud = new Hud(world, renderOverview(world));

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
          world, painter,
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

boot();
