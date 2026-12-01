// Dev tool: the same house turned 0..90°, on a tile grid, with ground shadows from its 3D shape.
// `npx vite` → /nastroje/rotace.html (?seed=, ?kind=, ?scale=)
import { design, place, Kind } from '../src/world/arch';
import { groundShadow, renderModel } from '../src/gfx/render3d';
import { buildCharSheet, HERO_LOOK } from '../src/gfx/hero';
import { mulberry32 } from '../src/world/rng';

const q = new URLSearchParams(location.search);
const seed = Number(q.get('seed') ?? 4), kind = (q.get('kind') ?? 'house') as Kind, S = Number(q.get('scale') ?? 3);
const ANG = [0, 15, 30, 45, 60, 90];
const SUNS: [string, number, number, boolean][] = [['odpoledne', 0.5, 0.28, false], ['ráno', -0.95, 0.22, true]];
const cellW = 7 * 16, cellH = 8 * 16;
const cv = document.getElementById('c') as HTMLCanvasElement;
cv.width = ANG.length * cellW * S; cv.height = (SUNS.length * cellH + 20) * S;
const ctx = cv.getContext('2d')!;
ctx.imageSmoothingEnabled = false;
const hero = buildCharSheet(HERO_LOOK);
const SH = [1, 0.91, 0.82, 0.66, 0.52];
SUNS.forEach(([label, kx, ky, soft], row) => {
  ANG.forEach((deg, col) => {
    const m = place(design(mulberry32(seed), kind, { base: 'farm', region: 'oakvale', snow: false }, { size: 1, simple: q.has('simple') }), (deg * Math.PI) / 180);
    const W = cellW, H = cellH;
    const cell = new ImageData(W, H);
    // the box sits centred, its bottom two tiles above the cell bottom
    const bx = Math.floor((W / 16 - m.tw) / 2) * 16, by = H - 32 - m.th * 16;
    const sh = groundShadow(m, kx, ky, soft);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const tx = Math.floor(x / 16), ty = Math.floor(y / 16);
      let c = [104, 150, 66];
      if ((tx + ty) % 2) c = [98, 142, 62];
      const sx = x - bx - sh.x0, sy = y - by - sh.y0;
      const lv = sx >= 0 && sy >= 0 && sx < sh.w && sy < sh.h ? sh.data[sy * sh.w + sx] : 0;
      const f = SH[lv];
      const i = (y * W + x) * 4;
      cell.data[i] = c[0] * f * 0.97; cell.data[i + 1] = c[1] * f; cell.data[i + 2] = c[2] * Math.min(1, f * 1.12); cell.data[i + 3] = 255;
    }
    const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H;
    const t = tmp.getContext('2d')!;
    t.putImageData(cell, 0, 0);
    // collision tiles (red) and the tile in front of the door (yellow)
    t.strokeStyle = 'rgba(220,40,40,0.8)';
    m.mask.forEach((r, ty) => [...r].forEach((ch, tx) => { if (ch === '#') t.strokeRect(bx + tx * 16 + 0.5, by + ty * 16 + 0.5, 15, 15); }));
    t.fillStyle = 'rgba(255,220,60,0.55)'; t.fillRect(bx + m.door[0] * 16 + 4, by + m.door[1] * 16 + 4, 8, 8);
    const img = renderModel(m).pix.outlined().toCanvas();
    t.drawImage(img, Math.round(bx + m.tw * 8 - img.width / 2), by + m.th * 16 - img.height + 1);
    t.drawImage(hero, 0, 0, 16, 16, bx + m.door[0] * 16, by + m.door[1] * 16 - 4, 16, 16);
    ctx.drawImage(tmp, col * W * S, (row * H + 20) * S, W * S, H * S);
    ctx.fillStyle = '#fff'; ctx.font = `bold ${7 * S}px sans-serif`;
    ctx.fillText(`${deg}° · ${label}`, (col * W + 4) * S, (row * H + 30) * S);
  });
});
ctx.fillStyle = '#fff'; ctx.font = `${7 * S}px sans-serif`;
ctx.fillText('Stejný dům, natočení kolem svislé osy. Červeně: kolizní dlaždice, žlutě: dlaždice přede dveřmi. Stín počítaný z 3D tvaru.', 4 * S, 14 * S);
(window as unknown as { __done: boolean }).__done = true;
