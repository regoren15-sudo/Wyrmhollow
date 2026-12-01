/**
 * Format migrations. Every saved document (manifest, places, chunk, world state, player save) carries
 * `format`. When a format changes, its version constant goes up by one and a step from the old
 * version to the new one is added here; old files are upgraded one step at a time on load, so maps
 * and saves made by any earlier version keep working. A file newer than the game is refused rather
 * than misread.
 */
export type Doc = { format: number; [k: string]: unknown };
export type Step = (doc: Doc) => Doc;
/** steps[n] upgrades a document from format n to n + 1. */
export type Steps = Record<number, Step>;

export class FormatError extends Error {}

export function upgrade<T>(doc: unknown, steps: Steps, target: number, what: string): T {
  if (!doc || typeof doc !== 'object' || typeof (doc as Doc).format !== 'number') throw new FormatError(`${what}: missing format version`);
  let d = doc as Doc;
  if (d.format > target) throw new FormatError(`${what}: format ${d.format} is newer than this game understands (${target})`);
  while (d.format < target) {
    const step = steps[d.format];
    if (!step) throw new FormatError(`${what}: no migration from format ${d.format}`);
    const next = step(d);
    if (next.format !== d.format + 1) throw new FormatError(`${what}: migration from ${d.format} did not advance the format`);
    d = next;
  }
  return d as unknown as T;
}

// Map files. Format 1 is the first saved format, so there are no steps yet.
export const MANIFEST_STEPS: Steps = {};
export const PLACES_STEPS: Steps = {};
export const CHUNK_STEPS: Steps = {};
// Dynamic state and saves.
export const WORLD_STATE_STEPS: Steps = {};
export const PLAYER_SAVE_STEPS: Steps = {};
