import { OUTLINE, Pix, RGB, makeCanvas } from './pixel';

/** Farm animals, facing right, two walking frames each (flip for left). */

type Frames = [string[], string[]];

const COW: Frames = [
  [
    "...........hh..",
    "..WWBBWWWWWHHe.",
    ".tWWBBBWWWWHHHH",
    ".tWWWWWBBWWHHpp",
    "..WWWWWBBWW..pp",
    "..WWWWWWWWW....",
    "..l.l....l.l...",
    "..k.k....k.k...",
  ],
  [
    "...........hh..",
    "..WWBBWWWWWHHe.",
    ".tWWBBBWWWWHHHH",
    ".tWWWWWBBWWHHpp",
    "..WWWWWBBWW..pp",
    "..WWWWWWWWW....",
    "...l.l..l.l....",
    "...k.k..k.k....",
  ],
];
const SHEEP: Frames = [
  [
    "..wWwWwWw....",
    ".wWwWwWwWwDD.",
    ".WwWwWwWwWDeD",
    ".wWwWwWwWwDDD",
    "..WwWwWwW..D.",
    "..d.d..d.d...",
  ],
  [
    "..wWwWwWw....",
    ".wWwWwWwWwDD.",
    ".WwWwWwWwWDeD",
    ".wWwWwWwWwDDD",
    "..WwWwWwW..D.",
    "...d.dd.d....",
  ],
];
const PIG: Frames = [
  [
    "..PPPPPPP.e..",
    "tPPPPPPPPPPpp",
    ".PPPPPPPPPPpp",
    "..PPPPPPPP...",
    "..d.d..d.d...",
  ],
  [
    "..PPPPPPP.e..",
    "tPPPPPPPPPPpp",
    ".PPPPPPPPPPpp",
    "..PPPPPPPP...",
    "...d.dd.d....",
  ],
];
const HORSE: Frames = [
  [
    "............mm.",
    "...........mHHe",
    "..........mHHHH",
    "..HHHHHHHHmHH.n",
    ".tHHHHHHHHHHH..",
    "ttHHHHHHHHHH...",
    ".t.HHHHHHHH....",
    "...l.l...l.l...",
    "...l.l...l.l...",
    "...k.k...k.k...",
  ],
  [
    "............mm.",
    "...........mHHe",
    "..........mHHHH",
    "..HHHHHHHHmHH.n",
    ".tHHHHHHHHHHH..",
    "ttHHHHHHHHHH...",
    ".t.HHHHHHHH....",
    "....l.l.l.l....",
    "....l.l.l.l....",
    "....k.k.k.k....",
  ],
];
const CHICKEN: Frames = [
  [
    "...rr.",
    "..WWWe",
    "tWWWWWy",
    "tWWWWW.",
    ".WWWW..",
    "..y.y..",
  ],
  [
    "......",
    "...rr.",
    "..WWWe",
    "tWWWWWy",
    ".WWWW..",
    "..y.y..",
  ],
];

export type AnimalKind = 'cow' | 'sheep' | 'pig' | 'horse' | 'chicken';

const COATS: Record<AnimalKind, Record<string, RGB>[]> = {
  cow: [
    { W: [240, 238, 232], B: [44, 40, 44], H: [240, 238, 232], h: [200, 196, 190], p: [236, 170, 170], t: [90, 80, 80], l: [220, 216, 210], k: [60, 52, 50], e: OUTLINE },
    { W: [150, 96, 60], B: [110, 66, 40], H: [150, 96, 60], h: [220, 214, 200], p: [236, 170, 170], t: [80, 56, 40], l: [140, 90, 56], k: [60, 44, 34], e: OUTLINE },
  ],
  sheep: [
    { W: [236, 232, 220], w: [252, 250, 244], D: [60, 52, 56], d: [60, 52, 56], e: [250, 250, 250] },
    { W: [200, 196, 190], w: [226, 222, 216], D: [240, 236, 230], d: [80, 70, 70], e: OUTLINE },
  ],
  pig: [
    { P: [240, 170, 170], p: [214, 120, 130], t: [214, 120, 130], d: [200, 130, 130], e: OUTLINE },
    { P: [176, 140, 120], p: [140, 104, 90], t: [140, 104, 90], d: [120, 90, 76], e: OUTLINE },
  ],
  horse: [
    { H: [140, 92, 56], m: [60, 40, 30], n: [220, 200, 180], t: [60, 40, 30], l: [120, 78, 48], k: [40, 30, 26], e: OUTLINE },
    { H: [220, 214, 200], m: [160, 150, 140], n: [240, 220, 210], t: [160, 150, 140], l: [200, 194, 182], k: [60, 52, 48], e: OUTLINE },
    { H: [70, 52, 44], m: [30, 24, 22], n: [220, 200, 180], t: [30, 24, 22], l: [60, 44, 38], k: [24, 20, 18], e: [230, 230, 230] },
  ],
  chicken: [
    { W: [246, 244, 236], r: [220, 50, 50], y: [240, 180, 60], t: [220, 216, 206], e: OUTLINE },
    { W: [176, 110, 60], r: [220, 50, 50], y: [240, 180, 60], t: [120, 70, 40], e: OUTLINE },
  ],
};

const SHAPES: Record<AnimalKind, Frames> = { cow: COW, sheep: SHEEP, pig: PIG, horse: HORSE, chicken: CHICKEN };

export function animalVariants(kind: AnimalKind): number {
  return COATS[kind].length;
}

/** Two frames side by side, equal size. */
export function buildAnimalSheet(kind: AnimalKind, variant: number): HTMLCanvasElement {
  const pal = COATS[kind][variant % COATS[kind].length];
  const frames = SHAPES[kind].map((rows) => {
    const w = Math.max(...rows.map((r) => r.length));
    return Pix.from(rows.map((r) => r.padEnd(w, '.')), pal).outlined();
  });
  const fw = Math.max(...frames.map((f) => f.w)), fh = Math.max(...frames.map((f) => f.h));
  const c = makeCanvas(fw * 2, fh);
  const ctx = c.getContext('2d')!;
  frames.forEach((f, i) => ctx.drawImage(f.toCanvas(), i * fw, fh - f.h));
  return c;
}
