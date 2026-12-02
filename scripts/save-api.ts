/**
 * Dev-server only (`npx vite`, never in the build): lets a tool page save a picture it rendered, so things
 * drawn in the browser (buildings, fences rendered from their 3D models) can serve as references for the
 * image generator. POST /__save { path: "mapa/zdroje/vzory/<file>.png" | ".json", data: base64 | text }.
 * Only files under mapa/zdroje/vzory/ can be written.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, sep } from 'node:path';
import type { Plugin } from 'vite';

const ALLOWED = join('mapa', 'zdroje', 'vzory') + sep;

export function saveApi(): Plugin {
  return {
    name: 'wyrmhollow-save-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__save', (req, res) => {
        if (req.method !== 'POST') { res.statusCode = 405; res.end(); return; }
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', () => {
          try {
            const { path, data } = JSON.parse(body) as { path: string; data: string };
            const rel = normalize(path);
            if (!rel.startsWith(ALLOWED) || rel.includes('..')) throw new Error('path not allowed');
            const file = join(server.config.root, rel);
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(file, rel.endsWith('.png') ? Buffer.from(data, 'base64') : data);
            res.end('ok');
          } catch (e) { res.statusCode = 400; res.end(String(e)); }
        });
      });
    },
  };
}
