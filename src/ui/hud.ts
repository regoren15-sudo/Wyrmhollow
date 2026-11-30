import { getLang, setLang, t } from '../i18n';
import { input, Dir } from '../game/input';
import { World } from '../world/types';
import { HeroState } from '../game/WorldScene';

const MINI = 132; // minimap size in CSS px

/** HTML overlay: info panel, minimap, world map, d-pad. */
export class Hud {
  private root: HTMLElement;
  private title!: HTMLElement;
  private region!: HTMLElement;
  private coords!: HTMLElement;
  private mini!: HTMLCanvasElement;
  private mapDlg!: HTMLElement;
  private big!: HTMLCanvasElement;
  private state: HeroState = { x: 0, y: 0, biome: 5 };

  constructor(private world: World, private overview: HTMLCanvasElement) {
    this.root = document.getElementById('hud')!;
    this.build();
  }

  private build(): void {
    this.root.innerHTML = `
      <div class="panel info">
        <div class="row"><span class="title">Wyrmhollow</span><button class="btn small" data-act="lang"></button></div>
        <div class="region"></div>
        <div class="coords"></div>
      </div>
      <canvas class="panel minimap" width="${MINI}" height="${MINI}"></canvas>
      <div class="dpad">
        <button data-dir="up">▲</button><button data-dir="left">◀</button>
        <button data-dir="right">▶</button><button data-dir="down">▼</button>
      </div>
      <div class="hint"></div>
      <div class="overlay hidden">
        <div class="panel dialog">
          <div class="row"><span class="title map-title"></span><button class="btn" data-act="close"></button></div>
          <canvas class="bigmap"></canvas>
          <div class="row"><span class="seed"></span><button class="btn" data-act="new"></button></div>
        </div>
      </div>`;
    const q = <T extends HTMLElement>(s: string) => this.root.querySelector(s) as T;
    this.title = q('.title');
    this.region = q('.region');
    this.coords = q('.coords');
    this.mini = q('.minimap');
    this.mapDlg = q('.overlay');
    this.big = q('.bigmap');

    this.mini.addEventListener('click', () => this.openMap());
    this.root.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) =>
      b.addEventListener('click', () => {
        const act = b.dataset.act;
        if (act === 'lang') { setLang(getLang() === 'cs' ? 'en' : 'cs'); this.texts(); }
        if (act === 'close') this.mapDlg.classList.add('hidden');
        if (act === 'new') {
          const u = new URL(location.href);
          u.searchParams.set('seed', String(Math.floor(Math.random() * 1e9)));
          location.href = u.toString();
        }
      }),
    );
    this.mapDlg.addEventListener('click', (e) => { if (e.target === this.mapDlg) this.mapDlg.classList.add('hidden'); });

    // d-pad: hold to walk
    this.root.querySelectorAll<HTMLButtonElement>('[data-dir]').forEach((b) => {
      const dir = b.dataset.dir as Dir;
      const on = (e: Event) => { e.preventDefault(); input.held = dir; b.classList.add('down'); };
      const off = (e: Event) => { e.preventDefault(); if (input.held === dir) input.held = null; b.classList.remove('down'); };
      b.addEventListener('pointerdown', on);
      b.addEventListener('pointerup', off);
      b.addEventListener('pointerleave', off);
      b.addEventListener('pointercancel', off);
    });
    if (!matchMedia('(pointer: coarse)').matches) this.root.querySelector('.dpad')!.classList.add('hidden');
    window.addEventListener('keydown', (e) => {
      if (e.key === 'm' || e.key === 'M') this.mapDlg.classList.contains('hidden') ? this.openMap() : this.mapDlg.classList.add('hidden');
      if (e.key === 'Escape') this.mapDlg.classList.add('hidden');
    });
    this.texts();
  }

  private texts(): void {
    const s = t();
    this.root.querySelector<HTMLElement>('[data-act=lang]')!.textContent = getLang() === 'cs' ? 'EN' : 'CZ';
    this.root.querySelector<HTMLElement>('[data-act=close]')!.textContent = s.close;
    this.root.querySelector<HTMLElement>('[data-act=new]')!.textContent = s.newWorld;
    this.root.querySelector<HTMLElement>('.map-title')!.textContent = s.worldMap;
    this.root.querySelector<HTMLElement>('.seed')!.textContent = `${s.seed}: ${this.world.seed}`;
    this.root.querySelector<HTMLElement>('.hint')!.textContent = s.hint;
    this.update(this.state);
  }

  update(st: HeroState): void {
    this.state = st;
    this.title.textContent = 'Wyrmhollow';
    this.region.textContent = t().biome[st.biome] ?? '';
    this.coords.textContent = `${st.x}, ${st.y}`;
    this.drawMini();
  }

  /** Minimap: a window of the overview around the hero, 1 tile = 1 px, scaled up 2x. */
  private drawMini(): void {
    const ctx = this.mini.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    const span = MINI / 2;
    const sx = Math.max(0, Math.min(this.world.size - span, this.state.x - span / 2));
    const sy = Math.max(0, Math.min(this.world.size - span, this.state.y - span / 2));
    ctx.drawImage(this.overview, sx, sy, span, span, 0, 0, MINI, MINI);
    const hx = (this.state.x - sx) * 2, hy = (this.state.y - sy) * 2;
    ctx.fillStyle = '#14101c';
    ctx.fillRect(hx - 3, hy - 3, 7, 7);
    ctx.fillStyle = '#ff4a3c';
    ctx.fillRect(hx - 2, hy - 2, 5, 5);
  }

  private openMap(): void {
    this.mapDlg.classList.remove('hidden');
    const avail = Math.min(window.innerWidth - 40, window.innerHeight - 140);
    const scale = Math.max(1, Math.floor((avail * devicePixelRatio) / this.world.size));
    const px = this.world.size * scale;
    this.big.width = this.big.height = px;
    this.big.style.width = this.big.style.height = `${px / devicePixelRatio}px`;
    const ctx = this.big.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.overview, 0, 0, px, px);
    const hx = this.state.x * scale, hy = this.state.y * scale, r = Math.max(4, scale * 3);
    ctx.fillStyle = '#14101c';
    ctx.fillRect(hx - r - 1, hy - r - 1, r * 2 + 3, r * 2 + 3);
    ctx.fillStyle = '#ff4a3c';
    ctx.fillRect(hx - r, hy - r, r * 2 + 1, r * 2 + 1);
  }
}
