/**
 * The world editor (developer tool): `npx vite`, then open /nastroje/editor.html.
 * It edits the working map (mapa/pracovni) through the development server and is not part of the
 * built game.
 */
import Phaser from 'phaser';
import { ed, initLang } from '../i18n';
import { WorldScene } from '../game/WorldScene';
import { WorldStream, fetchSource } from '../world/store/stream';
import type { FromWorker, ToWorker } from '../workers/world.worker';
import type { World } from '../world/types';
import { Editor } from './Editor';
import { EditorScene } from './EditorScene';
import { EditorUI } from './ui';
import './editor.css';

const API = '/__editor';

function painterFor(world: World): Promise<Worker | null> {
  return new Promise((resolve) => {
    try {
      const w = new Worker(new URL('../workers/world.worker.ts', import.meta.url), { type: 'module' });
      const on = (e: MessageEvent<FromWorker>) => {
        if (e.data.type === 'opened') { w.removeEventListener('message', on); resolve(w); }
        if (e.data.type === 'nochunks') { w.terminate(); resolve(null); }
      };
      w.addEventListener('message', on);
      w.onerror = () => resolve(null);
      w.postMessage({ type: 'adopt', world } satisfies ToWorker);
    } catch { resolve(null); }
  });
}

async function boot(): Promise<void> {
  initLang(new URLSearchParams(location.search).get('lang'));
  const E = ed();
  document.title = `Wyrmhollow · ${E.title}`;
  const loading = document.getElementById('loading')!;
  loading.textContent = E.loading;
  let stream: WorldStream;
  try {
    stream = await WorldStream.open(fetchSource(`${location.origin}${API}/map/`));
  } catch (err) {
    loading.textContent = `${E.noServer} (${err})`;
    return;
  }
  // the editor keeps the whole map in memory (searching, checks, the overview, saving)
  const { cols } = stream.manifest.bounds;
  let done = 0;
  const all: Promise<void>[] = [];
  for (let cy = 0; cy < cols; cy++) for (let cx = 0; cx < cols; cx++)
    all.push(stream.ensureChunk(cx, cy).then(() => { loading.textContent = `${E.loadingChunks} ${++done} / ${cols * cols}`; }));
  await Promise.all(all);
  const world = stream.world;
  delete world.loaded; // everything is here now
  const editor = new Editor(world, stream.manifest, API);
  const painter = await painterFor(world);
  const start = world.start;
  loading.remove();

  const scene = new EditorScene();
  const game = new Phaser.Game({
    type: new URLSearchParams(location.search).has('canvas') ? Phaser.CANVAS : Phaser.AUTO,
    parent: 'stage',
    pixelArt: true,
    roundPixels: true,
    backgroundColor: '#1c1826',
    scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' },
    scene: [],
    callbacks: { postBoot: (g) => { g.scene.add('editor', scene, true, { editor, painter, start }); } },
  });
  await new Promise<void>((r) => game.events.once('ready', () => r()));
  await new Promise<void>((r) => { const tick = () => (scene.sys?.settings.active ? r() : requestAnimationFrame(tick)); tick(); });

  const ui = new EditorUI(editor, scene, () => play());
  (window as unknown as { __editor: unknown }).__editor = { editor, scene, ui };

  /** Play the edited world right here (Esc returns). Runs as a separate game, like the real one. */
  async function play(): Promise<void> {
    if (document.getElementById('play')) return;
    const cam = scene.cameras.main;
    const at = scene.walkableNear(Math.floor(cam.midPoint.x / 16), Math.floor(cam.midPoint.y / 16));
    if (!at) { editor.status(E.noWalk, true); return; }
    if (editor.preview) editor.confirmPreview();
    const box = document.createElement('div');
    box.id = 'play';
    box.append(Object.assign(document.createElement('div'), { className: 'playhint', textContent: E.playHint }));
    document.body.append(box);
    game.loop.sleep();
    const p = await painterFor(world);
    const view = { ...world, start: at };
    const g = new Phaser.Game({
      type: Phaser.AUTO, parent: box, pixelArt: true, roundPixels: true, backgroundColor: '#1c1826',
      scale: { mode: Phaser.Scale.RESIZE, width: '100%', height: '100%' }, scene: [],
      callbacks: {
        postBoot: (pg) => pg.scene.add('world', WorldScene, true, {
          world: view, painter: p, onMove: () => {}, onClock: () => {},
          onExit: (tile: { x: number; y: number }) => {
            g.destroy(true);
            p?.terminate();
            box.remove();
            game.loop.wake();
            scene.focus(tile.x, tile.y);
            ui.refresh();
          },
        }),
      },
    });
  }
}

boot();
