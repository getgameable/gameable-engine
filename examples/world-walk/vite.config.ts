import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';

import { gameable } from 'gameable/vite';
import { defineConfig, type Connect, type Plugin } from 'vite';

/**
 * The folder of world packages this page opens, one sub-folder each with its
 * `world.json`. Set `GAMEABLE_WORLDS_DIR` to it; the packages are hundreds of MB and
 * are never committed here. Without the variable the page looks in
 * `public/worlds/` (ignored by git).
 */
const WORLDS_DIR = resolve(process.env.GAMEABLE_WORLDS_DIR ?? 'public/worlds');

/**
 * A folder of studio characters exported for the engine, one sub-folder each with its
 * `character.json`: a measurement may have the walker be one of them instead of the sample
 * character. Set `GAMEABLE_CHARACTERS_DIR` to it; without the variable the page looks in
 * `public/characters/` (ignored by git). A package is a hundred MB and is never committed.
 */
const CHARACTERS_DIR = resolve(process.env.GAMEABLE_CHARACTERS_DIR ?? 'public/characters');

const TYPES: Readonly<Record<string, string>> = {
  '.json': 'application/json',
  '.glb': 'model/gltf-binary',
  '.spz': 'application/octet-stream',
  '.ply': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
};

/**
 * Every package in the folder: its id and its name, a seed (an id ending `-v0`) last.
 *
 * @returns The list the page's picker shows.
 */
function listWorlds(): { id: string; name: string }[] {
  if (!existsSync(WORLDS_DIR)) return [];
  const out: { id: string; name: string }[] = [];
  for (const id of readdirSync(WORLDS_DIR)) {
    const record = join(WORLDS_DIR, id, 'world.json');
    if (!existsSync(record)) continue;
    try {
      const doc = JSON.parse(readFileSync(record, 'utf8')) as { name?: unknown };
      out.push({ id, name: typeof doc.name === 'string' ? doc.name : id });
    } catch {
      // A record that does not parse is still listed: the page says what is wrong with it.
      out.push({ id, name: id });
    }
  }
  const seed = (id: string): number => (id.endsWith('-v0') ? 1 : 0);
  return out.sort((a, b) => seed(a.id) - seed(b.id) || a.id.localeCompare(b.id));
}

/**
 * Serve `/worlds/index.json` (the list), `/worlds/<id>/<file>` from the folder of worlds and
 * `/characters/<name>/<file>` from the folder of characters.
 */
const serveWorlds: Connect.NextHandleFunction = (request, response, next) => {
  const path = decodeURIComponent((request.url ?? '').split('?')[0] ?? '');
  const characters = path.startsWith('/characters/');
  if (!path.startsWith('/worlds/') && !characters) {
    next();
    return;
  }
  if (path === '/worlds/index.json') {
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Cache-Control', 'no-store');
    response.end(JSON.stringify(listWorlds()));
    return;
  }
  const folder = characters ? CHARACTERS_DIR : WORLDS_DIR;
  const file = normalize(
    join(folder, path.slice((characters ? '/characters/' : '/worlds/').length)),
  );
  if (!file.startsWith(folder + sep) || !existsSync(file) || !statSync(file).isFile()) {
    response.statusCode = 404;
    response.end('not found');
    return;
  }
  response.setHeader(
    'Content-Type',
    TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
  );
  response.setHeader('Content-Length', String(statSync(file).size));
  response.setHeader('Cache-Control', 'no-cache');
  createReadStream(file).pipe(response);
};

/** The dev and preview servers both serve the folder of worlds. */
const worlds: Plugin = {
  name: 'world-walk:worlds',
  configureServer(server) {
    server.middlewares.use(serveWorlds);
  },
  configurePreviewServer(server) {
    server.middlewares.use(serveWorlds);
  },
};

/**
 * Everything the engine needs from Vite is the `gameable()` plugin. The port is this
 * example's own (5430), so it runs beside the templates and the other examples.
 */
export default defineConfig({
  plugins: [gameable(), worlds],
  server: { port: 5430, strictPort: true },
  preview: { port: 4430, strictPort: true },
});
