// Dev tool: `npx vite` and open /nastroje/gallery.html to see every building style side by side.
import { BuildingSprites } from '../src/gfx/buildings';
import type { Structure } from '../src/world/types';

const b = new BuildingSprites();
const themes = ['meadow', 'forest', 'snow', 'desert', 'coast', 'town'];
const forms: Structure['form'][] = ['end', 'endL', 'endR', 'L', 'R'];
const rows: Structure[][] = ['farm|oakvale', 'forest|pinewood', 'coast|birchwood', 'farm|heath', 'town|goldwood'].map((theme, k) =>
  forms.map((form, i) => ({ kind: 'house', x: 0, y: 0, w: form!.length === 1 ? 4 + ((i + k) % 2) : 2 + ((i + k) % 2), h: form!.length === 1 ? 3 : 3 + (k % 2), variant: i + k, theme, form }) as Structure));
rows.push(...themes.map((theme) => [
  ...[0, 1, 2, 3].map((v) => ({ kind: 'house', x: 0, y: 0, w: 3 + (v % 2), h: 2 + (v > 1 ? 1 : 0), variant: v, theme }) as Structure),
  { kind: 'inn', x: 0, y: 0, w: 5, h: 3, variant: 1, theme } as Structure,
  { kind: 'smithy', x: 0, y: 0, w: 4, h: 3, variant: 2, theme } as Structure,
  { kind: 'shop', x: 0, y: 0, w: 4, h: 3, variant: 3, theme } as Structure,
  { kind: 'chapel', x: 0, y: 0, w: 3, h: 4, variant: 4, theme } as Structure,
  { kind: 'barn', x: 0, y: 0, w: 5, h: 3, variant: 5, theme } as Structure,
]));
rows.push(['castle', 'well', 'statue', 'windmill', 'tower', 'darktower', 'lighthouse', 'ruins', 'barrel', 'crate', 'hay', 'woodpile', 'bench', 'lamp', 'cart', 'flowers', 'tent', 'stall'].map(
  (kind, i) => ({ kind, x: 0, y: 0, w: kind === 'castle' ? 12 : 1, h: 1, variant: i }) as Structure));
const S = 3, pad = 6;
const imgs = rows.map((r) => r.map((s) => b.get(s)));
const W = Math.max(...imgs.map((r) => r.reduce((a, c) => a + c.width + pad, pad)));
const H = imgs.reduce((a, r) => a + Math.max(...r.map((c) => c.height)) + pad, pad);
const cv = document.getElementById('c') as HTMLCanvasElement;
cv.width = W * S; cv.height = H * S;
const ctx = cv.getContext('2d')!;
ctx.imageSmoothingEnabled = false;
ctx.fillStyle = '#4a9a4e'; ctx.fillRect(0, 0, cv.width, cv.height);
let y = pad;
for (const r of imgs) {
  let x = pad;
  const rh = Math.max(...r.map((c) => c.height));
  for (const c of r) { ctx.drawImage(c, x * S, (y + rh - c.height) * S, c.width * S, c.height * S); x += c.width + pad; }
  y += rh + pad;
}
