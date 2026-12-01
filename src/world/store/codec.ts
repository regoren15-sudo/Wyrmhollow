/**
 * Encoding helpers for the saved map: canonical JSON, content hashes, compact layer codecs.
 * Pure code, no Phaser or DOM (btoa/atob exist in browsers, workers and Node).
 */

/**
 * Canonical JSON: object keys sorted, undefined dropped, no whitespace. The same content always
 * gives the same text, so hashes and diffs only change when the content does.
 */
export function canon(v: unknown): string {
  return JSON.stringify(sortKeys(v));
}
function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map((x) => (x === undefined ? null : sortKeys(x)));
  if (v && typeof v === 'object') {
    if (ArrayBuffer.isView(v)) throw new Error('typed arrays must be encoded as layers');
    const o = v as Record<string, unknown>, out: Record<string, unknown> = {};
    for (const k of Object.keys(o).sort()) if (o[k] !== undefined) out[k] = sortKeys(o[k]);
    return out;
  }
  if (typeof v === 'number' && !Number.isFinite(v)) throw new Error('non-finite number in map data');
  return v;
}

/** 53-bit content hash (cyrb53) of a text, as 14 hex digits. */
export function hashText(s: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0').slice(2) + (h1 >>> 0).toString(16).padStart(8, '0');
}

// ------------------------------------------------------------------ base64
function toB64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(s: string): Uint8Array {
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ------------------------------------------------------------------ layer codecs
/**
 * 'rle8': byte values as (value, run length as varint) pairs, base64. Terrain is mostly long runs.
 * 'u16': numbers 0..1 quantised to 16 bits (precision 1/65535), little-endian, base64.
 */
export function encodeU8(a: Uint8Array): string {
  const out: number[] = [];
  for (let i = 0; i < a.length;) {
    const v = a[i];
    let n = 1;
    while (i + n < a.length && a[i + n] === v) n++;
    out.push(v);
    let r = n;
    while (r >= 0x80) { out.push((r & 0x7f) | 0x80); r >>>= 7; }
    out.push(r);
    i += n;
  }
  return 'rle8:' + toB64(Uint8Array.from(out));
}

export function decodeU8(s: string, n: number): Uint8Array {
  if (!s.startsWith('rle8:')) throw new Error(`unknown layer codec: ${s.slice(0, 8)}`);
  const b = fromB64(s.slice(5)), out = new Uint8Array(n);
  let o = 0;
  for (let i = 0; i < b.length;) {
    const v = b[i++];
    let r = 0, sh = 0;
    for (;;) { const c = b[i++]; r |= (c & 0x7f) << sh; if (c < 0x80) break; sh += 7; }
    if (o + r > n) throw new Error('layer longer than its chunk');
    out.fill(v, o, o + r);
    o += r;
  }
  if (o !== n) throw new Error('layer shorter than its chunk');
  return out;
}

/** Quantise to what the 'u16' codec stores, so a value survives saving unchanged. */
export const quantU16 = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 65535) / 65535;

export function encodeU16(a: Float32Array): string {
  const b = new Uint8Array(a.length * 2);
  for (let i = 0; i < a.length; i++) {
    const q = Math.round(Math.min(1, Math.max(0, a[i])) * 65535);
    b[i * 2] = q & 255; b[i * 2 + 1] = q >>> 8;
  }
  return 'u16:' + toB64(b);
}

export function decodeU16(s: string, n: number): Float32Array {
  if (!s.startsWith('u16:')) throw new Error(`unknown layer codec: ${s.slice(0, 8)}`);
  const b = fromB64(s.slice(4));
  if (b.length !== n * 2) throw new Error('layer size does not match its chunk');
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = (b[i * 2] | (b[i * 2 + 1] << 8)) / 65535;
  return out;
}
