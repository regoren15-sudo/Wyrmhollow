import Phaser from 'phaser';
import './style.css';
import { initLang, t } from './i18n';
import { WorldScene } from './game/WorldScene';
import { Hud } from './ui/hud';
import { renderOverview } from './gfx/terrain';
import { generateWorld } from './world/generator';
import { seedFromString } from './world/rng';

async function boot(): Promise<void> {
  const params = new URLSearchParams(location.search);
  initLang(params.get('lang'));
  const loading = document.getElementById('loading')!;
  loading.textContent = t().loading;

  try { await document.fonts.load('16px Pixelify'); } catch { /* fall back to default font */ }
  await new Promise((r) => setTimeout(r, 30)); // let the loading text paint

  const seedParam = params.get('seed');
  const seed = seedParam ? seedFromString(seedParam) : Math.floor(Math.random() * 1e9);
  if (!seedParam) {
    const u = new URL(location.href);
    u.searchParams.set('seed', String(seed));
    history.replaceState(null, '', u);
  }
  const world = generateWorld(seed);
  // debug: ?at=x,y starts the hero elsewhere (handy for testing biomes)
  const at = params.get('at')?.split(',').map(Number);
  if (at && at.length === 2 && at.every(Number.isFinite)) world.start = { x: at[0], y: at[1] };
  const hud = new Hud(world, renderOverview(world));

  new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    pixelArt: true,
    backgroundColor: '#1c1826',
    scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
    scene: [],
    callbacks: {
      postBoot: (game) => {
        game.scene.add('world', WorldScene, true, { world, onMove: (s: Parameters<Hud['update']>[0]) => hud.update(s) });
        loading.remove();
      },
    },
  });
}

boot();
