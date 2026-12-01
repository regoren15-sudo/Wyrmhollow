import { ed, t } from '../i18n';
import { Biome, Deco, Structure, StructureKind, regionAt } from '../world/types';
import { getObject } from '../world/edit/changes';
import { Generator, ParamValues } from '../world/edit/generators';
import { BASES, BUILDING_KINDS, BuildingRecipe, PROP_KINDS, PROP_SIZE, PropRecipe, REGIONS, ROOFS, ROOF_TINT, Recipe, WALLS, WALL_TINT } from '../world/edit/recipes';
import { buildModel } from '../world/edit/recipes';
import type { Editor, Placing } from './Editor';
import { EditorScene } from './EditorScene';

type Attrs = Record<string, string | number | boolean | ((e: Event) => void) | undefined>;
/** Tiny DOM helper: h('button', { class: 'x', onclick: f }, 'text'). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k in el && k !== 'list') (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, String(v));
  }
  for (const c of kids) if (c !== null && c !== false) el.append(c);
  return el;
}

const ALL_KINDS = Object.keys(ed().kind) as StructureKind[];
const OTHER_KINDS = ALL_KINDS.filter((k) => !(BUILDING_KINDS as string[]).includes(k) && !PROP_KINDS.includes(k) && !['castle', 'cave', 'mine', 'ruins'].includes(k));
const DECOS = Array.from({ length: 28 }, (_, i) => i).filter((d) => d !== Deco.None && d !== Deco.Peak);
const rgb = (c: number[]) => `rgb(${c[0]},${c[1]},${c[2]})`;

export class EditorUI {
  private left: HTMLElement;
  private right: HTMLElement;
  private top: HTMLElement;
  private statusEl: HTMLElement;
  private msgEl: HTMLElement;
  private tab: 'tools' | 'library' | 'search' = 'tools';
  private libCat: 'buildings' | 'props' | 'nature' = 'buildings';
  private libQuery = '';
  private formFor: string | null = null;
  private formRecipe: Recipe | null = null;
  private genParams = new Map<string, ParamValues>();
  private openGen = 'site';
  private thumbs = new Map<string, HTMLCanvasElement>();
  private serverStatus: { published: { revision: number; sameAsWorking: boolean } | null; backups: string[] } | null = null;

  constructor(private e: Editor, private scene: EditorScene, private onPlay: () => void) {
    this.top = document.getElementById('top')!;
    this.left = document.getElementById('left')!;
    this.right = document.getElementById('right')!;
    this.statusEl = document.getElementById('status')!;
    this.msgEl = h('span', { class: 'msg' });
    e.on('change', () => { this.renderTop(); this.renderRight(); if (this.tab === 'tools') this.renderLeft(); });
    e.on('select', () => this.renderRight());
    let msgTimer = 0;
    e.onStatus((m, bad) => {
      this.msgEl.textContent = m;
      this.msgEl.className = 'msg' + (bad ? ' bad' : '');
      clearTimeout(msgTimer);
      msgTimer = window.setTimeout(() => { this.msgEl.textContent = ''; }, 6000);
    });
    scene.onHover = () => this.renderStatus();
    scene.onView = () => { this.renderTop(); this.renderStatus(); };
    this.keys();
    this.renderTop(); this.renderLeft(); this.renderRight(); this.renderStatus();
    this.refreshServer();
    window.addEventListener('beforeunload', (ev) => { if (e.dirty) { ev.preventDefault(); ev.returnValue = ed().leaveWarn; } });
  }

  async refreshServer(): Promise<void> {
    try {
      const r = await fetch(`${this.e.api}/status`);
      this.serverStatus = await r.json();
      this.renderTop(); this.renderRight();
    } catch { /* offline */ }
  }

  // ---------------------------------------------------------------- top bar
  renderTop(): void {
    const E = ed(), e = this.e, s = this.serverStatus;
    const btn = (label: string, f: () => void, opts: { on?: boolean; off?: boolean; title?: string; cls?: string } = {}) =>
      h('button', { class: `${opts.cls ?? ''}${opts.on ? ' on' : ''}`, disabled: !!opts.off, title: opts.title, onclick: f }, label);
    const hours: [number, string][] = [[7, '☀ 7:00'], [12, '☀ 12:00'], [17, '☀ 17:00'], [19.5, '☾ 19:30']];
    this.top.replaceChildren(
      h('b', { class: 'brand' }, `Wyrmhollow · ${E.title}`),
      h('span', { class: 'rev' }, `${E.revision} ${e.manifest.revision}`, e.dirty ? h('em', {}, ` · ${E.unsaved}`) : '', s?.published ? ` · ${E.published} ${s.published.revision}${s.published.sameAsWorking ? ' ✓' : ''}` : ''),
      h('span', { class: 'sep' }),
      btn(`↶ ${E.undo}`, () => e.undo(), { off: !e.history.canUndo, title: e.history.undoLabel }),
      btn(`↷ ${E.redo}`, () => e.redo(), { off: !e.history.canRedo, title: e.history.redoLabel }),
      h('span', { class: 'sep' }),
      btn(E.detail, () => this.scene.mode !== 'detail' && this.scene.toggleMode(), { on: this.scene.mode === 'detail' }),
      btn(E.overview, () => this.scene.mode !== 'overview' && this.scene.toggleMode(), { on: this.scene.mode === 'overview' }),
      btn(`▦ ${E.snap}`, () => { e.snap = !e.snap; this.renderTop(); }, { on: e.snap }),
      h('select', { onchange: (ev: Event) => { e.hour = Number((ev.target as HTMLSelectElement).value); }, title: E.light },
        ...hours.map(([v, l]) => h('option', { value: v, selected: e.hour === v }, l))),
      h('span', { class: 'grow' }),
      btn(`▶ ${E.play}`, () => this.onPlay(), { cls: 'play' }),
      btn(`💾 ${E.save}`, async () => { await e.save(); this.refreshServer(); }, { cls: e.dirty ? 'hot' : '' }),
      btn(`⇪ ${E.publish}`, async () => { if (confirm(E.confirmPublish)) { await e.publish(); this.refreshServer(); } }),
    );
  }

  // ---------------------------------------------------------------- left panel
  renderLeft(): void {
    const E = ed();
    const tabs = h('div', { class: 'tabs' },
      ...(['tools', 'library', 'search'] as const).map((k) => h('button', { class: this.tab === k ? 'on' : '', onclick: () => { this.tab = k; this.renderLeft(); } },
        k === 'tools' ? E.tools : k === 'library' ? E.library : E.search)));
    const body = this.tab === 'tools' ? this.toolsTab() : this.tab === 'library' ? this.libraryTab() : this.searchTab();
    this.left.replaceChildren(tabs, body);
  }

  private toolsTab(): HTMLElement {
    const E = ed(), e = this.e;
    const tool = (k: 'select' | 'pan' | 'area', label: string, key: string) =>
      h('button', { class: `tool${e.tool === k && !e.placing ? ' on' : ''}`, title: E.toolHint[k], onclick: () => { e.tool = k; e.placing = null; this.renderLeft(); } }, `${label} `, h('kbd', {}, key));
    const a = e.area;
    const box = h('div', { class: 'pane' },
      h('div', { class: 'row' }, tool('select', E.toolSelect, 'V'), tool('pan', E.toolPan, 'H'), tool('area', E.toolArea, 'A')),
      h('p', { class: 'hint' }, E.toolHint[e.tool]),
      h('div', { class: 'row' },
        h('button', { disabled: !a, onclick: () => a && e.lockArea(a) }, `🔒 ${E.lockArea}`),
        h('button', { disabled: !a, onclick: () => a && e.unlockArea(a) }, E.unlockArea)),
      h('button', { disabled: !a, onclick: () => { if (!a) return; const pr = e.checkArea(a); e.problems = pr; e.status(pr.length ? pr.map((p) => E.problem[p.kind]).slice(0, 3).join(' · ') + (pr.length > 3 ? ` (+${pr.length - 3})` : '') : E.noProblems, pr.length > 0); } }, `✓ ${E.checkArea}`),
      a ? h('p', { class: 'hint' }, `${a.x1 - a.x0 + 1} × ${a.y1 - a.y0 + 1}`) : h('p', { class: 'hint' }, E.areaNone));
    const gens = h('div', { class: 'pane' }, h('h3', {}, E.generators), ...e.generators.map((g) => this.genCard(g)));
    return h('div', {}, box, gens);
  }

  private genCard(g: Generator): HTMLElement {
    const E = ed(), e = this.e;
    const info = E.gen[g.id];
    const open = this.openGen === g.id;
    const vals = this.genParams.get(g.id) ?? Object.fromEntries(g.params.map((p) => [p.id, p.default]));
    this.genParams.set(g.id, vals);
    const mine = e.preview?.gen.id === g.id;
    const head = h('button', { class: `gen-head${open ? ' on' : ''}`, onclick: () => { this.openGen = open ? '' : g.id; this.renderLeft(); } }, info.name);
    if (!open) return h('div', { class: 'gen' }, head);
    const optLabel = (pid: string, v: string) => E.opt[`${pid}.${v}`] ?? E.opt[pid === 'base' && v === 'meadow' ? 'meadow_' : v] ?? v;
    const fields = g.params.map((p) => {
      let input: HTMLElement;
      if (p.type === 'select') input = h('select', { onchange: (ev: Event) => { vals[p.id] = (ev.target as HTMLSelectElement).value; } }, ...p.options!.map((o) => h('option', { value: o, selected: vals[p.id] === o }, optLabel(p.id, o))));
      else if (p.type === 'bool') input = h('input', { type: 'checkbox', checked: !!vals[p.id], onchange: (ev: Event) => { vals[p.id] = (ev.target as HTMLInputElement).checked; } });
      else {
        const out = h('output', {}, String(vals[p.id]));
        input = h('span', { class: 'range' }, h('input', { type: 'range', min: p.min!, max: p.max!, step: p.step!, value: Number(vals[p.id]), oninput: (ev: Event) => { vals[p.id] = Number((ev.target as HTMLInputElement).value); out.textContent = String(vals[p.id]); } }), out);
      }
      return h('label', { class: 'field' }, h('span', {}, E.param[p.id] ?? p.id), input);
    });
    return h('div', { class: 'gen open' }, head,
      h('p', { class: 'hint' }, info.desc),
      ...fields,
      h('div', { class: 'row' },
        h('button', { class: 'primary', onclick: () => e.runPreview(g, { ...vals }, (Math.random() * 2 ** 31) >>> 0) }, E.run),
        h('button', { disabled: !mine, onclick: () => e.rerollPreview() }, `🎲 ${E.reroll}`)),
      mine ? h('div', { class: 'row preview' },
        h('button', { class: 'primary', onclick: () => e.confirmPreview() }, `✓ ${E.confirm}`),
        h('button', { onclick: () => e.cancelPreview() }, `✕ ${E.cancel}`)) : null,
      mine ? h('p', { class: 'hint warn' }, E.previewOn) : null);
  }

  private libraryTab(): HTMLElement {
    const E = ed();
    const cats = h('div', { class: 'row chips' }, ...(['buildings', 'props', 'nature'] as const).map((c) =>
      h('button', { class: this.libCat === c ? 'on' : '', onclick: () => { this.libCat = c; this.renderLeft(); } }, c === 'buildings' ? E.catBuildings : c === 'props' ? E.catProps : E.catNature)));
    const search = h('input', { type: 'search', placeholder: E.searchPh, value: this.libQuery, oninput: (ev: Event) => { this.libQuery = (ev.target as HTMLInputElement).value; grid.replaceChildren(...this.libItems()); } });
    const grid = h('div', { class: 'lib' }, ...this.libItems());
    return h('div', { class: 'pane' }, search, cats, grid, h('p', { class: 'hint' }, 'Esc = ', E.cancel.toLowerCase()));
  }

  private libItems(): HTMLElement[] {
    const E = ed(), q = this.libQuery.trim().toLowerCase();
    const items: { key: string; label: string; placing: Placing }[] = [];
    if (this.libCat === 'buildings') for (const k of BUILDING_KINDS) items.push({ key: `b:${k}`, label: E.kind[k], placing: { type: 'object', kind: k, recipe: { type: 'building', kind: k, seed: 1000 + k.length * 77, base: 'meadow', region: '', size: 1 } } });
    if (this.libCat === 'props') {
      for (const k of PROP_KINDS) items.push({ key: `p:${k}`, label: E.kind[k], placing: { type: 'object', kind: k, recipe: { type: 'prop', kind: k, w: PROP_SIZE[k]?.w[0] ?? 1, h: PROP_SIZE[k]?.h[0] ?? 1, variant: 0 } } });
      for (const k of OTHER_KINDS) items.push({ key: `o:${k}`, label: E.kind[k], placing: { type: 'object', kind: k, recipe: null } });
    }
    if (this.libCat === 'nature') {
      for (const d of DECOS) items.push({ key: `d:${d}`, label: E.deco[d], placing: { type: 'deco', deco: d } });
      items.push({ key: 'd:0', label: E.decoErase, placing: { type: 'deco', deco: 0 } });
    }
    return items.filter((it) => !q || it.label.toLowerCase().includes(q) || it.key.includes(q)).map((it) => {
      const cur = this.e.placing;
      const on = !!cur && JSON.stringify(cur) === JSON.stringify(it.placing);
      return h('button', { class: `item${on ? ' on' : ''}`, title: it.label, onclick: () => { this.e.placing = on ? null : it.placing; this.renderLeft(); } }, this.thumb(it.key, it.placing), h('span', {}, it.label));
    });
  }

  /** A preview of a library item drawn by the game's own sprite code (made once, then reused). */
  private thumb(key: string, p: Placing): HTMLCanvasElement {
    let c = this.thumbs.get(key);
    if (c) return c;
    c = h('canvas', { width: 64, height: 64 });
    this.thumbs.set(key, c);
    const draw = () => {
      let img: HTMLCanvasElement | null = null;
      try {
        if (p?.type === 'deco') img = p.deco ? this.scene.nature.pick(p.deco, Biome.Grass, 0.6, 3, 5, 7)?.img ?? null : null;
        else if (p?.type === 'object') {
          const m = p.recipe ? buildModel(p.recipe, 0) : null;
          const [w, hh] = m ? [m.tw, m.th] : this.scene.usualSize(p.kind);
          const st: Structure = { kind: p.kind, x: 0, y: 0, w, h: hh, variant: 0, theme: 'meadow', model: m ?? undefined, door: m ? { x: m.door[0], y: m.door[1] } : undefined, uid: 'thumb' };
          img = this.scene.sprites.get(st);
        }
      } catch { img = null; }
      const g = c!.getContext('2d')!;
      g.imageSmoothingEnabled = false;
      g.fillStyle = '#5b8740'; g.fillRect(0, 0, 64, 64);
      if (!img) { g.strokeStyle = '#e04848'; g.lineWidth = 3; g.beginPath(); g.moveTo(16, 16); g.lineTo(48, 48); g.moveTo(48, 16); g.lineTo(16, 48); g.stroke(); return; }
      // whole-number enlargement where it fits (crisp pixels), shrink only what is too big
      const fit = 60 / Math.max(img.width, img.height);
      const s = fit >= 1 ? Math.floor(fit) : fit;
      g.drawImage(img, Math.round((64 - img.width * s) / 2), Math.round(62 - img.height * s), Math.round(img.width * s), Math.round(img.height * s));
    };
    // draw a few per frame so the panel opens at once
    requestAnimationFrame(() => setTimeout(draw, this.thumbs.size * 4));
    return c;
  }

  private searchTab(): HTMLElement {
    const E = ed(), e = this.e;
    let q = '', kind = '';
    const list = h('div', { class: 'results' });
    const run = () => {
      const ql = q.trim().toLowerCase();
      const out: HTMLElement[] = [];
      for (const p of e.world.pois) {
        if (kind || (ql && !p.name.toLowerCase().includes(ql) && !(p.uid ?? '').includes(ql))) continue;
        out.push(h('button', { class: 'res place', onclick: () => this.scene.focus(p.x, p.y) }, `📍 ${p.name}`, h('small', {}, ` ${t().poi[p.kind] ?? p.kind} · ${p.uid}`)));
      }
      for (const st of e.world.structures) {
        if (out.length > 200) break;
        if (kind && st.kind !== kind) continue;
        const label = E.kind[st.kind] ?? st.kind;
        if (ql && !label.toLowerCase().includes(ql) && !(st.uid ?? '').includes(ql) && !st.kind.includes(ql)) continue;
        if (!ql && !kind) break;
        out.push(h('button', { class: 'res', onclick: () => { e.select([st.uid!]); this.scene.focus(st.x + st.w / 2, st.y + st.h / 2); } },
          `${st.locked ? '🔒 ' : ''}${label}`, h('small', {}, ` ${st.uid} · ${st.x},${st.y}`)));
      }
      list.replaceChildren(...out);
    };
    const input = h('input', { type: 'search', placeholder: E.searchPh, oninput: (ev: Event) => { q = (ev.target as HTMLInputElement).value; run(); } });
    const sel = h('select', { onchange: (ev: Event) => { kind = (ev.target as HTMLSelectElement).value; run(); } }, h('option', { value: '' }, E.all), ...ALL_KINDS.map((k) => h('option', { value: k }, E.kind[k])));
    run();
    setTimeout(() => input.focus(), 0);
    return h('div', { class: 'pane' }, input, sel, list);
  }

  // ---------------------------------------------------------------- right panel
  renderRight(): void {
    const E = ed(), e = this.e, sel = e.selected;
    const parts: (HTMLElement | null)[] = [h('h3', {}, E.properties)];
    if (!sel.length) parts.push(h('p', { class: 'hint' }, E.nothing), h('p', { class: 'hint keys' }, E.shortcuts));
    else if (sel.length === 1) parts.push(...this.single(sel[0]));
    else {
      const anyLocked = sel.some((s) => s.locked);
      parts.push(h('p', {}, `${E.many}: ${sel.length}`),
        h('div', { class: 'row' }, h('button', { onclick: () => e.turnSelection(-Math.PI / 12) }, '⟲ 15°'), h('button', { onclick: () => e.turnSelection(Math.PI / 12) }, '⟳ 15°')),
        h('div', { class: 'row' },
          h('button', { onclick: () => e.setLocked(!anyLocked) }, anyLocked ? `🔓 ${E.unlock}` : `🔒 ${E.lock}`),
          h('button', { onclick: () => e.duplicateSelection() }, E.duplicate),
          h('button', { class: 'danger', onclick: () => e.removeSelection() }, E.remove)));
    }
    if (e.problems.length) parts.push(h('h3', {}, E.problems), ...e.problems.slice(0, 12).map((p) => h('button', { class: 'res bad', onclick: () => this.scene.focus(p.x, p.y) }, `⚠ ${E.problem[p.kind]}`, h('small', {}, ` ${p.uid}`))));
    else if (sel.length) parts.push(h('p', { class: 'hint ok' }, `✓ ${E.noProblems}`));
    const s = this.serverStatus;
    if (s?.backups.length) parts.push(h('details', {}, h('summary', {}, `${E.backups} (${s.backups.length})`),
      ...s.backups.slice(0, 15).map((b) => h('div', { class: 'row backup' }, h('small', {}, b.replace(/T/, ' ').replace(/-(\d\d)-(\d\d)-\d+Z/, ':$1:$2')),
        h('button', { onclick: async () => { if (!confirm(E.confirmRestore)) return; const r = await fetch(`${e.api}/restore`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ backup: b }) }); if (r.ok) location.reload(); else e.status((await r.json()).error, true); } }, E.restore)))));
    this.right.replaceChildren(...parts.filter((p): p is HTMLElement => !!p));
  }

  private single(st: Structure): HTMLElement[] {
    const E = ed(), e = this.e, uid = st.uid!;
    if (this.formFor !== uid || (st.gen && this.formRecipe !== st.gen)) { this.formFor = uid; this.formRecipe = st.gen ?? e.recipeFor(st); }
    const rc = this.formRecipe;
    const lockedNote = st.locked ? h('p', { class: 'hint lock' }, `🔒 ${E.locked}`) : null;
    const out: HTMLElement[] = [
      h('div', { class: 'objhead' }, h('b', {}, E.kind[st.kind] ?? st.kind), h('code', {}, uid)),
      h('div', { class: 'field' }, h('span', {}, E.position), h('span', {}, `${st.x}, ${st.y}${st.off ? ` (+${st.off[0]}, ${st.off[1]} px)` : ''} · ${st.w}×${st.h}`)),
    ];
    if (lockedNote) out.push(lockedNote);
    const off = !!st.locked;
    if (st.model) {
      const deg = Math.round((((st.model.angle * 180) / Math.PI) % 360 + 360) % 360);
      out.push(h('label', { class: 'field' }, h('span', {}, E.angle),
        h('span', { class: 'range' },
          h('input', { type: 'range', min: 0, max: 345, step: 15, value: deg, disabled: off, onchange: (ev: Event) => e.setAngle(uid, (Number((ev.target as HTMLInputElement).value) * Math.PI) / 180) }),
          h('output', {}, `${deg}°`))),
      h('div', { class: 'row' }, h('button', { disabled: off, onclick: () => e.turnSelection(-Math.PI / 12) }, '⟲ 15°'), h('button', { disabled: off, onclick: () => e.turnSelection(Math.PI / 12) }, '⟳ 15°')));
    }
    if (rc) {
      const set = (patch: Partial<BuildingRecipe> | Partial<PropRecipe>) => { const next = { ...rc, ...patch } as Recipe; this.formRecipe = next; e.setRecipe(uid, next); };
      const sel = (label: string, value: string, opts: string[], f: (v: string) => void, lab = (v: string) => E.opt[v] ?? v) =>
        h('label', { class: 'field' }, h('span', {}, label), h('select', { disabled: off, onchange: (ev: Event) => f((ev.target as HTMLSelectElement).value) }, ...opts.map((o) => h('option', { value: o, selected: o === value }, lab(o)))));
      if (!st.gen) out.push(h('p', { class: 'hint' }, E.original));
      if (rc.type === 'building') {
        out.push(
          sel(E.style, rc.base, BASES, (v) => set({ base: v }), (v) => E.opt[v === 'meadow' ? 'meadow_' : v] ?? v),
          sel(E.region, rc.region, REGIONS, (v) => set({ region: v }), (v) => (v ? E.opt[v] : E.opt.auto)),
          sel(E.size, String(rc.size), ['0', '1', '2'], (v) => set({ size: Number(v) })),
          sel(E.floors, String(rc.floors ?? 'auto'), ['auto', '1', '2'], (v) => set({ floors: v === 'auto' ? undefined : (Number(v) as 1 | 2) })),
        );
        if (rc.kind === 'house') out.push(sel(E.plan, rc.plan ?? 'auto', ['auto', 'rect', 'L', 'T', 'U'], (v) => set({ plan: v === 'auto' ? undefined : (v as BuildingRecipe['plan']) })));
        out.push(
          sel(E.wall, rc.wall ?? 'auto', ['auto', ...WALLS], (v) => set({ wall: v === 'auto' ? undefined : (v as BuildingRecipe['wall']), wallTint: undefined })),
          sel(E.roof, rc.roof ?? 'auto', ['auto', ...ROOFS], (v) => set({ roof: v === 'auto' ? undefined : (v as BuildingRecipe['roof']), roofTint: undefined })),
        );
        if (rc.roof) out.push(h('div', { class: 'field' }, h('span', {}, E.roofColor), h('span', { class: 'swatches' }, ...ROOF_TINT[rc.roof].map((c) => h('button', { class: `sw${JSON.stringify(c) === JSON.stringify(rc.roofTint) ? ' on' : ''}`, disabled: off, style: `background:${rgb(c)}`, onclick: () => set({ roofTint: c }) })))));
        if (rc.wall) out.push(h('div', { class: 'field' }, h('span', {}, E.wallColor), h('span', { class: 'swatches' }, ...WALL_TINT[rc.wall].map((c) => h('button', { class: `sw${JSON.stringify(c) === JSON.stringify(rc.wallTint) ? ' on' : ''}`, disabled: off, style: `background:${rgb(c)}`, onclick: () => set({ wallTint: c }) })))));
        out.push(h('div', { class: 'row' }, h('span', { class: 'hint' }, `${E.variant} ${rc.seed}`), h('button', { disabled: off, onclick: () => set({ seed: (Math.random() * 2 ** 31) >>> 0 }) }, `🎲 ${E.newVariant}`)));
      } else {
        const lim = PROP_SIZE[rc.kind];
        if (lim) {
          const num = (label: string, v: number, [lo, hi]: [number, number], f: (n: number) => void) =>
            h('label', { class: 'field' }, h('span', {}, label), h('input', { type: 'number', min: lo, max: hi, value: v, disabled: off || lo === hi, onchange: (ev: Event) => f(Math.max(lo, Math.min(hi, Number((ev.target as HTMLInputElement).value)))) }));
          out.push(num(`${E.size} ↔`, rc.w, lim.w, (n) => set({ w: n })), num(`${E.size} ↕`, rc.h, lim.h, (n) => set({ h: n })));
        }
        out.push(h('div', { class: 'row' }, h('span', { class: 'hint' }, `${E.variant} ${rc.variant}`), h('button', { disabled: off, onclick: () => set({ variant: (rc.variant + 1) % 6 }) }, `🎲 ${E.newVariant}`)));
      }
    } else out.push(h('p', { class: 'hint' }, E.flat2d));
    out.push(h('div', { class: 'row' },
      h('button', { onclick: () => e.setLocked(!st.locked) }, st.locked ? `🔓 ${E.unlock}` : `🔒 ${E.lock}`),
      h('button', { disabled: off, onclick: () => e.duplicateSelection() }, E.duplicate),
      h('button', { class: 'danger', disabled: off, onclick: () => e.removeSelection() }, E.remove)));
    return out;
  }

  // ---------------------------------------------------------------- status bar
  renderStatus(): void {
    const { x, y } = this.scene.hover, w = this.e.world;
    const inside = x >= 0 && y >= 0 && x < w.size && y < w.size;
    const b = inside ? w.biome[y * w.size + x] : 0;
    const reg = inside ? regionAt(w, x, y) : null;
    this.statusEl.replaceChildren(
      h('span', {}, `${x}, ${y}`),
      h('span', {}, inside ? t().biome[b] : '–'),
      h('span', {}, reg ? `${reg.name} (${t().regionKind[reg.kind]})` : ''),
      h('span', {}, `×${this.scene.zoom < 1 ? this.scene.zoom.toFixed(2) : this.scene.zoom}`),
      h('span', {}, `${w.structures.length} obj.`),
      this.msgEl);
  }

  // ---------------------------------------------------------------- keyboard
  private keys(): void {
    window.addEventListener('keydown', (ev) => {
      const tg = ev.target as HTMLElement;
      if (tg.tagName === 'INPUT' || tg.tagName === 'SELECT' || tg.tagName === 'TEXTAREA' || document.getElementById('play')) return;
      const e = this.e, k = ev.key.toLowerCase(), ctrl = ev.ctrlKey || ev.metaKey;
      const set = (tool: 'select' | 'pan' | 'area') => { e.tool = tool; e.placing = null; this.renderLeft(); };
      if (ctrl && k === 'z' && !ev.shiftKey) { ev.preventDefault(); e.undo(); }
      else if (ctrl && (k === 'y' || (k === 'z' && ev.shiftKey))) { ev.preventDefault(); e.redo(); }
      else if (ctrl && k === 's') { ev.preventDefault(); e.save().then(() => this.refreshServer()); }
      else if (ctrl && k === 'd') { ev.preventDefault(); e.duplicateSelection(); }
      else if (k === 'delete' || k === 'backspace') e.removeSelection();
      else if (k === 'escape') { if (e.preview) e.cancelPreview(); else if (e.placing) { e.placing = null; this.renderLeft(); } else e.select([]); }
      else if (k === 'r') e.turnSelection(ev.shiftKey ? -Math.PI / 12 : Math.PI / 12);
      else if (k === 'l') e.setLocked(!e.selected.every((s) => s.locked));
      else if (k === 'v') set('select');
      else if (k === 'h') set('pan');
      else if (k === 'a') set('area');
      else if (k === 'g') { e.snap = !e.snap; this.renderTop(); }
      else if (k === 'tab') { ev.preventDefault(); this.scene.toggleMode(); }
      else if (k === 'p') this.onPlay();
      else if (k === 'enter' && e.preview) e.confirmPreview();
      else return;
      this.renderTop();
    });
  }

  /** Refresh after the editor regains the screen (back from play mode). */
  refresh(): void { this.renderTop(); this.renderLeft(); this.renderRight(); this.renderStatus(); }
  objectAt(uid: string): Structure | undefined { return getObject(this.e.world, uid); }
}
