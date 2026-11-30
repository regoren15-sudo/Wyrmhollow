import { PoiKind } from '../world/types';
import { Pix, RGB } from './pixel';

/** Small map icons for places. */
const PAL: Record<string, RGB> = {
  r: [204, 56, 52], R: [150, 36, 40], w: [236, 226, 206], d: [96, 60, 36], y: [250, 210, 80], Y: [200, 150, 40],
  g: [176, 174, 190], G: [40, 36, 50], k: [24, 20, 30], b: [90, 150, 230], p: [150, 80, 190], P: [90, 40, 120],
  t: [200, 170, 120], T: [150, 120, 80], o: [250, 150, 50],
  e: [96, 150, 76], E: [56, 100, 56], s: [228, 200, 140],
};

const ICONS: Record<PoiKind, string[]> = {
  village: [
    "...rr...",
    "..rrrr..",
    ".rrrrrr.",
    "rRrrrrRr",
    ".wwwwww.",
    ".wwddww.",
    ".wwddww.",
  ],
  capital: [
    "y..y..y",
    "yy.y.yy",
    "yyyyyyy",
    "yryybyy",
    "yyyyyyy",
    "YYYYYYY",
  ],
  castle: [
    "g.g.g.g",
    "ggggggg",
    "gGgggGg",
    "ggggggg",
    "gggkggg",
    "ggkkkgg",
  ],
  port: [
    "..bbb..",
    "..b.b..",
    "..bbb..",
    "...b...",
    "b..b..b",
    "bb.b.bb",
    ".bbbbb.",
  ],
  tower: [
    "..r..",
    ".rrr.",
    "rrrrr",
    ".ggg.",
    ".gyg.",
    ".ggg.",
    ".gkg.",
  ],
  darktower: [
    "..p..",
    ".ppp.",
    "ppppp",
    ".PPP.",
    ".PpP.",
    ".PPP.",
    ".PkP.",
  ],
  ruins: [
    "g.....g",
    "g..g..g",
    "gg.g.gg",
    "gg.g.gg",
    "ggggggg",
  ],
  cave: [
    "..ggg..",
    ".ggggg.",
    "ggkkkgg",
    "gkkkkkg",
    "gkkkkkg",
  ],
  camp: [
    "...o...",
    "...t...",
    "..tTt..",
    ".ttkTt.",
    "ttkkkTt",
  ],
  lighthouse: [
    "..y..",
    ".kyk.",
    ".www.",
    ".rrr.",
    ".www.",
    ".rrr.",
    "wwwww",
  ],
  oldoak: [
    ".eeeee.",
    "eeEeeEe",
    "eEeeeEe",
    ".eEeEe.",
    "...d...",
    "..ddd..",
  ],
  stones: [
    ".g.g.g.",
    "g.....g",
    "g..k..g",
    "g.....g",
    ".g.g.g.",
  ],
  shrine: [
    "..rr...",
    ".rrrr..",
    "rrrrrr.",
    ".dyyd..",
    ".dyyd..",
    "..dd...",
    "..dd...",
  ],
  totems: [
    "r..y..r",
    "d.ddd.d",
    "d.dkd.d",
    "d.ddd.d",
    "d.dyd.d",
    "d.ddd.d",
  ],
  obelisk: [
    "..s..",
    ".sst.",
    ".sTt.",
    ".sst.",
    ".sTt.",
    ".sst.",
    "sssst",
  ],
  mine: [
    ".ggggg.",
    "gdddddg",
    "gdkkkdg",
    "gdkkkdg",
    "gdkkkdg",
    "TtTtTtT",
  ],
  temple: [
    "...w...",
    ".wwwww.",
    "wwwwwww",
    ".g.g.g.",
    ".g.g.g.",
    ".g.g.g.",
    "ggggggg",
  ],
  cairn: [
    "...d...",
    "...g...",
    "..ggg..",
    ".ggGgg.",
    "ggGgggg",
  ],
};

const cache = new Map<PoiKind, HTMLCanvasElement>();

export function poiIcon(kind: PoiKind): HTMLCanvasElement {
  let c = cache.get(kind);
  if (!c) {
    c = Pix.from(ICONS[kind], PAL).outlined().toCanvas();
    cache.set(kind, c);
  }
  return c;
}

export const POI_ORDER: PoiKind[] = ['capital', 'village', 'port', 'castle', 'tower', 'darktower', 'ruins', 'cave', 'camp', 'lighthouse', 'oldoak', 'stones', 'shrine', 'totems', 'obelisk', 'cairn', 'mine', 'temple'];
