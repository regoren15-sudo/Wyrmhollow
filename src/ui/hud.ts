import { getLang, poiTitle, setLang, t } from '../i18n';
import { POI_ORDER, poiIcon } from '../gfx/icons';
import { input, Dir } from '../game/input';
import { Poi, Trade, World, doorOf, regionAt } from '../world/types';
import { HeroState } from '../game/WorldScene';

const MINI = 132; // minimap size in CSS px

/** HTML overlay: info panel, minimap, world map, d-pad. */
export class Hud {
  private root: HTMLElement;
  private title!: HTMLElement;
  private region!: HTMLElement;
  private coords!: HTMLElement;
  private clockEl!: HTMLElement;
  private lastClock: { day: number; hh: string; mm: string; isNight: boolean } | null = null;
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
        <div class="clock"></div>
      </div>
      <canvas class="panel minimap" width="${MINI}" height="${MINI}"></canvas>
      <div class="dpad">
        <button data-dir="up">▲</button><button data-dir="left">◀</button>
        <button data-dir="right">▶</button><button data-dir="down">▼</button>
      </div>
      <button class="btn runbtn" data-act="run"></button>
      <div class="hint"></div>
      <div class="overlay hidden">
        <div class="panel dialog">
          <div class="row"><span class="title map-title"></span><button class="btn" data-act="close"></button></div>
          <canvas class="bigmap"></canvas>
          <div class="legend"></div>
          <div class="row"><span class="seed"></span><button class="btn" data-act="new"></button></div>
        </div>
      </div>`;
    const q = <T extends HTMLElement>(s: string) => this.root.querySelector(s) as T;
    this.title = q('.title');
    this.region = q('.region');
    this.coords = q('.coords');
    this.clockEl = q('.clock');
    this.mini = q('.minimap');
    this.mapDlg = q('.overlay');
    this.big = q('.bigmap');

    this.mini.addEventListener('click', () => this.openMap());
    this.root.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) =>
      b.addEventListener('click', () => {
        const act = b.dataset.act;
        if (act === 'lang') { setLang(getLang() === 'cs' ? 'en' : 'cs'); this.texts(); }
        if (act === 'close') this.mapDlg.classList.add('hidden');
        if (act === 'run') { input.run = !input.run; b.classList.toggle('on', input.run); }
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
    if (!matchMedia('(pointer: coarse)').matches) { this.root.querySelector('.dpad')!.classList.add('hidden'); this.root.querySelector('.runbtn')!.classList.add('hidden'); }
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
    this.root.querySelector<HTMLElement>('[data-act=run]')!.textContent = s.run;
    this.root.querySelector<HTMLElement>('[data-act=new]')!.textContent = s.newWorld;
    this.root.querySelector<HTMLElement>('.map-title')!.textContent = s.worldMap;
    this.root.querySelector<HTMLElement>('.seed')!.textContent = `${s.seed}: ${this.world.seed}`;
    this.root.querySelector<HTMLElement>('.hint')!.textContent = s.hint;
    const legend = this.root.querySelector<HTMLElement>('.legend')!;
    legend.innerHTML = '';
    const present = new Set(this.world.pois.map((p) => p.kind));
    for (const k of POI_ORDER) {
      if (!present.has(k)) continue;
      const item = document.createElement('span');
      const icon = poiIcon(k);
      const c = document.createElement('canvas');
      c.width = icon.width; c.height = icon.height;
      c.getContext('2d')!.drawImage(icon, 0, 0);
      c.style.width = `${icon.width * 2}px`; c.style.height = `${icon.height * 2}px`;
      item.append(c, document.createTextNode(s.poi[k]));
      legend.append(item);
    }
    if (!this.mapDlg.classList.contains('hidden')) this.openMap();
    if (this.lastClock) this.setClock(this.lastClock);
    this.update(this.state);
  }

  setClock(c: { day: number; hh: string; mm: string; isNight: boolean }): void {
    this.lastClock = c;
    this.clockEl.textContent = `${c.isNight ? '☾' : '☀'} ${t().day} ${c.day} · ${c.hh}:${c.mm}`;
  }

  /** The place the hero is currently in, if any. */
  private currentPoi(): Poi | null {
    let best: Poi | null = null, bd = Infinity;
    for (const p of this.world.pois) {
      const d = Math.hypot(p.x - this.state.x, p.y - this.state.y);
      if (d <= p.radius && d < bd) { bd = d; best = p; }
    }
    return best;
  }

  private shopDoors: { x: number; y: number; trade: Trade }[] | null = null;
  private shopCount = -1;
  /** The business whose door the hero is standing at, if any. */
  private shopHere(x: number, y: number): Trade | null {
    // (rebuilt when more of the saved map has streamed in)
    if (!this.shopDoors || this.shopCount !== this.world.structures.length) {
      this.shopCount = this.world.structures.length;
      const def: Partial<Record<string, Trade>> = { shop: 'general', smithy: 'smith', inn: 'tavern', chapel: 'temple', stable: 'stable' };
      this.shopDoors = [];
      for (const st of this.world.structures) {
        const trade = st.trade ?? def[st.kind];
        if (!trade || st.ruined) continue;
        this.shopDoors.push({ ...doorOf(st), trade });
      }
    }
    for (const d of this.shopDoors) if (Math.abs(d.x - x) + Math.abs(d.y - y) <= 1) return d.trade;
    return null;
  }

  update(st: HeroState): void {
    this.state = st;
    this.title.textContent = 'Wyrmhollow';
    const poi = this.currentPoi();
    const biome = t().biome[st.biome] ?? '';
    if (poi) {
      this.region.textContent = poiTitle(poi);
      const what = poi.trait && poi.kind !== 'capital' ? t().trait[poi.trait] : t().poi[poi.kind];
      const shop = this.shopHere(st.x, st.y);
      this.coords.textContent = shop ? `${t().near}: ${t().trade[shop]}` : `${what} · ${biome}`;
    } else {
      this.region.textContent = biome;
      const reg = regionAt(this.world, st.x, st.y);
      this.coords.textContent = reg ? `${reg.name} · ${t().regionKind[reg.kind]}` : `${st.x}, ${st.y}`;
    }
    this.region.classList.toggle('place', !!poi);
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
    for (const p of this.world.pois) {
      const x = (p.x - sx) * 2, y = (p.y - sy) * 2;
      if (x < -8 || y < -8 || x > MINI + 8 || y > MINI + 8) continue;
      const icon = poiIcon(p.kind);
      ctx.drawImage(icon, Math.round(x - icon.width / 2), Math.round(y - icon.height / 2));
    }
    const hx = (this.state.x - sx) * 2, hy = (this.state.y - sy) * 2;
    ctx.fillStyle = '#14101c';
    ctx.fillRect(hx - 3, hy - 3, 7, 7);
    ctx.fillStyle = '#ff4a3c';
    ctx.fillRect(hx - 2, hy - 2, 5, 5);
  }

  private openMap(): void {
    this.mapDlg.classList.remove('hidden');
    const dpr = devicePixelRatio || 1;
    const avail = Math.max(200, Math.min(window.innerWidth - 48, window.innerHeight - 230));
    const px = Math.floor(avail * dpr);
    const scale = px / this.world.size;
    this.big.width = this.big.height = px;
    this.big.style.width = this.big.style.height = `${px / dpr}px`;
    const ctx = this.big.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.overview, 0, 0, px, px);

    const iconScale = Math.max(2, Math.round(dpr * 1.5));
    const big = (k: Poi['kind']) => k === 'capital' || k === 'village' || k === 'port' || k === 'castle' || k === 'darktower';
    // region names: big, faint, under everything else
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const regBoxes: [number, number, number, number][] = [];
    for (const reg of [...(this.world.regions ?? [])].sort((a, b) => b.area - a.area)) {
      if (reg.area < 2500) continue;
      const x = reg.x * scale, y = reg.y * scale;
      ctx.font = `italic ${Math.round(13 * dpr)}px Pixelify, serif`;
      const hw = ctx.measureText(reg.name.toUpperCase()).width / 2 + 4 * dpr;
      const box: [number, number, number, number] = [x - hw, y - 9 * dpr, x + hw, y + 20 * dpr];
      if (regBoxes.some(([a, b, c, d]) => box[0] < c && box[2] > a && box[1] < d && box[3] > b)) continue;
      regBoxes.push(box);
      ctx.lineWidth = 3 * dpr;
      ctx.strokeStyle = 'rgba(20,16,28,0.55)';
      ctx.fillStyle = 'rgba(255,240,200,0.75)';
      ctx.strokeText(reg.name.toUpperCase(), x, y);
      ctx.fillText(reg.name.toUpperCase(), x, y);
      ctx.font = `${Math.round(10 * dpr)}px Pixelify, serif`;
      ctx.strokeText(t().regionKind[reg.kind], x, y + 13 * dpr);
      ctx.fillText(t().regionKind[reg.kind], x, y + 13 * dpr);
    }
    // icons first, labels on top
    for (const p of this.world.pois) {
      const icon = poiIcon(p.kind);
      const sc = big(p.kind) ? iconScale : Math.max(1, iconScale - 1);
      ctx.drawImage(icon, Math.round(p.x * scale - (icon.width * sc) / 2), Math.round(p.y * scale - (icon.height * sc) / 2), icon.width * sc, icon.height * sc);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    const placed: [number, number, number, number][] = [];
    const hit = (x0: number, y0: number, x1: number, y1: number) => placed.some(([a, b, c, d]) => x0 < c && x1 > a && y0 < d && y1 > b);
    /** Draw a label below (or above) a point, skipping it if it would collide with another label. */
    const label = (text: string, x: number, yBelow: number, yAbove: number, size: number, color: string, force = false) => {
      ctx.font = `${Math.round(size * dpr)}px Pixelify, sans-serif`;
      const tw = ctx.measureText(text).width, th = size * dpr * 1.1;
      const cx = Math.min(px - tw / 2 - 2, Math.max(tw / 2 + 2, x));
      for (const y of [yBelow, yAbove - th]) {
        const r: [number, number, number, number] = [cx - tw / 2 - 2, y, cx + tw / 2 + 2, y + th];
        if (!force && hit(...r)) continue;
        placed.push(r);
        ctx.strokeStyle = '#14101c';
        ctx.lineWidth = 3 * dpr;
        ctx.strokeText(text, cx, y);
        ctx.fillStyle = color;
        ctx.fillText(text, cx, y);
        return;
      }
    };
    // the hero first, so its label always wins
    const hx = this.state.x * scale, hy = this.state.y * scale, r = Math.round(4 * dpr);
    ctx.fillStyle = '#14101c';
    ctx.fillRect(hx - r - 1, hy - r - 1, r * 2 + 3, r * 2 + 3);
    ctx.fillStyle = '#ff4a3c';
    ctx.fillRect(hx - r, hy - r, r * 2 + 1, r * 2 + 1);
    label(t().youAreHere, hx, hy + r + 3 * dpr, hy - r - 2 * dpr, 11, '#ff8a7c', true);
    const order = [...this.world.pois].filter((p) => big(p.kind)).sort((a, b) => (a.kind === 'capital' ? -1 : 0) - (b.kind === 'capital' ? -1 : 0));
    for (const p of order) {
      const half = (poiIcon(p.kind).height * iconScale) / 2;
      const capital = p.kind === 'capital';
      label(poiTitle(p), p.x * scale, p.y * scale + half + 2 * dpr, p.y * scale - half - 2 * dpr, capital ? 14 : 11, capital ? '#ffd65a' : '#ffffff', capital);
    }
  }
}
