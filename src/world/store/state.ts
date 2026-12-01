/**
 * Everything that changes while people play, kept apart from the static map:
 *
 * - WorldState: the shared, living state of one world (what has changed in it). In cooperative play
 *   it belongs to the server and every player sees the same one.
 * - PlayerSave: one player's own progress (where they are, what they have discovered).
 *
 * Both point at map content only through stable uids and remember the map revision they were made
 * with, so the map can be edited and extended underneath them. A reference to content that no longer
 * exists is reported (danglingRefs) instead of breaking the save.
 */
import type { Uid } from './format';
import { FormatError, PLAYER_SAVE_STEPS, WORLD_STATE_STEPS, upgrade } from './migrate';

export const WORLD_STATE_FORMAT = 1;
export const PLAYER_SAVE_FORMAT = 1;

/** Runtime changes of one map object (e.g. a chest opened, a door locked, a house burnt down). */
export interface EntityState {
  removed?: boolean;
  flags?: Record<string, boolean | number | string>;
}

export interface WorldState {
  kind: 'wyrmhollow-state';
  format: number;
  /** The map (manifest id) this state belongs to. */
  worldId: string;
  /** Map revision it was last saved against. */
  mapRevision: number;
  clock: { day: number; minutes: number };
  entities: Record<Uid, EntityState>;
}

export interface PlayerSave {
  kind: 'wyrmhollow-player';
  format: number;
  worldId: string;
  mapRevision: number;
  playerId: string;
  pos: { x: number; y: number };
  /** Places (uids) the player has been to. */
  discovered: Uid[];
}

export function newWorldState(worldId: string, mapRevision: number): WorldState {
  return { kind: 'wyrmhollow-state', format: WORLD_STATE_FORMAT, worldId, mapRevision, clock: { day: 1, minutes: 8 * 60 }, entities: {} };
}

export function newPlayerSave(worldId: string, mapRevision: number, playerId: string, pos: { x: number; y: number }): PlayerSave {
  return { kind: 'wyrmhollow-player', format: PLAYER_SAVE_FORMAT, worldId, mapRevision, playerId, pos: { ...pos }, discovered: [] };
}

function check(ok: boolean, what: string): void {
  if (!ok) throw new FormatError(what);
}

export function parseWorldState(text: string, worldId: string): WorldState {
  const s = upgrade<WorldState>(JSON.parse(text), WORLD_STATE_STEPS, WORLD_STATE_FORMAT, 'world state');
  check(s.kind === 'wyrmhollow-state', 'world state: wrong kind of file');
  check(s.worldId === worldId, `world state belongs to map "${s.worldId}", not "${worldId}"`);
  check(!!s.entities && typeof s.entities === 'object', 'world state: missing entities');
  return s;
}

export function parsePlayerSave(text: string, worldId: string): PlayerSave {
  const s = upgrade<PlayerSave>(JSON.parse(text), PLAYER_SAVE_STEPS, PLAYER_SAVE_FORMAT, 'player save');
  check(s.kind === 'wyrmhollow-player', 'player save: wrong kind of file');
  check(s.worldId === worldId, `player save belongs to map "${s.worldId}", not "${worldId}"`);
  check(Number.isFinite(s.pos?.x) && Number.isFinite(s.pos?.y), 'player save: bad position');
  return s;
}

/** Uids a state or save refers to that the map no longer has (content removed by an edit). */
export function danglingRefs(refs: Iterable<Uid>, exists: (uid: Uid) => boolean): Uid[] {
  return [...refs].filter((u) => !exists(u));
}
