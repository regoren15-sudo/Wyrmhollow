export type Dir = 'up' | 'down' | 'left' | 'right';

/** Shared input state written by the on-screen d-pad and read by the world scene. */
export const input: { held: Dir | null; run: boolean } = { held: null, run: false };
