// Dev tool: `npx vite` and open /nastroje/arch.html — a sheet of generated buildings at different turns.
import { design, place, propModel, setProportions, Kind, Model, PROPORTIONS_A, Style } from '../src/world/arch';
import { renderModel } from '../src/gfx/render3d';
import { mulberry32 } from '../src/world/rng';

const params = new URLSearchParams(location.search);
// ?a: the 32 px proportions (variant A) and art, with their richer shapes (two-material storeys, jetties,
// annexes, dormers); &kind=house to see only houses
const ART = params.has('a') ? 2 : 1;
if (params.has('a')) setProportions(PROPORTIONS_A);
const seed = Number(params.get('seed') ?? 1);
const S = Number(params.get('scale') ?? 3);
const cells: { kind: Kind; style: Style; angle: number; label: string; size?: number }[] = [];
const styles: Style[] = [
  { base: 'farm', region: 'oakvale', snow: false }, { base: 'forest', region: 'pinewood', snow: false }, { base: 'coast', region: 'birchwood', snow: false },
  { base: 'town', region: 'goldwood', snow: false }, { base: 'snow', region: 'frost', snow: true }, { base: 'desert', region: 'dunes', snow: false },
  { base: 'mining', region: 'highland', snow: false }, { base: 'farm', region: 'heath', snow: false },
];
const deg = (d: number) => (d * Math.PI) / 180;
const angles = [0, 15, -15, 30, -30, 45, 90, -90, 180, 165, 60, -45];
const kinds: Kind[] = ['house', 'house', 'house', 'inn', 'shop', 'smithy', 'barn', 'stable', 'chapel', 'guardhouse', 'sawmill', 'house'];
for (let i = 0; i < Number(params.get('n') ?? 24); i++) {
  const kind = (params.get('kind') as Kind) ?? kinds[i % kinds.length];
  const a = angles[(i * 5 + Math.floor(i / 12) * 3) % angles.length];
  const CS: Record<string, string> = { house: 'dům', inn: 'hostinec', shop: 'obchod', smithy: 'kovárna', barn: 'stodola', stable: 'stáj', chapel: 'kaple', guardhouse: 'strážnice', sawmill: 'pila', castle: 'hrad' };
  cells.push({ kind, style: styles[i % styles.length], angle: deg(a), label: `${CS[kind]} ${a}° · ${styles[i % styles.length].region}`, size: i % 3 });
}
if (params.has('castle')) for (let i = 0; i < Number(params.get('castles') ?? 4); i++) cells.unshift({ kind: 'castle', style: styles[i % styles.length], angle: 0, label: 'hrad · ' + styles[i % styles.length].region });
const PROPS: [string, number, number, string?][] = [['well', 1, 1], ['windmill', 2, 2], ['lighthouse', 1, 1], ['tower', 1, 1], ['darktower', 1, 1], ['barrel', 1, 1], ['crate', 1, 1], ['stall', 2, 1], ['tent', 2, 1], ['tent', 1, 1, 'military'], ['shed', 2, 1], ['leanto', 2, 1], ['fence', 3, 1], ['watchtower', 1, 1], ['guardhouse', 3, 2], ['commandtent', 3, 2], ['lookout', 2, 1], ['gatearch', 3, 1], ['table', 1, 1], ['logseat', 1, 1], ['workbench', 1, 1], ['hiderack', 2, 1], ['meatrack', 1, 1], ['weaponrack', 1, 1], ['cage', 1, 1], ['banner', 1, 1], ['tent', 2, 1, 'bandit']];
const propCells = params.has('props') ? PROPS.map(([k, w, h, th], i) => ({ label: `${k} ${[0, 30, -30, 90][i % 4]}°`, m: propModel(k, w, h, i, th, deg([0, 30, -30, 90][i % 4])) as Model })) : [];
const rendered = params.has('props') ? propCells.map((c) => ({ ...c, img: renderModel(c.m).pix.outlined().toCanvas() })) : cells.map((c, i) => {
  const r = mulberry32(seed * 1000 + i * 7919);
  const m = place(design(r, c.kind, c.style, { size: c.size, goods: [[230, 60, 60], [250, 200, 60]], awning: [66, 112, 210], sign: [190, 40, 50] }), c.angle);
  const out = renderModel(m, ART);
  return { ...c, img: out.pix.outlined().toCanvas(), m };
});
const cols = Number(params.get('cols') ?? 6);
const cw = Math.max(...rendered.map((r) => r.img.width)) + 16, ch = Math.max(...rendered.map((r) => r.img.height)) + 28;
const cv = document.getElementById('c') as HTMLCanvasElement;
cv.width = cw * cols * S; cv.height = ch * Math.ceil(rendered.length / cols) * S;
const ctx = cv.getContext('2d')!;
ctx.imageSmoothingEnabled = false;
ctx.fillStyle = '#5b8740'; ctx.fillRect(0, 0, cv.width, cv.height);
rendered.forEach((r, i) => {
  const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
  // the tile box and the solid cells
  const t = 16 * ART, bx = x + (cw - r.m.tw * t) / 2, by = y + ch - 20 - r.m.th * t;
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  r.m.mask.forEach((row, ty) => [...row].forEach((c, tx) => { if (c === '#') ctx.fillRect((bx + tx * t) * S, (by + ty * t) * S, t * S, t * S); }));
  ctx.fillStyle = 'rgba(255,220,60,0.5)';
  ctx.fillRect((bx + r.m.door[0] * t + t / 4) * S, (by + r.m.door[1] * t + t / 4) * S, (t / 2) * S, (t / 2) * S);
  ctx.drawImage(r.img, (x + (cw - r.img.width) / 2) * S, (y + ch - 20 - r.img.height + 1) * S, r.img.width * S, r.img.height * S);
  ctx.fillStyle = '#14101c'; ctx.font = `${10 * S}px sans-serif`;
  ctx.fillText(`${i + 1}. ${r.label}`, (x + 4) * S, (y + ch - 6) * S);
});
(window as unknown as { __done: boolean }).__done = true;
