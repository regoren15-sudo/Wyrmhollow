/// <reference types="node" />
/**
 * The world editor's file service. It exists only in the development server (`npx vite`), never in
 * the built game, so the editor is not reachable by players.
 *
 *   mapa/pracovni/       the working map the editor edits (same format as the published map)
 *   mapa/zalohy/<name>/  a full snapshot before every save, restore and publish (hard links:
 *                        unchanged files take no space)
 *   public/world/        the published map the game plays
 *
 * Writing is safe against crashes and mixing: every file is written to a temporary name and renamed
 * into place, the manifest goes last, every file is checked against the manifest's hash first, and a
 * save based on an older revision than the one on disk is refused (another tab saved meanwhile).
 * Publishing builds a complete, verified copy next to the live map and then swaps the two folders.
 */
import type { Plugin } from 'vite';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { cpSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, relative } from 'node:path';
import { hashText } from '../src/world/store/codec';
import { parseManifest } from '../src/world/store/stream';
import { chunkPath, type MapManifest } from '../src/world/store/format';

const ROOT = process.cwd();
const WORK = join(ROOT, 'mapa/pracovni');
const BACKUPS = join(ROOT, 'mapa/zalohy');
const LIVE = join(ROOT, 'public/world');
const KEEP_BACKUPS = 40;

function ensureWorking(): void {
  if (existsSync(join(WORK, 'manifest.json'))) return;
  mkdirSync(dirname(WORK), { recursive: true });
  cpSync(LIVE, WORK, { recursive: true });
}

const readManifest = (dir: string): MapManifest => parseManifest(readFileSync(join(dir, 'manifest.json'), 'utf8'));

/** Every file the manifest lists exists and has the listed hash. Returns the problems. */
function verify(dir: string, m: MapManifest, fresh?: Map<string, string>): string[] {
  const bad: string[] = [];
  const text = (p: string) => fresh?.get(p) ?? (existsSync(join(dir, p)) ? readFileSync(join(dir, p), 'utf8') : null);
  const pt = text('places.json');
  if (pt === null || hashText(pt) !== m.places.hash) bad.push('places.json');
  for (const [k, e] of Object.entries(m.chunks)) {
    const [cx, cy] = k.split(',').map(Number);
    const t = text(chunkPath(cx, cy));
    if (t === null || hashText(t) !== e.hash) bad.push(chunkPath(cx, cy));
  }
  return bad;
}

/** Snapshot a map folder with hard links (falls back to copying). */
function snapshot(dir: string, label: string): string {
  const name = `${new Date().toISOString().replace(/[:.]/g, '-')}_${label}`;
  const dst = join(BACKUPS, name);
  const walk = (from: string, to: string) => {
    mkdirSync(to, { recursive: true });
    for (const f of readdirSync(from)) {
      const a = join(from, f), b = join(to, f);
      if (statSync(a).isDirectory()) walk(a, b);
      else try { linkSync(a, b); } catch { cpSync(a, b); }
    }
  };
  walk(dir, dst);
  // keep the newest ones
  const all = readdirSync(BACKUPS).sort();
  for (const old of all.slice(0, Math.max(0, all.length - KEEP_BACKUPS))) rmSync(join(BACKUPS, old), { recursive: true, force: true });
  return name;
}

function writeAtomic(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, text);
  renameSync(tmp, file);
}

const safePath = (p: string) => {
  const n = normalize(p).replace(/^([/\\])+/, '');
  if (n.startsWith('..') || !/^(manifest\.json|places\.json|overview\.png|chunks\/-?\d+_-?\d+\.json)$/.test(n.replace(/\\/g, '/'))) throw new Error(`not a map file: ${p}`);
  return n;
};

async function body(req: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = [];
  for await (const c of req) parts.push(c as Buffer);
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
const send = (res: ServerResponse, code: number, data: unknown) => {
  res.statusCode = code;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(data));
};

function status() {
  const w = readManifest(WORK), live = existsSync(join(LIVE, 'manifest.json')) ? readManifest(LIVE) : null;
  const backups = existsSync(BACKUPS) ? readdirSync(BACKUPS).sort().reverse() : [];
  return { working: { revision: w.revision, id: w.id }, published: live ? { revision: live.revision, sameAsWorking: !!live && JSON.stringify(live.chunks) === JSON.stringify(w.chunks) && live.places.hash === w.places.hash } : null, backups };
}

export function editorApi(): Plugin {
  return {
    name: 'wyrmhollow-editor-api',
    apply: 'serve',
    configureServer(server) {
      // the published map straight from disk: publishing swaps the whole folder, which Vite's own list
      // of public files does not notice
      server.middlewares.use('/world', (req, res, next) => {
        try {
          const p = safePath(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname));
          const f = join(LIVE, p);
          if (!existsSync(f)) return next();
          res.setHeader('cache-control', 'no-cache');
          res.setHeader('content-type', p.endsWith('.png') ? 'image/png' : 'application/json');
          res.end(readFileSync(f));
        } catch { next(); }
      });
      server.middlewares.use('/__editor', async (req, res) => {
        try {
          ensureWorking();
          const url = new URL(req.url ?? '/', 'http://x');
          if (req.method === 'GET' && url.pathname.startsWith('/map/')) {
            const p = safePath(decodeURIComponent(url.pathname.slice(5)));
            const f = join(WORK, p);
            if (!existsSync(f)) return send(res, 404, { error: 'missing' });
            res.setHeader('cache-control', 'no-store');
            res.setHeader('content-type', p.endsWith('.png') ? 'image/png' : 'application/json');
            return res.end(readFileSync(f));
          }
          if (req.method === 'GET' && url.pathname === '/status') return send(res, 200, status());

          if (req.method === 'POST' && url.pathname === '/save') {
            const b = (await body(req)) as { baseRevision: number; files: Record<string, string>; overview?: string };
            const cur = readManifest(WORK);
            if (cur.revision !== b.baseRevision) return send(res, 409, { error: `the working map is at revision ${cur.revision}, this save was made from ${b.baseRevision}` });
            const files = new Map(Object.entries(b.files).map(([p, t]) => [safePath(p).replace(/\\/g, '/'), t]));
            const mt = files.get('manifest.json');
            if (!mt) return send(res, 400, { error: 'no manifest' });
            const next = parseManifest(mt);
            if (next.id !== cur.id) return send(res, 400, { error: 'another map' });
            const bad = verify(WORK, next, files);
            if (bad.length) return send(res, 400, { error: 'files do not match the manifest', files: bad.slice(0, 10) });
            const backup = snapshot(WORK, `pred-ulozenim-r${cur.revision}`);
            for (const [p, t] of files) if (p !== 'manifest.json') writeAtomic(join(WORK, p), t);
            if (b.overview) { const f = join(WORK, 'overview.png'); writeFileSync(f + '.tmp', Buffer.from(b.overview, 'base64')); renameSync(f + '.tmp', f); }
            writeAtomic(join(WORK, 'manifest.json'), mt); // last: until now, readers see the old revision whole
            return send(res, 200, { revision: next.revision, backup, written: files.size });
          }

          if (req.method === 'POST' && url.pathname === '/publish') {
            const m = readManifest(WORK);
            const bad = verify(WORK, m);
            if (bad.length) return send(res, 400, { error: 'the working map is inconsistent', files: bad.slice(0, 10) });
            const next = `${LIVE}.next`;
            rmSync(next, { recursive: true, force: true });
            cpSync(WORK, next, { recursive: true });
            if (verify(next, m).length) return send(res, 500, { error: 'copy failed verification' });
            const backup = existsSync(LIVE) ? snapshot(LIVE, `publikovano-pred-r${m.revision}`) : null;
            const old = `${LIVE}.old`;
            rmSync(old, { recursive: true, force: true });
            if (existsSync(LIVE)) renameSync(LIVE, old);
            renameSync(next, LIVE);
            rmSync(old, { recursive: true, force: true });
            return send(res, 200, { revision: m.revision, backup });
          }

          if (req.method === 'POST' && url.pathname === '/restore') {
            const b = (await body(req)) as { backup: string };
            const src = join(BACKUPS, b.backup);
            if (!b.backup || relative(BACKUPS, src).startsWith('..') || !existsSync(join(src, 'manifest.json'))) return send(res, 404, { error: 'no such backup' });
            const m = readManifest(src);
            if (verify(src, m).length) return send(res, 400, { error: 'backup is inconsistent' });
            const before = snapshot(WORK, 'pred-obnovenim');
            const tmp = `${WORK}.restore`;
            rmSync(tmp, { recursive: true, force: true });
            cpSync(src, tmp, { recursive: true });
            // keep revisions moving forward: the restored content becomes a new revision
            const cur = readManifest(WORK);
            const restored = { ...m, revision: Math.max(cur.revision, m.revision) + 1, ids: Object.fromEntries(Object.entries(m.ids).map(([k, v]) => [k, Math.max(v, (cur.ids as Record<string, number>)[k] ?? 0)])) };
            writeFileSync(join(tmp, 'manifest.json'), JSON.stringify(restored, null, 1));
            rmSync(WORK, { recursive: true, force: true });
            renameSync(tmp, WORK);
            return send(res, 200, { revision: restored.revision, backup: before });
          }
          send(res, 404, { error: 'unknown editor request' });
        } catch (err) {
          send(res, 500, { error: String(err) });
        }
      });
    },
  };
}
