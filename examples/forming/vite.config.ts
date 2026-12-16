import { createReadStream, existsSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { gameable } from 'gameable/vite';
import { defineConfig, type Plugin } from 'vite';

/**
 * The characters, served read-only under `/characters/<folder>/`: by default the ones the hello example ships
 * (`examples/wasm-hello/public/characters`), or any folder of exported characters named by `FORMING_CHARACTERS`
 * (a game kit's `characters` folder, say). A character's shared clip file one level up is served the same way.
 */
const here = fileURLToPath(new URL('.', import.meta.url));
const ROOT = resolve(
  process.env.FORMING_CHARACTERS ?? resolve(here, '../wasm-hello/public/characters'),
);

function characters(): Plugin {
  const serve: Plugin['configureServer'] = (server) => {
    server.middlewares.use((req, res, next) => {
      const url = decodeURIComponent((req.url ?? '').split('?')[0]);
      if (!url.startsWith('/characters/')) {
        next();
        return;
      }
      const parts = url
        .slice('/characters/'.length)
        .split('/')
        .filter((p) => p !== '' && p !== '.' && p !== '..');
      const file = resolve(ROOT, ...parts);
      if (!file.startsWith(ROOT + sep) || !existsSync(file) || !statSync(file).isFile()) {
        res.statusCode = 404;
        res.end('not found');
        return;
      }
      res.setHeader('Content-Length', String(statSync(file).size));
      res.setHeader(
        'Content-Type',
        file.endsWith('.json') ? 'application/json' : 'application/octet-stream',
      );
      createReadStream(file).pipe(res);
    });
  };
  return { name: 'forming-characters', configureServer: serve };
}

export default defineConfig({
  plugins: [characters(), gameable({ mode: 'direct' })],
  server: { port: 5189, host: '127.0.0.1' },
  build: { target: 'esnext', chunkSizeWarningLimit: 4000 },
});
