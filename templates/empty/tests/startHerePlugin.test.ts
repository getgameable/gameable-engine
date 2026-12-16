import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import { readWorld } from 'gameable/world';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLogger, createServer } from 'vite';
import { expect, it, vi } from 'vitest';
import { startHerePlugin } from '../scripts/startHerePlugin';
import { START_HERE_ENDPOINT } from '../src/startHereMessage';

it.each([
  { url: '', file: 'src/level.json' },
  { url: 'worlds/attic/', file: 'public/worlds/attic/world.json' },
  { url: '/worlds/attic/world.json?version=1', file: 'public/worlds/attic/world.json' },
])('writes only $file with VITE_WORLD="$url"', async ({ url, file }) => {
  const root = await mkdtemp(join(tmpdir(), 'empty-start-here-'));
  const level = '{"actors":[{"class":"PlayerStart","name":"playerStart","position":[0,0,0]}]}\n';
  const world =
    '{"id":"attic","version":1,"place":{"forms":{"splat":{"file":"place.spz"}},"spawn":{"position":[0,0,0],"facing":0}}}\n';
  const worldFile = 'public/worlds/attic/world.json';
  await mkdir(join(root, 'src'));
  await mkdir(join(root, 'public/worlds/attic'), { recursive: true });
  await writeFile(join(root, 'src/level.json'), level);
  await writeFile(join(root, worldFile), world);
  await writeFile(join(root, '.env'), `VITE_WORLD=${url}\n`);
  const logger = createLogger('silent');
  const log = vi.spyOn(logger, 'info');
  const base = '/games/example/';
  // Vitest can put the game's VITE_WORLD in process.env, which takes precedence over the fixture's .env.
  vi.stubEnv('VITE_WORLD', undefined);
  const dev = await createServer({
    configFile: false,
    root,
    base,
    customLogger: logger,
    plugins: [startHerePlugin()],
    server: { middlewareMode: true, ws: false },
  }).finally(() => vi.unstubAllEnvs());
  const server = createHttpServer(dev.middlewares);
  try {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${String(port)}${base}${START_HERE_ENDPOINT}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ position: [2, 0, -4.25], facing: 123.5 }),
    });
    expect(response.status, await response.text()).toBe(204);
    expect(log).toHaveBeenCalledWith(`Start Here saved ${file}`);
    const saved = await readFile(join(root, file), 'utf8');
    if (url) {
      expect(readWorld(JSON.parse(saved)).place.spawn).toEqual({
        position: [2, 0, -4.25],
        facing: 123.5,
      });
    } else {
      expect(saved).toContain('"position":[2,1.2,-4.25],"yaw": 123.5');
    }
    expect(await readFile(join(root, url ? 'src/level.json' : worldFile), 'utf8')).toBe(
      url ? level : world,
    );
  } finally {
    server.close();
    await dev.close();
    await rm(root, { recursive: true, force: true });
  }
});
