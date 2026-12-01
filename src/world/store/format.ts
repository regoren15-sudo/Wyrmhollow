/**
 * The saved, permanent world: file layout and record types.
 *
 * The map is authored content (made with the generator as a tool, later with the editor), stored as
 * plain JSON so it can be diffed, reviewed and merged:
 *
 *   world/manifest.json        what the map is, its format and content revision, id counters,
 *                              an index of every chunk file with its content hash, locked areas
 *   world/places.json          things that span the whole map: kingdoms, regions, places (towns,
 *                              castles, camps, landmarks), road lines, the start
 *   world/chunks/<cx>_<cy>.json  64×64 tiles: terrain layers plus every structure, fortification
 *                              post and (later) placed NPC whose anchor lies in the chunk
 *   world/overview.png         the world map picture for the HUD, so it needs no chunk loaded
 *
 * Only static map content lives here. What changes while people play (opened chests, a burnt
 * house, the time of day) is WorldState, and each player's progress is a PlayerSave (state.ts);
 * both refer to map content only through stable ids, so the map can be edited and extended
 * without breaking saves.
 *
 * Nothing here may depend on Phaser or the DOM: the same code is meant to run on a game server.
 */
import type { Poi, Region, RoadLine, Stake, Structure } from '../types';

/** Version of the file format (schema). Bump it and add a migration (migrate.ts) when it changes. */
export const MAP_FORMAT = 1;
/** Tiles per side of a saved chunk. Independent of the 16-tile render chunks. */
export const DATA_CHUNK = 64;

/** A stable id: `<prefix>-<base36 number>`, assigned once, never changed and never reused. */
export type Uid = string;
export const UID_PREFIX = {
  kingdom: 'kr', region: 'rg', place: 'pl', structure: 'ob', road: 'cs', npc: 'np', lock: 'zm',
} as const;
export type UidKind = keyof typeof UID_PREFIX;

export function makeUid(kind: UidKind, n: number): Uid {
  return `${UID_PREFIX[kind]}-${n.toString(36).padStart(4, '0')}`;
}
/** The number inside a uid (creation order). */
export function uidNumber(uid: Uid): number {
  return parseInt(uid.slice(uid.indexOf('-') + 1), 36);
}

export interface ChunkEntry {
  /** Content hash of the chunk file's text (verified on load). */
  hash: string;
  /** Map revision in which this chunk last changed. */
  rev: number;
}

/** A rectangle of the map protected from regeneration (tiles, inclusive start, exclusive end). */
export interface AreaLock {
  uid: Uid;
  x: number;
  y: number;
  w: number;
  h: number;
  note?: string;
}

export interface MapManifest {
  kind: 'wyrmhollow-map';
  format: number;
  /** Which world this is; saves name it, so a save never gets applied to another map. */
  id: string;
  name: string;
  /** Content revision: +1 for every saved change of the map. */
  revision: number;
  /** How the base content was made (the generator as a tool). */
  origin: { tool: 'generator'; seed: number; size: number };
  chunkSize: number;
  /**
   * Covered area in data chunks. The origin may later move into negative chunk coordinates when the
   * world grows west or north; tile coordinates of existing content never change.
   */
  bounds: { cx0: number; cy0: number; cols: number; rows: number };
  /** Next free number per uid kind. Counters only grow, so deleted ids are never reused. */
  ids: Record<UidKind, number>;
  places: ChunkEntry;
  /** Every chunk that exists, by "cx,cy". */
  chunks: Record<string, ChunkEntry>;
  locks: AreaLock[];
}

export interface Kingdom {
  uid: Uid;
  name: string;
  /** Regions that belong to it. */
  regions: Uid[];
}

export interface PlacesFile {
  kind: 'wyrmhollow-places';
  format: number;
  kingdoms: Kingdom[];
  regions: (Region & { uid: Uid })[];
  pois: (Poi & { uid: Uid })[];
  roads: (RoadLine & { uid: Uid })[];
  start: { x: number; y: number };
}

/** A person placed by hand (quest givers, traders...). Ambient villagers stay generated at runtime. */
export interface NpcRecord {
  uid: Uid;
  name: string;
  role: string;
  x: number;
  y: number;
  /** The building or place they belong to. */
  home?: Uid;
  locked?: boolean;
}

/** Terrain layers stored per chunk, in this order. */
export const LAYERS = ['biome', 'deco', 'level', 'ramp', 'paving', 'solid', 'region', 'elevation'] as const;
export type LayerName = (typeof LAYERS)[number];

export interface ChunkFile {
  kind: 'wyrmhollow-chunk';
  format: number;
  cx: number;
  cy: number;
  size: number;
  /** Each layer as `<codec>:<data>` (see codec.ts). */
  layers: Record<LayerName, string>;
  /** Structures anchored (top-left tile) in this chunk, in creation order. */
  structures: (Structure & { uid: Uid })[];
  /** Fortification posts standing in this chunk: [order, ...stake]; order keeps the drawing order. */
  stakes: [number, ...Stake][];
  npcs: NpcRecord[];
}

export const chunkKey = (cx: number, cy: number) => `${cx},${cy}`;
export const chunkPath = (cx: number, cy: number) => `chunks/${cx}_${cy}.json`;
