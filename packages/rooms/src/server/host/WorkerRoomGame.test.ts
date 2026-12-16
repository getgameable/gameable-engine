import { vi as timeoutConfig } from 'vitest';

// Real server and worker startup competes with other test processes.
timeoutConfig.setConfig({ testTimeout: 20_000 });

/** Real worker + engine + Jolt + compiled hostile fixture over the room transport. */
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { engineGame } from './engineGame.js';
import { createRoomServer, type RoomServer } from './createRoomServer.js';
import { TestPlayer } from '../testing/TestPlayer.js';
import { localRoom, OPEN_LIMITS, waitFor } from '../testing/testServer.js';
import type { WasmGuest } from '@gameable/net/server';

const root = fileURLToPath(new URL('../../../../../', import.meta.url));
let guest: WasmGuest;
let server: RoomServer | undefined;
let endpoint: string;
const headers = { origin: 'http://game.test' };

beforeAll(async () => {
  const builder = (await import(
    new URL('../../../../cli/src/lib/guestBuild.ts', import.meta.url).href
  )) as {
    guestBuild: (options: { gameDir: string; onLog: (line: string) => void }) => Promise<{
      guestEntry: string;
      guestDir: string;
    }>;
  };
  const built = await builder.guestBuild({
    gameDir: join(root, 'fixtures/hostile-game'),
    onLog: () => undefined,
  });
  guest = {
    guestModuleUrl: pathToFileURL(built.guestEntry).href,
    getCoreModule: vi.fn(async (path: string) =>
      WebAssembly.compile(await readFile(join(built.guestDir, path))),
    ),
    getCoreBytes: async (path) => new Uint8Array(await readFile(join(built.guestDir, path))),
  };
  const definition = { features: { multiplayer: { maxPlayers: 2, sendHz: 20 } } };
  const make = (seed = 7, guestFrameMs?: number) =>
    engineGame({
      definition,
      guest,
      seed,
      physicsOptions: {
        wasmUrl: createRequire(import.meta.url).resolve('jolt-physics/jolt-physics.wasm.wasm'),
      },
      guestFrameMs,
      guestMemoryLimitBytes: 64 * 1024 * 1024,
    });
  server = createRoomServer({
    port: 0,
    origins: [headers.origin],
    limits: OPEN_LIMITS,
    identities: null,
    games: { healthy: make(), hostile: make(7, 250), initfail: make(0xdead, 250) },
  });
  endpoint = `ws://127.0.0.1:${String(await server.listen())}`;
}, 300_000);

afterAll(async () => {
  await server?.close();
});

/**
 * @param game Room definition to create.
 * @returns A welcomed player in a separate worker room.
 */
async function player(game = 'healthy'): Promise<TestPlayer> {
  const p = await TestPlayer.create(endpoint, game, { name: 'tester' }, headers);
  await waitFor(() => p.replica.welcomes === 1, 'worker welcome');
  return p;
}

describe('hostile guests are contained to their worker room', () => {
  it.each(['loop', 'memory', 'frames'])(
    'contains hostile:%s and keeps another room ticking and serving frames',
    async (attack) => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const survivor = await player();
      const victim = await player('hostile');
      const before = localRoom(survivor.room.roomId).game.frame;
      victim.sendText(JSON.stringify({ t: 'msg', name: `hostile:${attack}`, payload: {} }));
      await waitFor(() => victim.leftWith !== null, 'hostile worker to close', 15_000);
      const error = victim.replica.errors.find((e) => e.code === 'ended');
      expect(error).toBeDefined();
      expect(error?.detail).toMatch(
        attack === 'loop' ? /exceeded 250 ms/ : /memory|allocation|exceeded 250 ms/i,
      );
      expect(log.mock.calls.some((call) => String(call[0]).includes('guest worker stopped'))).toBe(
        true,
      );
      const frames = survivor.replica.counts.cmd;
      await waitFor(
        () =>
          localRoom(survivor.room.roomId).game.frame > before + 6 &&
          survivor.replica.counts.cmd > frames + 6,
        'surviving room frames and commands',
      );
      expect(localRoom(survivor.room.roomId).game.frame).toBeGreaterThan(before + 6);
      expect(survivor.replica.counts.cmd).toBeGreaterThan(frames + 6);
      expect(survivor.leftWith).toBeNull();
      expect(server?.health().ok).toBe(true);
      await survivor.leave();
      log.mockRestore();
    },
    20_000,
  );

  it('reports init failure while an existing room continues', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const survivor = await player();
    const before = localRoom(survivor.room.roomId).game.frame;
    await expect(TestPlayer.create(endpoint, 'initfail', {}, headers)).rejects.toThrow(
      /init failed/,
    );
    await waitFor(
      () => localRoom(survivor.room.roomId).game.frame > before + 3,
      'surviving room frames',
    );
    expect(localRoom(survivor.room.roomId).game.frame).toBeGreaterThan(before + 3);
    expect(server?.health().ok).toBe(true);
    expect(log.mock.calls.some((call) => String(call[0]).includes('init failed'))).toBe(true);
    await survivor.leave();
    log.mockRestore();
  }, 20_000);
});

it('rejects a compiled-only worker guest while the memory limit applies', async () => {
  expect(guest.getCoreModule).not.toHaveBeenCalled();
  const compiledOnly = { guestModuleUrl: guest.guestModuleUrl, getCoreModule: guest.getCoreModule };
  const game = engineGame({
    definition: { features: { multiplayer: { maxPlayers: 2, sendHz: 20 } } },
    guest: compiledOnly,
  });
  await expect(game.create({ maxPlayers: 2 })).rejects.toThrow(/requires getCoreBytes/);
});

it('boots a compiled-only trusted worker when the memory cap is explicitly disabled', async () => {
  const factory = engineGame({
    definition: { features: { multiplayer: { maxPlayers: 2, sendHz: 20 } } },
    guest: { guestModuleUrl: guest.guestModuleUrl, getCoreModule: guest.getCoreModule },
    guestMemoryLimitBytes: null,
  });
  const game = await factory.create({ maxPlayers: 2 });
  try {
    expect(game.frame).toBeGreaterThanOrEqual(0);
    expect(guest.getCoreModule).toHaveBeenCalled();
  } finally {
    game.dispose();
  }
});

it('loads a made-world floor through its host reader across the worker boundary', async () => {
  const readWorldFile = vi.fn((url: string): Promise<ArrayBuffer> => {
    if (url !== '/worlds/tiny/world.json')
      return Promise.reject(new Error('unexpected world file'));
    return Promise.resolve(
      new TextEncoder().encode(
        JSON.stringify({
          version: 1,
          id: 'tiny',
          kind: 'object',
          place: { collision: { shape: 'plane', height: 0 } },
        }),
      ).buffer,
    );
  });
  const factory = engineGame({
    definition: { features: { multiplayer: { maxPlayers: 2, sendHz: 20 } } },
    guest,
    world: { dir: '/worlds/tiny/', readFile: readWorldFile },
  });
  const game = await factory.create({ maxPlayers: 2 });
  try {
    expect(readWorldFile).toHaveBeenCalledWith('/worlds/tiny/world.json');
    expect(game.frame).toBeGreaterThanOrEqual(0);
  } finally {
    game.dispose();
  }
});
