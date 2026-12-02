/**
 * Parametric architecture. A building is a small 3D model - box and cylinder volumes with roofs,
 * openings on particular walls, chimneys, porches - turned by some angle about the vertical axis.
 * The graphics code projects and rasterises it into a pixel-art sprite (see gfx/render3d.ts);
 * this module only designs the model and works out its footprint, collision and door.
 *
 * Units: pixels (16 per tile). Local axes before rotation: x east, y south (towards the viewer),
 * z up. A building's "front" is its south face. Pure and deterministic (only the given rng).
 */

export type RGB3 = [number, number, number];
export type WallMat = 'timber' | 'plank' | 'painted' | 'log' | 'stone' | 'brick' | 'adobe' | 'wood' | 'canvas' | 'forge' | 'barrel' | 'stripes' | 'glass';
export type RoofMat = 'tile' | 'thatch' | 'slate' | 'shingle' | 'moss' | 'flat' | 'canvas' | 'lead';
export type RoofKind = 'gable' | 'hip' | 'shed' | 'flat' | 'cone' | 'pyramid';

export interface Roof {
  kind: RoofKind;
  /** 0: ridge runs along x, 1: along y (gable/hip); for shed, the side that is low: 0 south, 1 east, 2 north, 3 west. */
  axis: number;
  rise: number;
  over: number;
  mat: RoofMat;
  tint: RGB3;
  /** Stripe colour for canvas awnings. */
  stripe?: RGB3;
}

export interface Vol {
  x: number; y: number; z: number; w: number; d: number; h: number;
  wall: WallMat; tint: RGB3;
  roof: Roof | null;
  /** Number of sides of a round tower (0 = box). */
  round?: number;
  /** Battlements along the top edge. */
  crenel?: boolean;
  /** Not a wall you bump into (posts of a porch, an awning, a balcony). */
  open?: boolean;
  /** Chimney: its top is where smoke comes out. */
  chimney?: boolean;
  /** The top is water (a well). */
  water?: boolean;
}

export type OpeningKind = 'flap' | 'door' | 'window' | 'shop' | 'arch' | 'gate' | 'loft' | 'stall' | 'rose' | 'slit' | 'sign' | 'bigdoor';
export interface Opening {
  vol: number;
  /** 0 south, 1 east, 2 north, 3 west; for round volumes the angle (radians) of the opening's centre. */
  face: number;
  u: number; v: number; w: number; h: number;
  kind: OpeningKind;
  shutter?: RGB3;
  /** Shop goods colours / sign colour. */
  colors?: RGB3[];
  flowers?: boolean;
}

export interface Model {
  vols: Vol[];
  open: Opening[];
  /** Rotation about the vertical axis, radians (0: front faces south). */
  angle: number;
  /** 0..1, how weathered. */
  wear: number;
  /** Windmill: the hub of the sails (local x, y, z). */
  sails?: [number, number, number];
  snow: boolean;
  seed: number;
  /** Placement, filled in by place(): footprint size in tiles, solid cells, door tile (relative to the box). */
  tw: number; th: number;
  /** Row strings of the solid mask, '#' solid. */
  mask: string[];
  door: [number, number];
  /** Local â†’ box transform: centre of the local footprint and of the tile box, in px. */
  lc: [number, number]; bc: [number, number];
}

type Rnd = () => number;
const pick = <T,>(r: Rnd, a: T[]): T => a[Math.floor(r() * a.length)];
const ri = (r: Rnd, a: number, b: number) => a + Math.floor(r() * (b - a + 1));

// ------------------------------------------------------------------ materials per style
const WALLS: Record<string, WallMat[]> = {
  meadow: ['timber', 'timber', 'plank', 'stone', 'painted'],
  forest: ['plank', 'log', 'timber', 'log'],
  snow: ['log', 'stone', 'plank'],
  desert: ['adobe', 'adobe', 'stone'],
  coast: ['painted', 'plank', 'stone'],
  town: ['timber', 'stone', 'brick', 'timber', 'painted'],
  mining: ['stone', 'stone', 'brick', 'plank'],
  farm: ['timber', 'plank', 'timber', 'stone'],
};
const ROOFS: Record<string, RoofMat[]> = {
  meadow: ['tile', 'tile', 'thatch', 'shingle'],
  forest: ['shingle', 'moss', 'thatch'],
  snow: ['slate', 'shingle'],
  desert: ['flat', 'flat', 'tile'],
  coast: ['slate', 'tile', 'shingle'],
  town: ['tile', 'slate', 'tile'],
  mining: ['slate', 'slate', 'shingle'],
  farm: ['thatch', 'thatch', 'tile', 'shingle'],
};
const REGION: Record<string, { walls: WallMat[]; roofs: RoofMat[]; roofTint?: RGB3[]; wallTint?: RGB3[] }> = {
  oakvale: { walls: ['timber', 'timber', 'brick'], roofs: ['tile'], roofTint: [[190, 72, 54], [176, 64, 50], [200, 88, 58]] },
  birchwood: { walls: ['painted', 'painted', 'timber'], roofs: ['slate'], roofTint: [[70, 96, 150], [84, 110, 160]], wallTint: [[232, 228, 216], [218, 214, 200], [204, 214, 224]] },
  goldwood: { walls: ['log', 'plank', 'log'], roofs: ['shingle'], roofTint: [[176, 92, 44], [156, 80, 42]] },
  pinewood: { walls: ['log', 'log', 'plank'], roofs: ['moss', 'shingle'], roofTint: [[66, 90, 60], [82, 70, 54]] },
  heath: { walls: ['stone', 'stone', 'timber'], roofs: ['thatch'], roofTint: [[172, 142, 82], [152, 126, 74]] },
  fen: { walls: ['plank', 'log'], roofs: ['thatch', 'moss'], roofTint: [[128, 118, 72], [108, 106, 66]] },
  highland: { walls: ['stone', 'stone', 'plank'], roofs: ['slate', 'shingle'], roofTint: [[96, 90, 104], [80, 84, 98]] },
  frost: { walls: ['log', 'stone'], roofs: ['slate'], roofTint: [[72, 82, 110], [90, 96, 118]] },
};
export const WALL_TINT: Record<WallMat, RGB3[]> = {
  timber: [[222, 206, 172], [210, 194, 160], [226, 214, 188]],
  plank: [[178, 128, 82], [164, 116, 74], [192, 144, 94]],
  painted: [[110, 140, 172], [204, 194, 172], [164, 92, 80], [128, 146, 118]],
  log: [[166, 118, 74], [152, 106, 66]],
  stone: [[170, 166, 160], [160, 152, 140], [182, 176, 168]],
  adobe: [[220, 184, 136], [208, 168, 120], [230, 200, 156]],
  brick: [[178, 92, 70], [160, 84, 66]],
  wood: [[138, 96, 60]],
  canvas: [[236, 228, 212]],
  forge: [[110, 104, 110]],
  barrel: [[164, 112, 66]],
  stripes: [[238, 232, 220]],
  glass: [[250, 220, 120]],
};
export const ROOF_TINT: Record<RoofMat, RGB3[]> = {
  tile: [[196, 70, 52], [214, 112, 56], [168, 60, 56], [190, 96, 70]],
  thatch: [[196, 160, 86], [180, 146, 76], [206, 174, 100]],
  slate: [[98, 110, 140], [88, 98, 122], [112, 116, 132]],
  shingle: [[150, 106, 70], [134, 96, 64], [166, 120, 78], [96, 132, 88], [84, 120, 98]],
  moss: [[112, 128, 86], [100, 116, 78]],
  flat: [[204, 170, 120]],
  canvas: [[236, 228, 212]],
  lead: [[96, 104, 118]],
};
const SHUTTERS: RGB3[] = [[82, 105, 74], [70, 90, 150], [150, 60, 50], [120, 84, 50], [200, 170, 70]];

export interface Style { base: string; region: string; snow: boolean }

/**
 * Sizes of things measured against a person, in logical units. Each is judged on its own (a door
 * must let a person through, a window sill sits at the waist, a fence reaches the chest), not by
 * scaling everything with one factor.
 */
export interface Proportions {
  name: string;
  /** Height of a grown person. */
  person: number;
  /** Ground-floor wall: base height and random extra; two storeys. */
  storey: [number, number]; storey2: number;
  /** Doors (w, h); a side door of a lean-to is this wide. */
  door: [number, number]; doorSide: number;
  /** Windows (w, h) small and big, sill heights on the ground and upper floor. */
  win: [number, number]; winBig: [number, number]; sill: number; sill2: number;
  /** House width (min, max, + per size class min, + per size class max) and depth (min, max, + per size). */
  houseW: [number, number, number, number]; houseD: [number, number, number];
  /** Wings: width min, max; depth min, max. */
  wing: [number, number, number, number];
  /** Lean-to: width min, max; wall height. */
  lean: [number, number, number];
  /** Porch: post height, width, depth. Balcony floor height. */
  porch: [number, number, number]; balcony: number;
  /** Inn and shop footprints (w min, max, d min, max); shop window (sill, height); awning height; sign height. */
  inn: [number, number, number, number]; shop: [number, number, number, number]; shopWin: [number, number]; awning: number; sign: number;
  /** Smithy: w min, max, d min, max, wall height; forge shed width min, max, height. */
  smithy: [number, number, number, number, number]; forgeShed: [number, number, number];
  /** Roof overhang min, max. */
  over: [number, number];
  /** Fence post height; well (curb radius, curb height, post height); barrel (diameter, height); crate (side, height); table height. */
  fence: number; well: [number, number, number]; barrel: [number, number]; crate: [number, number]; table: number;
}

/** The sizes the world was built with so far: a 16-unit person, compact houses. */
export const CLASSIC: Proportions = {
  name: 'classic', person: 16, storey: [20, 2], storey2: 34, door: [9, 16], doorSide: 8,
  win: [6, 8], winBig: [8, 9], sill: 6, sill2: 22,
  houseW: [34, 40, 4, 8], houseD: [24, 28, 2], wing: [18, 26, 18, 30], lean: [12, 18, 16],
  porch: [15, 19, 8], balcony: 18,
  inn: [50, 64, 30, 38], shop: [40, 52, 26, 32], shopWin: [3, 11], awning: 18, sign: 16,
  smithy: [30, 38, 24, 30, 24], forgeShed: [20, 26, 17], over: [4, 6],
  fence: 10.5, well: [7, 7, 19], barrel: [8, 9], crate: [9, 7], table: 7,
};

/**
 * Variant A (art at 32 px per tile, a person of 24Ă—44 px = 22 units, about 1.4 tiles): taller
 * storeys and doors a person walks through upright, windows with the sill at the waist, cottages of
 * 3.5â€“5.5 tiles, a fence to the chest, barrels and tables to the waist.
 */
export const PROPORTIONS_A: Proportions = {
  name: 'A', person: 22, storey: [30, 3], storey2: 54, door: [13, 26], doorSide: 11,
  win: [8, 11], winBig: [10, 12], sill: 9, sill2: 38,
  houseW: [56, 66, 6, 10], houseD: [38, 44, 3], wing: [30, 40, 28, 44], lean: [18, 26, 24],
  porch: [24, 28, 11], balcony: 30,
  inn: [84, 104, 46, 56], shop: [64, 82, 40, 48], shopWin: [5, 16], awning: 27, sign: 26,
  smithy: [48, 60, 38, 46, 32], forgeShed: [30, 38, 25], over: [5, 8],
  fence: 15, well: [9, 10, 28], barrel: [10, 12], crate: [10, 9], table: 10,
};

let P: Proportions = CLASSIC;
/** Choose the proportions new designs are made with. */
export function setProportions(p: Proportions): void { P = p; }
export const proportions = (): Proportions => P;

function materials(r: Rnd, st: Style): { wall: WallMat; wallTint: RGB3; roof: RoofMat; roofTint: RGB3 } {
  const reg = st.base !== 'desert' ? REGION[st.region] : undefined;
  const local = !!reg && r() < 0.75;
  const wall = pick(r, local ? reg!.walls : WALLS[st.base] ?? WALLS.meadow);
  const roof = pick(r, local ? reg!.roofs : ROOFS[st.base] ?? ROOFS.meadow);
  const wallTint = local && reg!.wallTint && wall === 'painted' ? pick(r, reg!.wallTint) : pick(r, WALL_TINT[wall]);
  const roofTint = reg?.roofTint && roof !== 'flat' ? pick(r, reg.roofTint) : pick(r, ROOF_TINT[roof]);
  return { wall, wallTint, roof, roofTint };
}

// ------------------------------------------------------------------ helpers for designs
/** Spread windows along a wall at irregular spacing, avoiding [skip0, skip1]. */
function windows(r: Rnd, out: Opening[], vol: number, face: number, len: number, v: number, size: [number, number], shutter: RGB3 | undefined, skip: [number, number][] = [], flowers = false): void {
  let u = ri(r, 4, 8);
  while (u + size[0] + 4 <= len) {
    const clash = skip.some(([a, b]) => u + size[0] + 2 > a && u - 2 < b);
    if (!clash && r() < 0.85) out.push({ vol, face, u, v, w: size[0], h: size[1], kind: 'window', shutter, flowers: flowers && r() < 0.6 });
    u += size[0] + ri(r, 6, 14);
  }
}

const faceLen = (v: Vol, f: number) => (f % 2 === 0 ? v.w : v.d);

function chimneyOn(r: Rnd, vols: Vol[], m: Vol, mat: WallMat): void {
  const top = m.h + (m.roof?.rise ?? 0);
  const kind = mat === 'brick' ? 'brick' : pick(r, ['stone', 'stone', 'brick', 'capped', 'slim'] as const);
  const cw = kind === 'slim' ? 4 : kind === 'stone' ? 7 : 6;
  const cx = m.x + ri(r, 4, Math.max(5, m.w - cw - 4)), cy = m.y + ri(r, 3, Math.max(4, m.d - cw - 3));
  const h = top - m.h + ri(r, 4, 8);
  const brick = kind === 'brick' || kind === 'slim';
  vols.push({ x: cx, y: cy, z: m.z + m.h - 2, w: cw, d: cw, h, wall: brick ? 'brick' : 'stone', tint: brick ? [176, 92, 68] : [164, 158, 150], roof: null, chimney: true, open: true });
  // a capped chimney: a stone slab on short corner posts
  if (kind === 'capped') vols.push({ x: cx - 1, y: cy - 1, z: m.z + m.h - 2 + h + 2, w: cw + 2, d: cw + 2, h: 1, wall: 'stone', tint: [150, 146, 140], roof: null, open: true });
}

function gableAxis(v: Vol): number { return v.w >= v.d ? 0 : 1; }

/** A second random stream for shape details, seeded from values the main stream already drew (it draws none itself). */
function shapeRng(w: number, d: number, h: number, a: RGB3, b: RGB3): Rnd {
  let s = (Math.imul(w, 73856093) ^ Math.imul(d, 19349663) ^ Math.imul(h, 83492791) ^ Math.imul(a[0] + a[1] * 7 + b[2] * 13, 2654435761)) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ designs
export type Kind = 'house' | 'inn' | 'shop' | 'smithy' | 'barn' | 'stable' | 'chapel' | 'guardhouse' | 'castle' | 'sawmill';

export interface DesignOpts {
  /** Rough size class 0 small .. 2 large. */
  size?: number;
  /** For shops: goods colours and awning colour; the trade's sign colour. */
  goods?: RGB3[]; awning?: RGB3 | null; sign?: RGB3; wall?: WallMat;
  /** Keep the plan simple (narrow lots). */
  simple?: boolean;
  /** Editor overrides: storeys, ground plan, roof material and colours. */
  floors?: 1 | 2;
  plan?: 'rect' | 'L' | 'T' | 'U';
  roof?: RoofMat;
  roofTint?: RGB3;
  wallTint?: RGB3;
}

/** Design a building of the given kind. Rotation and placement are applied by place(). */
export function design(r: Rnd, kind: Kind, st: Style, opts: DesignOpts = {}): Model {
  const vols: Vol[] = [], open: Opening[] = [];
  const m0 = materials(r, st);
  if (opts.wall) { m0.wall = opts.wall; if (!opts.wallTint && !WALL_TINT[m0.wall].some((t) => t === m0.wallTint)) m0.wallTint = WALL_TINT[m0.wall][0]; }
  if (opts.wallTint) m0.wallTint = opts.wallTint;
  if (opts.roof) { m0.roof = opts.roof; m0.roofTint = opts.roofTint ?? ROOF_TINT[opts.roof][0]; }
  else if (opts.roofTint) m0.roofTint = opts.roofTint;
  const flat = m0.roof === 'flat';
  const roofOf = (v: Vol, kindR?: RoofKind, rise?: number, mat = m0.roof, tint = m0.roofTint): Roof => {
    const k = kindR ?? (flat ? 'flat' : pick(r, ['gable', 'gable', 'hip', 'gable'] as RoofKind[]));
    const span = k === 'shed' ? v.d : gableAxis(v) === 0 ? v.d : v.w;
    return { kind: k, axis: k === 'shed' ? 0 : gableAxis(v), rise: k === 'flat' ? 0 : rise ?? Math.round(span * (0.32 + r() * 0.2)), over: k === 'flat' ? 0 : ri(r, P.over[0], P.over[1]), mat: k === 'flat' ? 'flat' : mat, tint };
  };
  const shutter = r() < 0.55 ? pick(r, SHUTTERS) : undefined;
  const size = opts.size ?? 1;

  const house = (floors: number, plan: string, w: number, d: number) => {
    const h = floors === 2 ? P.storey2 : P.storey[0] + ri(r, 0, P.storey[1]);
    const main: Vol = { x: 0, y: 0, z: 0, w, d, h, wall: opts.wall ?? m0.wall, tint: m0.wallTint, roof: null };
    main.roof = roofOf(main);
    vols.push(main);
    // The shape details below (two-material storeys, a jetty, an annex, dormers) draw from their own generator,
    // seeded by this house's size, so the main stream (and with it every world already generated) is unchanged.
    const q = shapeRng(w, d, h, main.tint, m0.roofTint);
    // only in the 32 px proportions (variant A): the 16 px game and its worlds stay exactly as they were
    const rich = P.name === 'A';
    const late: number[] = []; // volumes added here: their windows come from q too, after the main pass
    // two storeys are now and then built of two materials: a stone ground floor under a timbered or planked
    // upper floor, which may jut out a little over the front (a jetty). The roof sits on the upper floor.
    let roofIdx = 0, split = false;
    if (rich && floors === 2 && !flat && q() < 0.45) {
      const gh = P.storey[0] + 2;
      // the jetty only where the house keeps its tiles (a bigger footprint would crowd yards and fields)
      const j0 = q() < 0.5 ? ri(q, 3, 5) : 0, jetty = Math.ceil((d + j0) / 16) === Math.ceil(d / 16) ? j0 : 0, side = 0;
      const upperWall: WallMat = main.wall === 'stone' ? pick(q, ['timber', 'plank'] as WallMat[]) : main.wall;
      vols.push({ x: -side, y: 0, z: gh, w: w + 2 * side, d: d + jetty, h: h - gh, wall: upperWall, tint: upperWall === main.wall ? main.tint : pick(q, WALL_TINT[upperWall]), roof: main.roof });
      main.h = gh; main.wall = 'stone'; main.tint = pick(q, WALL_TINT.stone); main.roof = null;
      roofIdx = vols.length - 1; split = true; late.push(roofIdx);
    }
    // wings: L, T, U plans; the wing's ridge runs the other way and it is often a floor lower
    const wingH = r() < 0.5 ? h : P.storey[0];
    const wing = (x: number, y: number, ww: number, dd: number): number => {
      const v: Vol = { x, y, z: 0, w: ww, d: dd, h: wingH, wall: r() < 0.8 ? main.wall : pick(r, ['stone', 'plank', 'timber'] as WallMat[]), tint: main.tint, roof: null };
      v.roof = roofOf(v, flat ? 'flat' : r() < 0.75 ? 'gable' : 'hip');
      vols.push(v);
      return vols.length - 1;
    };
    const ww = ri(r, P.wing[0], P.wing[1]), wd = ri(r, P.wing[2], P.wing[3]);
    const DW = P.door[0], DH = P.door[1];
    let doorVol = 0, doorFace = 0, doorU = ri(r, 6, Math.max(7, w - DW - 7));
    const skip: Record<string, [number, number][]> = {};
    if (plan === 'L' || plan === 'U') {
      const left = plan === 'U' || r() < 0.5;
      const a = wing(left ? 0 : w - ww, d - 2, ww, wd);
      skip['0:0'] = [[left ? 0 : w - ww, left ? ww : w]];
      if (plan === 'U') { wing(w - ww, d - 2, ww, ri(r, P.wing[2] - 2, wd)); skip['0:0'].push([w - ww, w]); }
      // the door in the inner corner
      doorU = left ? ww + ri(r, 2, Math.max(3, w - ww - (plan === 'U' ? ww : 0) - DW - 3)) : ri(r, 3, Math.max(4, w - ww - DW - 3));
      void a;
    } else if (plan === 'T') {
      const back = r() < 0.5;
      const x = ri(r, 4, Math.max(5, w - ww - 4));
      wing(x, back ? -wd + 2 : d - 2, ww, wd);
      if (!back) { doorVol = vols.length - 1; doorFace = 0; doorU = ri(r, 4, Math.max(5, ww - DW - 3)); }
    } else if (rich && plan === 'rect' && !opts.simple && q() < 0.3) {
      // a lower annex against one end, its gable towards the front: a rect house that is not a plain box
      // (small, so a house still fits its plot: villages keep their yards and fields)
      const east = q() < 0.5, aw = ri(q, P.wing[0] - 8, P.wing[0]), ad = ri(q, Math.min(d - 4, P.wing[2] - 6), d - 4);
      const v: Vol = { x: east ? w - 2 : -aw + 2, y: ri(q, 0, Math.max(0, d - ad)), z: 0, w: aw, d: ad, h: P.storey[0] - 2, wall: q() < 0.7 ? main.wall : pick(q, ['stone', 'plank'] as WallMat[]), tint: main.tint, roof: null };
      v.roof = { kind: 'gable', axis: gableAxis(v), rise: Math.round((gableAxis(v) === 0 ? v.d : v.w) * (0.4 + q() * 0.15)), over: ri(q, P.over[0], P.over[1]), mat: m0.roof, tint: m0.roofTint };
      vols.push(v);
      late.push(vols.length - 1);
    }
    // a lean-to shed on one end
    if (!opts.simple && r() < 0.3) {
      const east = r() < 0.5, lw = ri(r, P.lean[0], P.lean[1]), ld = ri(r, P.lean[0] + 2, d - 2);
      const v: Vol = { x: east ? w - 1 : -lw + 1, y: ri(r, 0, d - ld), z: 0, w: lw, d: ld, h: P.lean[2], wall: pick(r, ['plank', 'wood', 'stone'] as WallMat[]), tint: pick(r, WALL_TINT.plank), roof: null };
      v.roof = { kind: 'shed', axis: east ? 1 : 3, rise: Math.round(P.lean[2] * 0.44), over: 2, mat: m0.roof === 'flat' ? 'flat' : m0.roof, tint: m0.roofTint };
      vols.push(v);
      if (r() < 0.6) open.push({ vol: vols.length - 1, face: 0, u: ri(r, 2, lw - P.doorSide - 2), v: 0, w: P.doorSide, h: DH - 3, kind: 'door' });
    }
    // door, windows on every face, sometimes a porch or a balcony
    const dv = vols[doorVol];
    open.push({ vol: doorVol, face: doorFace, u: doorU, v: 0, w: DW, h: DH, kind: 'door', shutter });
    const doorSkip: [number, number] = [doorU - 2, doorU + DW + 2];
    for (let k = 0; k < vols.length; k++) {
      const v = vols[k];
      if (v.chimney || v.h < P.storey[0] - 2 || late.includes(k)) continue;
      for (let f = 0; f < 4; f++) {
        const len = faceLen(v, f);
        const sk = [...(skip[`${k}:${f}`] ?? []), ...(k === doorVol && f === doorFace ? [doorSkip] : [])];
        const big = r() < 0.4;
        windows(r, open, k, f, len, P.sill, big ? P.winBig : P.win, shutter, sk, f === 0);
        // a two-material house's ground floor is no longer a full two storeys: its upper windows are drawn
        // (and thrown away, the upper floor has its own) so the main stream stays as it was
        if (v.h >= P.storey2 || (split && k === 0)) windows(r, split && k === 0 ? [] : open, k, f, len, P.sill2, P.win, shutter, f === 0 && k === doorVol ? [] : sk);
      }
    }
    if (r() < 0.32 && !flat) {
      // porch: posts and a little roof over the door
      const [ph, pw, pd] = P.porch, px = dv.x + doorU + Math.round(DW / 2) - Math.round(pw / 2);
      vols.push({ x: px, y: dv.y + dv.d, z: 0, w: 2, d: 2, h: ph, wall: 'wood', tint: [120, 80, 50], roof: null, open: true });
      vols.push({ x: px + pw - 2, y: dv.y + dv.d, z: 0, w: 2, d: 2, h: ph, wall: 'wood', tint: [120, 80, 50], roof: null, open: true });
      vols.push({ x: px, y: dv.y + dv.d - 1, z: ph, w: pw, d: pd, h: 1, wall: 'wood', tint: [120, 80, 50], roof: { kind: 'shed', axis: 0, rise: 4, over: 1, mat: m0.roof, tint: m0.roofTint }, open: true });
    } else if (h >= P.storey2 && r() < 0.35 && !split) {
      // balcony on the upper floor
      const bx = ri(r, 4, Math.max(5, w - 24));
      vols.push({ x: bx, y: d, z: P.balcony, w: 20, d: 6, h: 2, wall: 'wood', tint: [130, 90, 56], roof: null, open: true });
      vols.push({ x: bx, y: d + 5, z: P.balcony + 2, w: 20, d: 1, h: Math.round(P.person * 0.32), wall: 'wood', tint: [140, 98, 60], roof: null, open: true });
      open.push({ vol: 0, face: 0, u: bx + 6, v: P.balcony + 1, w: Math.min(DW, 8 + (DW - 9)), h: P.storey2 - P.balcony - 3, kind: 'door' });
    }
    // windows of the volumes added for the shape (upper floor, annex), from q
    for (const k of late) for (let f = 0; f < 4; f++) windows(q, open, k, f, faceLen(vols[k], f), P.sill, q() < 0.4 ? P.winBig : P.win, shutter, [], f === 0);
    // dormers on the front slope of a long gable roof: a little gabled box with a window
    const top = vols[roofIdx];
    if (rich && top.roof && top.roof.kind === 'gable' && top.roof.axis === 0 && top.w >= 44 && q() < 0.4) {
      const n = top.w >= 70 && q() < 0.5 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const dw = ri(q, 11, 14), dd = Math.round(top.d * 0.4), dh = Math.max(9, Math.round(top.roof.rise * 0.45));
        const dx = top.x + Math.round((top.w / (n + 1)) * (k + 1) - dw / 2) + ri(q, -3, 3);
        vols.push({ x: dx, y: top.y + top.d - dd - 1, z: top.z + top.h - 2, w: dw, d: dd, h: dh, wall: top.wall === 'stone' ? 'plank' : top.wall, tint: top.tint, roof: { kind: 'gable', axis: 1, rise: Math.round(dw * 0.45), over: 1, mat: top.roof.mat, tint: top.roof.tint } });
        open.push({ vol: vols.length - 1, face: 0, u: Math.round(dw / 2 - P.win[0] / 2), v: 2, w: P.win[0], h: Math.min(P.win[1], dh - 3), kind: 'window', shutter });
      }
    }
    // chimneys, not in a regular place (on the volume that carries the roof)
    if (!flat) for (let k = 0; k < (r() < 0.25 ? 2 : r() < 0.85 ? 1 : 0); k++) chimneyOn(r, vols, vols[k === 0 ? roofIdx : Math.min(vols.length - 1, 1)], main.wall);
    return { doorVol, doorFace };
  };

  switch (kind) {
    case 'house': {
      const floors = opts.floors ?? (r() < (size >= 2 ? 0.35 : size >= 1 ? 0.18 : 0.08) ? 2 : 1);
      const plan = opts.plan ?? (opts.simple ? 'rect' : pick(r, ['rect', 'rect', 'L', 'L', 'T', size >= 2 ? 'U' : 'L']));
      house(floors, plan, ri(r, P.houseW[0] + size * P.houseW[2], P.houseW[1] + size * P.houseW[3]), ri(r, P.houseD[0], P.houseD[1] + size * P.houseD[2]));
      break;
    }
    case 'inn': {
      house(opts.floors ?? 2, opts.plan ?? pick(r, ['L', 'T', 'rect']), ri(r, P.inn[0], P.inn[1]), ri(r, P.inn[2], P.inn[3]));
      open.push({ vol: 0, face: 0, u: 3, v: P.sign, w: 8, h: 8, kind: 'sign', colors: [[250, 210, 80]] });
      break;
    }
    case 'shop': {
      house(opts.floors ?? (r() < 0.5 ? 2 : 1), 'rect', ri(r, P.shop[0], P.shop[1]), ri(r, P.shop[2], P.shop[3]));
      const main = vols[0];
      const door = open.find((o) => o.kind === 'door' && o.vol === 0 && o.face === 0)!;
      // a wide shop window beside the door, an awning over the front, a hanging sign
      const left = door.u > main.w / 2, DWs = door.w;
      const wu = left ? 4 : door.u + DWs + 4, ww = left ? door.u - 9 : main.w - door.u - DWs - 8;
      for (let k = open.length - 1; k >= 0; k--) if (open[k].vol === 0 && open[k].face === 0 && open[k].kind === 'window' && open[k].v < P.storey[0]) open.splice(k, 1);
      if (ww >= 10) open.push({ vol: 0, face: 0, u: wu, v: P.shopWin[0], w: ww, h: P.shopWin[1], kind: 'shop', colors: opts.goods ?? [[230, 60, 60], [250, 200, 60], [120, 170, 90]] });
      if (opts.awning) vols.push({ x: 2, y: main.d, z: P.awning, w: main.w - 4, d: 7, h: 1, wall: 'canvas', tint: [236, 228, 212], roof: { kind: 'shed', axis: 0, rise: 4, over: 0, mat: 'canvas', tint: [236, 228, 212], stripe: opts.awning }, open: true });
      open.push({ vol: 0, face: 0, u: left ? door.u - 9 : door.u + DWs + 2, v: P.sign + 2, w: 8, h: 8, kind: 'sign', colors: [opts.sign ?? [200, 160, 90]] });
      break;
    }
    case 'smithy': {
      const w = ri(r, P.smithy[0], P.smithy[1]), d = ri(r, P.smithy[2], P.smithy[3]);
      const main: Vol = { x: 0, y: 0, z: 0, w, d, h: P.smithy[4], wall: 'stone', tint: [150, 146, 140], roof: null };
      main.roof = roofOf(main, flat ? 'flat' : 'gable', undefined, 'shingle', [96, 84, 80]);
      vols.push(main);
      // open forge shed on one side: posts, a lean-to roof, the hearth glowing
      const east = r() < 0.5, sw = ri(r, P.forgeShed[0], P.forgeShed[1]), shH = P.forgeShed[2];
      const sx = east ? w : -sw;
      vols.push({ x: sx + (east ? 1 : 0), y: d - 2, z: 0, w: 2, d: 2, h: shH, wall: 'wood', tint: [110, 72, 44], roof: null, open: true });
      vols.push({ x: sx + (east ? sw - 2 : 0), y: d - 2, z: 0, w: 2, d: 2, h: shH, wall: 'wood', tint: [110, 72, 44], roof: null, open: true });
      vols.push({ x: sx, y: 0, z: shH, w: sw, d, h: 1, wall: 'wood', tint: [110, 72, 44], roof: { kind: 'shed', axis: east ? 1 : 3, rise: 6, over: 2, mat: 'shingle', tint: [96, 84, 80] }, open: true });
      const hearth = Math.round(P.person / 2);
      vols.push({ x: sx + 4, y: 4, z: 0, w: 10, d: 8, h: hearth, wall: 'forge', tint: [110, 104, 110], roof: null });
      vols.push({ x: sx + 6, y: 4, z: hearth, w: 6, d: 6, h: shH + 9, wall: 'stone', tint: [130, 126, 130], roof: null, chimney: true, open: true });
      open.push({ vol: 0, face: 0, u: ri(r, 6, w - P.door[0] - 7), v: 0, w: P.door[0] + 1, h: P.door[1], kind: 'door' });
      windows(r, open, 0, east ? 3 : 1, d, P.sill + 2, [P.win[0], P.win[1] - 1], undefined);
      windows(r, open, 0, 0, w, P.sill + 2, [P.win[0], P.win[1] - 1], undefined, [[open[open.length - 1]?.u ?? 0, (open[open.length - 1]?.u ?? 0) + P.door[0] + 3]]);
      open.push({ vol: 0, face: 0, u: 2, v: P.sign + 1, w: 8, h: 8, kind: 'sign', colors: [[60, 60, 70]] });
      break;
    }
    case 'barn': {
      const along = r() < 0.5;
      const w = along ? ri(r, 56, 70) : ri(r, 40, 48), d = along ? ri(r, 36, 44) : ri(r, 52, 64);
      const tint = pick(r, [[168, 58, 50], [150, 70, 50], [120, 90, 60], [140, 110, 80]] as RGB3[]);
      const main: Vol = { x: 0, y: 0, z: 0, w, d, h: 26, wall: 'painted', tint, roof: null };
      const bm: RoofMat = st.snow ? 'slate' : pick(r, ['shingle', 'thatch', 'tile', 'thatch'] as RoofMat[]);
      main.roof = { kind: r() < 0.7 ? 'gable' : 'hip', axis: along ? 0 : 1, rise: Math.round((along ? d : w) * 0.46), over: 5, mat: bm, tint: pick(r, ROOF_TINT[bm]) };
      vols.push(main);
      open.push({ vol: 0, face: 0, u: Math.round(w / 2) - 11, v: 0, w: 22, h: 21, kind: 'bigdoor' });
      if (!along) open.push({ vol: 0, face: 0, u: Math.round(w / 2) - 5, v: 26, w: 10, h: 8, kind: 'loft' });
      if (r() < 0.6) { vols.push({ x: -16, y: 6, z: 0, w: 17, d: d - 12, h: 16, wall: 'plank', tint: pick(r, WALL_TINT.plank), roof: { kind: 'shed', axis: 3, rise: 8, over: 2, mat: 'shingle', tint: [110, 84, 64] } }); }
      break;
    }
    case 'stable': {
      const w = ri(r, 54, 68), d = ri(r, 26, 30);
      const main: Vol = { x: 0, y: 0, z: 0, w, d, h: 22, wall: 'plank', tint: pick(r, WALL_TINT.plank), roof: null };
      main.roof = roofOf(main, r() < 0.5 ? 'gable' : 'hip', ri(r, 11, 14));
      main.roof.over = 6;
      vols.push(main);
      for (let u = 4; u + 14 <= w - 2; u += 17) open.push({ vol: 0, face: 0, u, v: 0, w: 14, h: 16, kind: 'stall' });
      break;
    }
    case 'sawmill': {
      const w = ri(r, 54, 62), d = ri(r, 30, 36);
      for (const x of [0, Math.round(w / 2) - 1, w - 3]) for (const y of [0, d - 3]) vols.push({ x, y, z: 0, w: 3, d: 3, h: 20, wall: 'wood', tint: [110, 72, 44], roof: null, open: true });
      vols.push({ x: 0, y: 0, z: 20, w, d, h: 1, wall: 'wood', tint: [110, 72, 44], roof: { kind: 'gable', axis: 0, rise: 12, over: 3, mat: pick(r, ['shingle', 'moss'] as RoofMat[]), tint: [112, 84, 60] } });
      vols.push({ x: 6, y: 10, z: 0, w: w - 14, d: 10, h: 5, wall: 'log', tint: [150, 104, 64], roof: null });
      break;
    }
    case 'chapel': {
      const w = ri(r, 26, 32), d = ri(r, 48, 60);
      const stone: RGB3 = st.base === 'desert' ? [222, 196, 150] : [176, 172, 168];
      const nave: Vol = { x: 0, y: 0, z: 0, w, d, h: 30, wall: 'stone', tint: stone, roof: { kind: 'gable', axis: 1, rise: Math.round(w * 0.62), over: 4, mat: 'slate', tint: st.snow ? [80, 92, 120] : pick(r, [[80, 92, 120], [168, 60, 56], [96, 84, 80]] as RGB3[]) } };
      vols.push(nave);
      const tw = 16, front = r() < 0.6;
      const tower: Vol = { x: front ? Math.round(w / 2 - tw / 2) : (r() < 0.5 ? -tw + 4 : w - 4), y: front ? d - 4 : ri(r, 6, d - 20), z: 0, w: tw, d: tw, h: ri(r, 50, 64), wall: 'stone', tint: stone, roof: { kind: 'pyramid', axis: 0, rise: ri(r, 18, 26), over: 2, mat: 'slate', tint: nave.roof!.tint } };
      vols.push(tower);
      if (front) open.push({ vol: 1, face: 0, u: 3, v: 0, w: 10, h: 18, kind: 'arch' });
      else open.push({ vol: 0, face: 0, u: Math.round(w / 2) - 5, v: 0, w: 10, h: 18, kind: 'arch' });
      open.push({ vol: 1, face: 0, u: 5, v: tower.h - 16, w: 6, h: 8, kind: 'slit' });
      open.push({ vol: 0, face: 0, u: Math.round(w / 2) - 5, v: 21, w: 10, h: 10, kind: 'rose', colors: [[200, 60, 80], [70, 110, 200], [240, 200, 80]] });
      for (const f of [1, 3]) for (let v = 8; v < d - 8; v += 12) open.push({ vol: 0, face: f, u: v, v: 9, w: 4, h: 14, kind: 'slit' });
      break;
    }
    case 'guardhouse': {
      const w = ri(r, 28, 36), d = ri(r, 24, 28);
      const main: Vol = { x: 0, y: 0, z: 0, w, d, h: 24, wall: 'stone', tint: [178, 170, 160], roof: null };
      main.roof = roofOf(main, 'hip', undefined, 'slate', pick(r, [[96, 66, 64], [80, 88, 112]] as RGB3[]));
      vols.push(main);
      if (r() < 0.6) vols.push({ x: w - 12, y: -4, z: 0, w: 14, d: 14, h: 40, wall: 'stone', tint: [160, 156, 152], roof: null, crenel: true });
      open.push({ vol: 0, face: 0, u: ri(r, 4, w - 14), v: 0, w: 9, h: 16, kind: 'door' });
      for (const f of [0, 1, 3]) windows(r, open, 0, f, faceLen(main, f), 9, [4, 8], [150, 40, 46], f === 0 ? [[open[0].u - 2, open[0].u + 11]] : []);
      break;
    }
    case 'castle': return designCastle(r, st);
  }
  return finish(r, vols, open, st);
}

function finish(r: Rnd, vols: Vol[], open: Opening[], st: Style): Model {
  return { vols, open, angle: 0, wear: 0.2 + r() * 0.6, snow: st.snow, seed: Math.floor(r() * 1e9), tw: 0, th: 0, mask: [], door: [0, 0], lc: [0, 0], bc: [0, 0] };
}

/**
 * A castle that is not one front: wings round an inner court, a keep, round and square towers of
 * different heights and girths placed unevenly, a gatehouse with its own towers, battlements.
 * Fits in a 12x8 tile box (192x128 px) with the gate facing south.
 */
function designCastle(r: Rnd, st: Style): Model {
  const vols: Vol[] = [], open: Opening[] = [];
  const stone: RGB3 = pick(r, [[176, 172, 168], [168, 160, 150], [186, 180, 170], [160, 160, 168]] as RGB3[]);
  const roofMat: RoofMat = r() < 0.7 ? 'slate' : 'tile';
  const roofTint: RGB3 = roofMat === 'slate' ? pick(r, [[70, 84, 120], [86, 98, 128], [96, 84, 110]] as RGB3[]) : pick(r, [[176, 64, 52], [160, 72, 60]] as RGB3[]);
  const W = 188, D = 120;
  const add = (v: Vol) => { vols.push(v); return vols.length - 1; };
  const wingRoof = (axis: number, span: number): Roof => ({ kind: r() < 0.75 ? 'gable' : 'hip', axis, rise: Math.round(span * 0.6), over: 2, mat: roofMat, tint: roofTint });
  const layout = pick(r, ['court', 'keep', 'L', 'twin', 'court']);
  const wing = (x: number, y: number, w: number, d: number, h: number, axis: number) => { const v = add({ x, y, z: 0, w, d, h, wall: 'stone', tint: stone, roof: null }); vols[v].roof = wingRoof(axis, axis === 0 ? d : w); return v; };
  const keep = (x: number, y: number, w: number, d: number, h: number) => add({ x, y, z: 0, w, d, h, wall: 'stone', tint: stone, roof: r() < 0.5 ? { kind: 'hip', axis: 0, rise: ri(r, 18, 26), over: 2, mat: roofMat, tint: roofTint } : null, crenel: true });
  const backX = ri(r, 10, 30), backD = ri(r, 26, 34);
  let backW = W - backX - ri(r, 10, 30);
  if (layout === 'court') {
    // a palace round an inner court: back wing, one or two side wings, a keep on the back
    wing(backX, 4, backW, backD, ri(r, 44, 56), 0);
    if (r() < 0.85) wing(backX - 6, backD, ri(r, 24, 30), ri(r, 40, 80), ri(r, 34, 48), 1);
    if (r() < 0.7) { const ew = ri(r, 22, 28); wing(backX + backW - ew + 6, backD, ew, ri(r, 30, 80), ri(r, 30, 44), 1); }
    const kw = ri(r, 34, 46); keep(ri(r, backX, backX + backW - kw), 0, kw, ri(r, 34, 42), ri(r, 78, 96));
  } else if (layout === 'keep') {
    // a mighty keep standing alone in a bailey, a hall leaning against one side
    const kw = ri(r, 54, 70), kx = ri(r, 30, W - kw - 30);
    keep(kx, ri(r, 4, 14), kw, ri(r, 44, 54), ri(r, 96, 120));
    const left = r() < 0.5, hw = ri(r, 40, 60);
    wing(left ? kx - hw + 6 : kx + kw - 6, ri(r, 20, 30), hw, ri(r, 24, 30), ri(r, 30, 40), 0);
    backW = kw;
  } else if (layout === 'L') {
    // two ranges meeting at a corner tower, open to the court on the other side
    const west = r() < 0.5;
    wing(backX, 4, backW, backD, ri(r, 40, 54), 0);
    wing(west ? backX - 4 : backX + backW - 28, backD, 28, ri(r, 50, 70), ri(r, 40, 54), 1);
    const kw = ri(r, 30, 38); keep(west ? backX - 8 : backX + backW - kw + 8, 0, kw, kw, ri(r, 80, 100));
  } else {
    // twin keeps joined by a long hall
    const kw = ri(r, 30, 36);
    keep(ri(r, 14, 24), ri(r, 0, 8), kw, ri(r, 30, 36), ri(r, 76, 92));
    keep(W - kw - ri(r, 14, 24), ri(r, 0, 12), kw, ri(r, 30, 36), ri(r, 64, 100));
    wing(ri(r, 40, 50), ri(r, 10, 16), W - 2 * ri(r, 40, 50), ri(r, 24, 30), ri(r, 40, 52), 0);
  }
  // fortification: a front curtain with a gatehouse somewhere along it, sometimes a lower outer wall in front
  const twoLines = r() < 0.4;
  const fy = twoLines ? D - 34 : D - 16;
  const gx = ri(r, 50, W - 90), gw = ri(r, 34, 42);
  add({ x: 8, y: fy, z: 0, w: gx - 8, d: 10, h: twoLines ? 36 : 30, wall: 'stone', tint: stone, roof: null, crenel: true });
  add({ x: gx + gw, y: fy, z: 0, w: W - 8 - gx - gw, d: 10, h: twoLines ? 36 : 30, wall: 'stone', tint: stone, roof: null, crenel: true });
  const gateKind = pick(r, ['tall', 'wide', 'tower']);
  const gate = add({ x: gx, y: fy - 8, z: 0, w: gw, d: 22, h: gateKind === 'tower' ? 64 : gateKind === 'tall' ? 50 : 42, wall: 'stone', tint: stone, roof: gateKind === 'tower' ? { kind: 'pyramid', axis: 0, rise: 20, over: 2, mat: roofMat, tint: roofTint } : null, crenel: gateKind !== 'tower' });
  if (twoLines) {
    // the outer, lower ring of the barbican with its own small gate in line with the inner one
    const ox = gx + ri(r, -16, 16);
    add({ x: 4, y: D - 12, z: 0, w: ox - 4, d: 8, h: 20, wall: 'stone', tint: stone, roof: null, crenel: true });
    add({ x: ox + 26, y: D - 12, z: 0, w: W - 4 - ox - 26, d: 8, h: 20, wall: 'stone', tint: stone, roof: null, crenel: true });
    const og = add({ x: ox, y: D - 16, z: 0, w: 26, d: 14, h: 28, wall: 'stone', tint: stone, roof: null, crenel: true });
    open.push({ vol: og, face: 0, u: 6, v: 0, w: 14, h: 18, kind: 'gate' });
  }
  open.push({ vol: gate, face: 0, u: Math.round(gw / 2) - 8, v: 0, w: 16, h: 24, kind: 'gate' });
  open.push({ vol: gate, face: 0, u: Math.round(gw / 2) - 6, v: 32, w: 4, h: 7, kind: 'slit' });
  open.push({ vol: gate, face: 0, u: Math.round(gw / 2) + 2, v: 32, w: 4, h: 7, kind: 'slit' });
  // side curtain walls
  if (layout !== 'L' || r() < 0.5) add({ x: 4, y: 30, z: 0, w: 10, d: fy - 30, h: 30, wall: 'stone', tint: stone, roof: null, crenel: true });
  add({ x: W - 14, y: 30, z: 0, w: 10, d: fy - 30, h: 30, wall: 'stone', tint: stone, roof: null, crenel: true });
  // towers: corners always, sizes and roofs all different; a square bastion now and then
  const tower = (cx0: number, cy0: number, rad: number, h: number) => {
    const cx = Math.max(rad + 1, Math.min(W - rad - 1, cx0)), cy = Math.max(rad + 1, Math.min(D - rad - 1, cy0));
    const square = r() < 0.25;
    const roof: Roof | null = r() < 0.6 ? { kind: square ? 'pyramid' : 'cone', axis: 0, rise: Math.round(rad * (1.4 + r())), over: 2, mat: roofMat, tint: roofTint } : null;
    const v = add({ x: cx - rad, y: cy - rad, z: 0, w: rad * 2, d: rad * 2, h, wall: 'stone', tint: stone, roof, round: square ? 0 : 14, crenel: !roof });
    for (let k = 0; k < 2; k++) open.push({ vol: v, face: square ? 0 : Math.PI / 2 + (k - 0.5) * 0.7, u: square ? rad - 2 : 0, v: Math.round(h * (0.35 + k * 0.3)), w: 4, h: 7, kind: 'slit' });
  };
  tower(ri(r, 10, 16), fy + 4, ri(r, 11, 15), ri(r, 50, 66));
  tower(W - ri(r, 10, 16), fy + 4, ri(r, 10, 14), ri(r, 44, 70));
  tower(ri(r, 12, 18), ri(r, 20, 30), ri(r, 10, 13), ri(r, 54, 76));
  tower(W - ri(r, 12, 18), ri(r, 18, 30), ri(r, 12, 16), ri(r, 60, 84));
  if (gateKind !== 'tower') { tower(gx - 4, fy + 4, ri(r, 7, 9), ri(r, 52, 60)); tower(gx + gw + 4, fy + 4, ri(r, 7, 9), ri(r, 48, 62)); }
  if (r() < 0.5) tower(ri(r, 20, W - 20), ri(r, 36, fy - 10), ri(r, 6, 9), ri(r, 40, 70)); // a stair turret in the court
  if (r() < 0.6) tower(ri(r, backX + 20, backX + Math.max(21, backW - 20)), ri(r, 8, 16), ri(r, 7, 10), ri(r, 90, 110));
  // windows on the wings facing the court
  for (let k = 0; k < 3 && k < vols.length; k++) {
    const v = vols[k];
    if (v.round) continue;
    for (const f of [0, 1, 3]) windows(r, open, k, f, faceLen(v, f), Math.round(v.h * 0.45), [5, 9], undefined);
  }
  const m = finish(r, vols, open, st);
  m.wear = 0.3 + r() * 0.4;
  return m;
}

// ------------------------------------------------------------------ placement
/**
 * The camera: one orthographic view for every building. After a building is turned about the
 * vertical axis, ground depth (y) is drawn at FORE of its length and heights (z) at full length,
 * so screen y = yÂ·FORE â’ z. Vertical edges stay vertical, proportions stay the same at any turn.
 */
export const FORE = 0.64;
export interface Placed { tw: number; th: number; mask: string[]; door: [number, number] }

const rot = (x: number, y: number, a: number): [number, number] => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

/** Local footprint corners of a volume (with roof overhang if asked). */
function corners(v: Vol, withOver: boolean): [number, number][] {
  const o = withOver && v.roof ? v.roof.over : 0;
  return [[v.x - o, v.y - o], [v.x + v.w + o, v.y - o], [v.x + v.w + o, v.y + v.d + o], [v.x - o, v.y + v.d + o]];
}

/**
 * Turn the model by `angle`, find its tile box, the solid tiles under its walls and the tile in
 * front of its door. Mutates and returns the model.
 */
export function place(m: Model, angle: number, fixed?: [number, number]): Model {
  m.angle = angle;
  const solid = m.vols.filter((v) => !v.open);
  const all = m.vols;
  let lx0 = Infinity, ly0 = Infinity, lx1 = -Infinity, ly1 = -Infinity;
  for (const v of all) for (const [x, y] of corners(v, false)) { lx0 = Math.min(lx0, x); ly0 = Math.min(ly0, y); lx1 = Math.max(lx1, x); ly1 = Math.max(ly1, y); }
  const lc: [number, number] = [(lx0 + lx1) / 2, (ly0 + ly1) / 2];
  // rotated extents of the walls (overhangs may poke out a little; the sprite allows for it)
  let ex0 = Infinity, ey0 = Infinity, ex1 = -Infinity, ey1 = -Infinity;
  for (const v of all) for (const [x, y] of corners(v, false)) {
    const [rx, ry0] = rot(x - lc[0], y - lc[1], angle);
    const ry = ry0 * FORE;
    ex0 = Math.min(ex0, rx); ey0 = Math.min(ey0, ry); ex1 = Math.max(ex1, rx); ey1 = Math.max(ey1, ry);
  }
  // re-centre so the turned building sits in the middle of its tile box
  const [mx, my] = rot((ex0 + ex1) / 2, (ey0 + ey1) / 2 / FORE, -angle);
  lc[0] += mx; lc[1] += my;
  const tw = fixed ? fixed[0] : Math.max(1, Math.ceil((ex1 - ex0) / 16)), th = fixed ? fixed[1] : Math.max(1, Math.ceil((ey1 - ey0) / 16));
  const bc: [number, number] = [tw * 8, th * 8];
  // a tile is solid when most of it lies under a wall volume
  const inVol = (px: number, py: number) => {
    const [x, y] = rot(px - bc[0], (py - bc[1]) / FORE, -angle);
    const qx = x + lc[0], qy = y + lc[1];
    return solid.some((v) => qx >= v.x && qx <= v.x + v.w && qy >= v.y && qy <= v.y + v.d);
  };
  const mask: string[] = [];
  for (let ty = 0; ty < th; ty++) {
    let row = '';
    for (let tx = 0; tx < tw; tx++) {
      let n = 0;
      for (const [sx, sy] of [[4, 4], [12, 4], [4, 12], [12, 12], [8, 8]]) if (inVol(tx * 16 + sx, ty * 16 + sy)) n++;
      row += n >= 3 ? '#' : '.';
    }
    mask.push(row);
  }
  // the door: a step out from the middle of the door along the wall's outward normal
  const d = m.open.find((o) => o.kind === 'door' || o.kind === 'gate' || o.kind === 'arch' || o.kind === 'bigdoor') ?? m.open[0];
  let door: [number, number] = [Math.floor(tw / 2), th];
  if (d && !m.vols[d.vol].round) {
    const v = m.vols[d.vol];
    const c = d.u + d.w / 2;
    const [px, py, nx, ny] = d.face === 0 ? [v.x + c, v.y + v.d, 0, 1] : d.face === 1 ? [v.x + v.w, v.y + v.d - c, 1, 0] : d.face === 2 ? [v.x + v.w - c, v.y, 0, -1] : [v.x, v.y + c, -1, 0];
    // the stretch of wall the door is set in is always solid
    {
      const [rx, ry] = rot(px - nx * 3 - lc[0], py - ny * 3 - lc[1], angle);
      const tx = Math.floor((rx + bc[0]) / 16), ty = Math.floor((ry * FORE + bc[1]) / 16);
      if (tx >= 0 && ty >= 0 && tx < tw && ty < th) mask[ty] = mask[ty].slice(0, tx) + '#' + mask[ty].slice(tx + 1);
    }
    for (let step = 6; step <= 30; step += 4) {
      const [rx, ry] = rot(px + nx * step - lc[0], py + ny * step - lc[1], angle);
      const tx = Math.floor((rx + bc[0]) / 16), ty = Math.floor((ry * FORE + bc[1]) / 16);
      const inside = tx >= 0 && ty >= 0 && tx < tw && ty < th;
      if (!inside || mask[ty][tx] === '.') { door = [tx, ty]; break; }
    }
  }
  Object.assign(m, { tw, th, mask, door, lc, bc });
  return m;
}

/** Snap an angle to the steps buildings are drawn at (15Â°), so edges stay clean. */
export function snapAngle(a: number): number {
  const s = Math.PI / 12;
  return Math.round(a / s) * s;
}

/** How each trade dresses its shop front. */
export const TRADE_LOOK: Record<string, { awning: RGB3 | null; goods: RGB3[]; sign: RGB3; wall?: WallMat }> = {
  general: { awning: [204, 56, 52], goods: [[176, 128, 78], [230, 60, 60], [250, 200, 60]], sign: [206, 160, 100] },
  armorer: { awning: [80, 84, 100], goods: [[190, 192, 204], [150, 154, 166], [170, 40, 46]], sign: [190, 192, 204], wall: 'stone' },
  weapons: { awning: [120, 40, 40], goods: [[226, 230, 238], [150, 154, 166]], sign: [226, 230, 238], wall: 'stone' },
  alchemist: { awning: [90, 50, 130], goods: [[110, 220, 140], [220, 90, 200], [90, 170, 240]], sign: [110, 220, 140] },
  bakery: { awning: [220, 150, 40], goods: [[236, 186, 110], [196, 130, 60]], sign: [236, 186, 110] },
  butcher: { awning: [170, 50, 50], goods: [[214, 90, 80], [240, 230, 214]], sign: [214, 90, 80] },
  tailor: { awning: [66, 112, 210], goods: [[200, 60, 80], [80, 120, 200], [230, 200, 90]], sign: [200, 60, 80] },
  jeweler: { awning: null, goods: [[250, 214, 90], [140, 200, 250], [230, 80, 120]], sign: [140, 200, 250], wall: 'stone' },
  books: { awning: [60, 90, 70], goods: [[150, 40, 50], [50, 70, 140], [214, 200, 170]], sign: [150, 40, 50], wall: 'timber' },
  herbalist: { awning: [82, 132, 86], goods: [[120, 190, 90], [200, 120, 200]], sign: [120, 190, 90], wall: 'plank' },
  fletcher: { awning: [140, 110, 60], goods: [[176, 128, 78], [220, 220, 200]], sign: [220, 220, 200], wall: 'plank' },
  bank: { awning: null, goods: [[250, 214, 90], [190, 140, 40]], sign: [250, 214, 90], wall: 'stone' },
  guild: { awning: [150, 40, 46], goods: [[226, 230, 238], [250, 200, 70]], sign: [250, 200, 70], wall: 'timber' },
};

// ------------------------------------------------------------------ small structures
/**
 * Models for the smaller things of a settlement - market stalls, tents, lean-tos and sheds,
 * fences, watchtowers, guardhouses - sized to the tile box they were given. Instances of the same
 * kind and variant share one model so their sprites are drawn once.
 */
/** How a fence run ends: in the open, against a gate post, or joined to the next run. */
export type FenceEnd = 'open' | 'gate' | 'join';
export interface PropOpts { ends?: [FenceEnd, FenceEnd]; vertical?: boolean; /** Tiles of a fence run where another run meets it (stout corner posts). */ corners?: number[] }

export function propModel(kind: string, w: number, h: number, variant: number, theme: string | undefined, angle = 0, box: [number, number] = [w, h], opts: PropOpts = {}): Model | null {
  const r = (() => { let a = (variant * 2654435761 + kind.length * 97 + w * 31 + h * 7) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
  const W = w * 16, D = (h * 16) / FORE;
  const vols: Vol[] = [], open: Opening[] = [];
  const wood: RGB3 = [138, 96, 60];
  const post = (x: number, y: number, hgt: number) => vols.push({ x, y, z: 0, w: 2, d: 2, h: hgt, wall: 'wood', tint: wood, roof: null, open: true });
  switch (kind) {
    case 'stall': {
      const stripe: RGB3 = pick(r, [[204, 56, 52], [66, 112, 210], [82, 132, 86], [220, 150, 40]]);
      vols.push({ x: 2, y: D * 0.45, z: 0, w: W - 4, d: D * 0.4, h: 7, wall: 'plank', tint: [168, 120, 76], roof: null });
      open.push({ vol: 0, face: 0, u: 1, v: 3, w: W - 6, h: 3, kind: 'shop', colors: [[230, 60, 60], [250, 200, 60], [120, 170, 90], [240, 140, 60]] });
      post(1, 2, 15); post(W - 3, 2, 15); post(1, D - 3, 13); post(W - 3, D - 3, 13);
      vols.push({ x: 0, y: 0, z: 13, w: W, d: D, h: 1, wall: 'canvas', tint: [236, 228, 212], roof: { kind: 'shed', axis: 0, rise: 4, over: 1, mat: 'canvas', tint: [236, 228, 212], stripe }, open: true });
      break;
    }
    case 'tent': {
      const mil = theme === 'military', bandit = theme === 'bandit';
      const cloth: RGB3 = mil ? [236, 230, 214] : bandit ? pick(r, [[110, 94, 78], [116, 76, 64], [90, 98, 74]]) : pick(r, [[196, 170, 120], [127, 137, 98], [170, 90, 70]]);
      const tw = Math.min(W - 2, w > 1 ? 30 : 20), td = Math.min(D - 2, 20);
      vols.push({ x: (W - tw) / 2, y: (D - td) / 2, z: 0, w: tw, d: td, h: 3, wall: 'canvas', tint: cloth, roof: { kind: w > 1 ? 'gable' : 'pyramid', axis: 1, rise: w > 1 ? 14 : 15, over: 1, mat: 'canvas', tint: cloth, stripe: mil ? [190, 40, 50] : undefined } });
      open.push({ vol: 0, face: 0, u: tw / 2 - 3, v: 0, w: 6, h: 3, kind: 'flap', colors: [bandit || mil ? [250, 170, 70] : [60, 40, 36]] });
      break;
    }
    case 'leanto': case 'shed': {
      const back: Vol = { x: 1, y: 1, z: 0, w: W - 2, d: D * 0.55, h: kind === 'shed' ? 16 : 13, wall: 'plank', tint: pick(r, [[178, 128, 82], [164, 116, 74]]), roof: null };
      back.roof = { kind: 'shed', axis: 0, rise: 6, over: 2, mat: pick(r, ['shingle', 'thatch', 'moss'] as RoofMat[]), tint: pick(r, [[146, 102, 68], [190, 156, 86], [112, 128, 86]]) };
      vols.push(back);
      if (kind === 'shed') open.push({ vol: 0, face: 0, u: 3, v: 0, w: 9, h: 13, kind: 'door' });
      else { post(2, D * 0.55, 12); post(W - 4, D * 0.55, 12); }
      break;
    }
    case 'fence': case 'fencev': {
      // a post-and-rail fence on the tile grid: one post in the middle of every tile (corners and ends
      // stouter, with a cap), two rails between them; a joined end runs its rails into the neighbour's
      // post, an end at a gate stops in the gate post on the shared edge, nothing sticks out
      const along = kind === 'fence';
      const len = along ? W : D, unit = along ? 16 : 16 / FORE, half = unit / 2;
      const c = along ? D / 2 : W / 2;
      const [e0, e1] = opts.ends ?? ['open', 'open'];
      const stout = new Set(opts.corners ?? []);
      const n = Math.max(1, Math.round(len / unit));
      const wood: RGB3 = [138, 96, 60], cap: RGB3 = [168, 122, 78], rail: RGB3 = [178, 130, 82];
      for (let k = 0; k < n; k++) {
        const q = half + k * unit;
        const big = stout.has(k) || (k === 0 && e0 === 'open') || (k === n - 1 && e1 === 'open');
        const sz = big ? 4 : 3, hgt = (big ? 12 : 10.5) * (P.fence / 10.5);
        const at = (s2: number) => (along ? { x: q - s2 / 2, y: c - s2 / 2 } : { x: c - s2 / 2, y: q - s2 / 2 });
        vols.push({ ...at(sz), z: 0, w: sz, d: sz, h: hgt, wall: 'log', tint: big ? [124, 86, 54] : wood, roof: null });
        if (big) vols.push({ ...at(sz + 1), z: hgt, w: sz + 1, d: sz + 1, h: 1, wall: 'plank', tint: cap, roof: null, open: true });
      }
      const r0 = e0 === 'join' ? -half : e0 === 'gate' ? 0 : half, r1 = e1 === 'join' ? len + half : e1 === 'gate' ? len : len - half;
      // seen from above, a north-south run shows its rails edge-on as one thin line between the posts
      if (r1 > r0) for (const z of [3.5 * (P.fence / 10.5), 7.5 * (P.fence / 10.5)])
        vols.push(along ? { x: r0, y: c - 0.6, z, w: r1 - r0, d: 1.2, h: 1.5, wall: 'plank', tint: rail, roof: null, open: true }
          : { x: c - 0.5, y: r0, z, w: 1, d: r1 - r0, h: 1.5, wall: 'plank', tint: rail, roof: null, open: true });
      break;
    }
    case 'gate': {
      // a farm gateway: two stout capped posts on the tile edges, the way between them open; across
      // an east-west fence a crossbeam joins them (seen from above, a north-south one would only
      // repeat the fence line, so there the two posts alone mark the opening)
      const v = !!opts.vertical, len = v ? D : W, c = v ? W / 2 : D / 2;
      const gp = (q: number) => {
        vols.push(v ? { x: c - 2, y: q, z: 0, w: 4, d: 4, h: 15, wall: 'log', tint: [124, 86, 54], roof: null } : { x: q, y: c - 2, z: 0, w: 4, d: 4, h: 16, wall: 'log', tint: [124, 86, 54], roof: null });
        vols.push(v ? { x: c - 2.5, y: q - 0.5, z: 15, w: 5, d: 5, h: 1, wall: 'plank', tint: [168, 122, 78], roof: null, open: true } : { x: q - 0.5, y: c - 2.5, z: 16, w: 5, d: 5, h: 1, wall: 'plank', tint: [168, 122, 78], roof: null, open: true });
      };
      gp(-1.5); gp(len - 2.5);
      if (!v) vols.push({ x: -1, y: c - 1, z: 14, w: len + 1, d: 2, h: 2, wall: 'plank', tint: [176, 128, 82], roof: null, open: true });
      break;
    }
    case 'watchtower': {
      const sz = Math.min(W - 2, 15);
      vols.push({ x: (W - sz) / 2, y: (D - sz) / 2, z: 0, w: sz, d: sz, h: 46, wall: 'stone', tint: [180, 174, 166], roof: null, crenel: true });
      open.push({ vol: 0, face: 0, u: sz / 2 - 2, v: 24, w: 3, h: 7, kind: 'slit' });
      open.push({ vol: 0, face: 0, u: sz / 2 - 3, v: 0, w: 6, h: 11, kind: 'door' });
      break;
    }
    case 'well': {
      // round stone curb with water, two posts, a little shingle roof and the winch beam
      const cx = W / 2, cy = D / 2, [R, curbH, postH] = P.well;
      vols.push({ x: cx - R, y: cy - R, z: 0, w: R * 2, d: R * 2, h: curbH, wall: 'stone', tint: [176, 170, 160], roof: null, round: 12, water: true });
      post(cx - R, cy - 1, postH); post(cx + R - 2, cy - 1, postH);
      vols.push({ x: cx - R, y: cy - 0.5, z: postH - 4, w: R * 2, d: 1, h: 1, wall: 'wood', tint: [120, 84, 54], roof: null, open: true });
      vols.push({ x: cx - R - 1, y: cy - 5, z: postH, w: R * 2 + 2, d: 10, h: 1, wall: 'wood', tint: wood, roof: { kind: 'gable', axis: 0, rise: 6, over: 2, mat: pick(r, ['shingle', 'tile', 'thatch'] as RoofMat[]), tint: pick(r, [[150, 106, 70], [196, 70, 52], [196, 160, 86]]) }, open: true });
      break;
    }
    case 'barrel': {
      vols.push({ x: W / 2 - P.barrel[0] / 2, y: D / 2 - P.barrel[0] / 2, z: 0, w: P.barrel[0], d: P.barrel[0], h: P.barrel[1], wall: 'barrel', tint: [164, 112, 66], roof: null, round: 10 });
      break;
    }
    case 'crate': {
      const [c, ch] = P.crate;
      vols.push({ x: (W - c) / 2, y: (D - c) / 2, z: 0, w: c, d: c, h: ch, wall: 'plank', tint: [190, 146, 96], roof: null });
      if (variant % 2) vols.push({ x: (W - 6) / 2 + 1, y: (D - 6) / 2 - 1, z: ch, w: 6, d: 6, h: 5, wall: 'plank', tint: [176, 132, 86], roof: null });
      break;
    }
    case 'windmill': {
      const R = 12, cx = W / 2, cy = D / 2 + 2;
      vols.push({ x: cx - R, y: cy - R, z: 0, w: R * 2, d: R * 2, h: 34, wall: pick(r, ['timber', 'stone', 'plank'] as WallMat[]), tint: pick(r, [[228, 218, 196], [182, 176, 168], [178, 128, 82]]), roof: { kind: 'cone', axis: 0, rise: 16, over: 3, mat: pick(r, ['shingle', 'thatch'] as RoofMat[]), tint: pick(r, [[150, 106, 70], [196, 160, 86], [96, 132, 88]]) }, round: 14 });
      open.push({ vol: 0, face: Math.PI / 2, u: -4, v: 0, w: 9, h: 15, kind: 'door' });
      open.push({ vol: 0, face: Math.PI / 2 + 0.9, u: -3, v: 18, w: 6, h: 8, kind: 'window' });
      break;
    }
    case 'lighthouse': {
      const R = 7, cx = W / 2, cy = D / 2;
      vols.push({ x: cx - R, y: cy - R, z: 0, w: R * 2, d: R * 2, h: 50, wall: 'stripes', tint: [238, 232, 220], roof: null, round: 12 });
      vols.push({ x: cx - R - 1.5, y: cy - R - 1.5, z: 50, w: R * 2 + 3, d: R * 2 + 3, h: 2, wall: 'stone', tint: [120, 114, 118], roof: null, round: 12 });
      vols.push({ x: cx - 5, y: cy - 5, z: 52, w: 10, d: 10, h: 8, wall: 'glass', tint: [250, 220, 120], roof: { kind: 'cone', axis: 0, rise: 9, over: 2, mat: 'tile', tint: [180, 60, 52] }, round: 10 });
      open.push({ vol: 0, face: Math.PI / 2, u: -3, v: 0, w: 7, h: 12, kind: 'door' });
      break;
    }
    case 'tower': case 'darktower': {
      const dark = kind === 'darktower', R = 7.5, cx = W / 2, cy = D / 2;
      const tint: RGB3 = dark ? [104, 98, 112] : [180, 174, 164];
      vols.push({ x: cx - R, y: cy - R, z: 0, w: R * 2, d: R * 2, h: dark ? 52 : 44, wall: 'stone', tint, roof: dark ? { kind: 'cone', axis: 0, rise: 18, over: 2, mat: 'slate', tint: [70, 62, 86] } : null, round: 12, crenel: !dark });
      open.push({ vol: 0, face: Math.PI / 2, u: -3, v: 0, w: 7, h: 12, kind: 'door' });
      open.push({ vol: 0, face: Math.PI / 2 + 0.6, u: -2, v: dark ? 30 : 24, w: 3, h: 7, kind: 'slit' });
      break;
    }
    case 'commandtent': {
      // the leader's tent: a big ridge tent with a door flap and a banner pole beside it
      const cloth: RGB3 = pick(r, [[150, 64, 54], [118, 92, 70], [96, 104, 78]]);
      const tw = W - 8, td = Math.min(D - 8, 30);
      vols.push({ x: 4, y: (D - td) / 2, z: 0, w: tw, d: td, h: 5, wall: 'canvas', tint: cloth, roof: { kind: 'gable', axis: 0, rise: 17, over: 2, mat: 'canvas', tint: cloth, stripe: [210, 180, 120] } });
      open.push({ vol: 0, face: 0, u: tw / 2 - 4, v: 0, w: 8, h: 5, kind: 'flap', colors: [[250, 170, 70]] });
      vols.push({ x: W - 4, y: (D + td) / 2 - 2, z: 0, w: 2, d: 2, h: 34, wall: 'wood', tint: wood, roof: null, open: true });
      vols.push({ x: W - 12, y: (D + td) / 2 - 1.5, z: 24, w: 8, d: 1, h: 9, wall: 'canvas', tint: [170, 40, 46], roof: null, open: true });
      break;
    }
    case 'lookout': {
      // a timber lookout: four posts, a ladder, a railed platform under a little roof
      const s0 = 14, x0 = (W - s0) / 2, y0 = (D - s0) / 2;
      for (const [px, py] of [[0, 0], [s0 - 3, 0], [0, s0 - 3], [s0 - 3, s0 - 3]]) vols.push({ x: x0 + px, y: y0 + py, z: 0, w: 3, d: 3, h: 26, wall: 'log', tint: [150, 104, 64], roof: null, open: true });
      vols.push({ x: x0 - 1, y: y0 - 1, z: 24, w: s0 + 2, d: s0 + 2, h: 2, wall: 'plank', tint: [176, 128, 82], roof: null });
      for (const [px, py, pw, pd] of [[0, s0, s0 + 2, 1], [0, 0, s0 + 2, 1], [0, 0, 1, s0 + 2], [s0 + 1, 0, 1, s0 + 2]]) vols.push({ x: x0 - 1 + px, y: y0 - 1 + py, z: 26, w: pw, d: pd, h: 5, wall: 'plank', tint: [164, 116, 74], roof: null, open: true });
      for (const [px, py] of [[0, 0], [s0 - 1, 0], [0, s0 - 1], [s0 - 1, s0 - 1]]) vols.push({ x: x0 + px, y: y0 + py, z: 26, w: 1, d: 1, h: 10, wall: 'wood', tint: wood, roof: null, open: true });
      vols.push({ x: x0 - 1, y: y0 - 1, z: 36, w: s0 + 2, d: s0 + 2, h: 1, wall: 'wood', tint: wood, roof: { kind: 'pyramid', axis: 0, rise: 8, over: 2, mat: pick(r, ['thatch', 'shingle'] as RoofMat[]), tint: pick(r, [[176, 146, 80], [134, 96, 64]]) }, open: true });
      vols.push({ x: x0 + s0 / 2 - 3, y: y0 + s0, z: 0, w: 6, d: 1, h: 24, wall: 'plank', tint: [150, 104, 64], roof: null, open: true });
      break;
    }
    case 'gatearch': {
      // two log posts and a crossbeam across the opening; the way through stays open
      for (const px of [1, W - 5]) vols.push({ x: px, y: D / 2 - 2, z: 0, w: 4, d: 4, h: 30, wall: 'log', tint: [140, 96, 60], roof: null, open: true });
      vols.push({ x: 0, y: D / 2 - 2, z: 27, w: W, d: 4, h: 4, wall: 'log', tint: [150, 104, 64], roof: null, open: true });
      vols.push({ x: W / 2 - 5, y: D / 2 + 2, z: 21, w: 10, d: 1, h: 6, wall: 'plank', tint: [120, 84, 54], roof: null, open: true });
      break;
    }
    case 'table': case 'workbench': {
      const bench = kind === 'workbench';
      const tw = 13, td = bench ? 9 : 10, x0 = (W - tw) / 2, y0 = (D - td) / 2;
      for (const [px, py] of [[0, 0], [tw - 2, 0], [0, td - 2], [tw - 2, td - 2]]) vols.push({ x: x0 + px, y: y0 + py, z: 0, w: 2, d: 2, h: P.table, wall: 'wood', tint: wood, roof: null, open: true });
      vols.push({ x: x0 - 1, y: y0 - 1, z: P.table, w: tw + 2, d: td + 2, h: 2, wall: 'plank', tint: bench ? [150, 106, 66] : [184, 136, 88], roof: null });
      if (bench) vols.push({ x: x0 + 2, y: y0 + 2, z: P.table + 2, w: 5, d: 3, h: 2, wall: 'stone', tint: [140, 136, 140], roof: null, open: true });
      else vols.push({ x: x0 + 4, y: y0 + 3, z: P.table + 2, w: 3, d: 3, h: 3, wall: 'barrel', tint: [170, 120, 70], roof: null, round: 8, open: true });
      break;
    }
    case 'logseat': {
      vols.push({ x: (W - 14) / 2, y: D / 2 - 3, z: 0, w: 14, d: 6, h: 5, wall: 'log', tint: [146, 100, 62], roof: null });
      break;
    }
    case 'hiderack': case 'meatrack': {
      // a drying frame: two posts, a pole across, hides or strips of meat hanging from it
      const hide = kind === 'hiderack', fw = Math.min(W - 4, hide ? 26 : 13);
      for (const px of [0, fw - 2]) vols.push({ x: (W - fw) / 2 + px, y: D / 2 - 1, z: 0, w: 2, d: 2, h: 17, wall: 'wood', tint: wood, roof: null, open: true });
      vols.push({ x: (W - fw) / 2, y: D / 2 - 0.5, z: 16, w: fw, d: 1, h: 2, wall: 'wood', tint: [120, 84, 54], roof: null, open: true });
      if (hide) for (let k = 0; k < 2; k++) vols.push({ x: (W - fw) / 2 + 3 + k * ((fw - 6) / 2), y: D / 2, z: 4, w: (fw - 8) / 2, d: 1, h: 12, wall: 'canvas', tint: pick(r, [[166, 120, 80], [140, 98, 66], [186, 150, 110]]), roof: null, open: true });
      else for (let k = 0; k < 3; k++) vols.push({ x: (W - fw) / 2 + 3 + k * 3, y: D / 2, z: 8, w: 2, d: 1, h: 7, wall: 'canvas', tint: [170, 70, 60], roof: null, open: true });
      break;
    }
    case 'weaponrack': {
      vols.push({ x: (W - 14) / 2, y: D / 2 - 1, z: 0, w: 2, d: 2, h: 14, wall: 'wood', tint: wood, roof: null, open: true });
      vols.push({ x: (W + 14) / 2 - 2, y: D / 2 - 1, z: 0, w: 2, d: 2, h: 14, wall: 'wood', tint: wood, roof: null, open: true });
      vols.push({ x: (W - 14) / 2, y: D / 2 - 0.5, z: 11, w: 14, d: 1, h: 2, wall: 'wood', tint: [120, 84, 54], roof: null, open: true });
      for (let k = 0; k < 4; k++) vols.push({ x: (W - 14) / 2 + 3 + k * 3, y: D / 2 + 1, z: 0, w: 1, d: 1, h: k % 2 ? 16 : 13, wall: 'stone', tint: [196, 198, 206], roof: null, open: true });
      break;
    }
    case 'cage': {
      const cs = 12, x0 = (W - cs) / 2, y0 = (D - cs) / 2;
      vols.push({ x: x0, y: y0, z: 0, w: cs, d: cs, h: 2, wall: 'plank', tint: [140, 98, 60], roof: null });
      for (let k = 0; k < cs; k += 3) for (const [px, py] of [[k, 0], [k, cs - 1], [0, k], [cs - 1, k]]) vols.push({ x: x0 + px, y: y0 + py, z: 2, w: 1, d: 1, h: 10, wall: 'wood', tint: [110, 76, 50], roof: null, open: true });
      vols.push({ x: x0, y: y0, z: 12, w: cs, d: cs, h: 2, wall: 'plank', tint: [150, 104, 64], roof: null, open: true });
      break;
    }
    case 'banner': {
      const c: RGB3 = theme === 'bandit' ? [60, 50, 50] : pick(r, [[170, 40, 46], [50, 70, 150]]);
      vols.push({ x: W / 2 - 1, y: D / 2 - 1, z: 0, w: 2, d: 2, h: 36, wall: 'wood', tint: wood, roof: null, open: true });
      vols.push({ x: W / 2 + 1, y: D / 2 - 0.5, z: 18, w: 9, d: 1, h: 16, wall: 'canvas', tint: c, roof: null, open: true });
      break;
    }
    case 'guardhouse': {
      const m = design(r, 'guardhouse', { base: 'town', region: '', snow: false });
      return place(m, angle, [w, h]);
    }
    default: return null;
  }
  const m: Model = { vols, open, angle: 0, wear: 0.3, snow: false, seed: Math.floor(r() * 1e9), tw: 0, th: 0, mask: [], door: [0, 0], lc: [0, 0], bc: [0, 0] };
  if (kind === 'windmill') m.sails = [W / 2, D / 2 + 15, 27];
  return place(m, angle, box);
}
