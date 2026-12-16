import { randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import { isAbsolute, relative, resolve } from 'node:path';
import { normalizePath, type Plugin } from 'vite';
import { START_HERE_ENDPOINT, type StartHerePlacement } from '../src/startHereMessage';
import { rewriteLevelSpawn, rewriteWorldSpawn } from './rewriteSpawn';

function localWorldFile(publicDir: string, address: string, base: string): string {
  const origin = 'http://gameable.invalid';
  const url = new URL(address, origin + base);
  if (url.origin !== origin || !publicDir || /^(?:[\w+.-]+:|\/\/)/.test(address))
    throw new Error('Start Here can save world packages served from this game’s public directory.');
  const path = decodeURIComponent(url.pathname);
  const local = path.startsWith(base) ? path.slice(base.length) : path.slice(1);
  const file = /\.json$/.test(local) ? local : `${local.replace(/\/?$/, '/')}world.json`;
  const root = realpathSync(publicDir);
  const target = realpathSync(resolve(root, file));
  const within = relative(root, target);
  if (!within || within === '..' || normalizePath(within).startsWith('../') || isAbsolute(within))
    throw new Error('The world JSON must resolve inside the public directory.');
  return target;
}

async function readPlacement(request: IncomingMessage): Promise<StartHerePlacement> {
  let body = '';
  for await (const chunk of request.setEncoding('utf8')) {
    if (typeof chunk !== 'string') throw new Error('Expected UTF-8 text.');
    body += chunk;
    if (body.length > 1024) throw new Error('Start Here request is too large.');
  }
  const value = JSON.parse(body) as Partial<StartHerePlacement> | null;
  if (
    !value ||
    !Array.isArray(value.position) ||
    value.position.length !== 3 ||
    !value.position.every(Number.isFinite) ||
    !Number.isFinite(value.facing)
  )
    throw new Error('Expected a finite position and facing.');
  return value as StartHerePlacement;
}

function writeSpawn(file: string, content: string): void {
  const stat = lstatSync(file);
  if (!stat.isFile()) throw new Error('The spawn document must be a regular file.');
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, content, { flag: 'wx', mode: stat.mode });
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
}

export function startHerePlugin(): Plugin {
  let savedLevel: { file: string; content: string } | undefined;
  return {
    name: 'gameable-empty-start-here',
    apply: 'serve',
    async handleHotUpdate({ file, read }) {
      // Vite already invalidated the source for a future reload. Keep this session in play.
      if (savedLevel?.file === file && (await read()) === savedLevel.content) return [];
    },
    configureServer(server) {
      const { base, root, publicDir, env, logger } = server.config;
      const configuredWorld: unknown = env.VITE_WORLD;
      const worldUrl = typeof configuredWorld === 'string' ? configuredWorld : '';
      server.middlewares.use(`${base}${START_HERE_ENDPOINT}`, (req, res) => {
        const reply = (code: number, reason?: string): void => {
          res.statusCode = code;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end(reason);
        };
        if (req.method !== 'POST') {
          res.setHeader('Allow', 'POST');
          return reply(405);
        }
        const { origin, host } = req.headers;
        const site = req.headers['sec-fetch-site'];
        const sameOrigin = site
          ? site === 'same-origin'
          : !origin || origin === `http://${host ?? ''}` || origin === `https://${host ?? ''}`;
        if (req.headers['content-type']?.split(';')[0] !== 'application/json' || !sameOrigin)
          return reply(403);

        void (async () => {
          const placement = await readPlacement(req);
          const file = worldUrl
            ? localWorldFile(publicDir, worldUrl, base)
            : resolve(root, 'src/level.json');
          const source = readFileSync(file, 'utf8');
          const rewrite = worldUrl ? rewriteWorldSpawn : rewriteLevelSpawn;
          const content = rewrite(source, placement);
          if (content !== source) {
            writeSpawn(file, content);
            if (!worldUrl) savedLevel = { file: normalizePath(file), content };
          }
          logger.info(`Start Here saved ${normalizePath(relative(root, file))}`);
          reply(204);
        })().catch((error: unknown) => {
          const reason = error instanceof Error ? error.message : String(error);
          reply(400, reason);
        });
      });
    },
  };
}
