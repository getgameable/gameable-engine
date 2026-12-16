import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import type { WasmGuest } from '@gameable/net/server';
import { guestBuild } from '../../packages/cli/src/lib/guestBuild.js';
import { engineGame } from '../../packages/rooms/src/server/host/engineGame.js';
import {
  createRoomServer,
  type RoomServer,
} from '../../packages/rooms/src/server/host/createRoomServer.js';
import { TestPlayer } from '../../packages/rooms/src/server/testing/TestPlayer.js';
import {
  localRoom,
  OPEN_LIMITS,
  waitFor,
} from '../../packages/rooms/src/server/testing/testServer.js';
import { createAosWire } from '../../packages/rooms/src/server/GameableWire.js';

let scratch: string;
let server: RoomServer | undefined;
let endpoint: string;
const headers = { origin: 'http://hostile.test' };
beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'hostile-room-guests-'));
  const built = await guestBuild({
    gameDir: fileURLToPath(new URL('fixtures/room', import.meta.url)),
    workDir: join(scratch, 'work'),
    guestDir: join(scratch, 'guest'),
    onLog: () => undefined,
  });
  const guest: WasmGuest = {
    guestModuleUrl: pathToFileURL(built.guestEntry).href,
    getCoreBytes: async (path) => new Uint8Array(await readFile(join(built.guestDir, path))),
    getCoreModule: async () => {
      throw new Error('Must use the memory-capped byte loader');
    },
  };
  const definition = { features: { multiplayer: { maxPlayers: 2, sendHz: 20 } } };
  const make = (memory: number, deadline = 3000) =>
    engineGame({
      definition,
      guest,
      seed: 7,
      guestMemoryLimitBytes: memory,
      guestFrameMs: deadline,
    });
  server = createRoomServer({
    port: 0,
    origins: [headers.origin],
    limits: OPEN_LIMITS,
    identities: null,
    games: {
      // Leave scheduling headroom under parallel builds; only the loop fixture
      // needs a deliberately short watchdog. Production defaults stay unchanged.
      healthy: make(64 * 1024 * 1024, 30_000),
      hostile: make(64 * 1024 * 1024, 250),
      memory: make(64 * 1024 * 1024, 30_000),
      flood: make(256 * 1024 * 1024, 30_000),
    },
  });
  endpoint = `ws://127.0.0.1:${String(await server.listen())}`;
}, 300_000);
afterAll(async () => {
  await server?.close();
  if (scratch) await rm(scratch, { recursive: true, force: true });
});

async function player(game: string): Promise<TestPlayer> {
  const p = await TestPlayer.create(endpoint, game, { name: 'security-test' }, headers);
  await waitFor(() => p.replica.welcomes === 1, 'welcome', 30_000);
  return p;
}

it.each([
  ['loop', 'hostile', /exceeded 250 ms/],
  ['memory', 'memory', /memory|allocation/i],
  ['flood', 'flood', /output queue exceeded 8 MiB/],
] as const)(
  'contains %s and keeps an unrelated room alive',
  async (attack, catalog, reason) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let survivor: TestPlayer | undefined;
    let victim: TestPlayer | undefined;
    try {
      survivor = await player('healthy');
      victim = await player(catalog);
      victim.sendText(JSON.stringify({ t: 'msg', name: `attack:${attack}`, payload: {} }));
      await waitFor(() => victim!.leftWith !== null, 'hostile room termination', 60_000);
      expect(victim.replica.errors.find((error) => error.code === 'ended')?.detail).toMatch(reason);
      if (attack === 'flood')
        expect(victim.replica.messages.filter((message) => message.name === 'flood')).toHaveLength(
          0,
        );
      const room = localRoom(survivor.room.roomId);
      const before = room.game.frame;
      const frames = survivor.replica.counts.cmd;
      await waitFor(
        () => room.game.frame > before + 6 && survivor!.replica.counts.cmd > frames + 6,
        'unrelated room still ticks and serves clients',
        30_000,
      );
      expect(survivor.leftWith).toBeNull();
      expect(server?.health().ok).toBe(true);
    } finally {
      if (victim?.leftWith === null) await victim.leave();
      await survivor?.leave();
      log.mockRestore();
    }
  },
  180_000,
);

it('refuses oversized UTF-8 messages at the wire boundary even if a guest bypasses the SDK', () => {
  const wire = createAosWire();
  expect(wire.msg('attack', JSON.stringify('💣'.repeat(1024)))).toBeNull();
  expect(wire.msg('attack', JSON.stringify('x'.repeat(2046)))).not.toBeNull();
  expect(wire.msg('attack', JSON.stringify('x'.repeat(2047)))).toBeNull();
});

it('the compiled hostile game cannot send oversized messages to a client', async () => {
  const p = await player('healthy');
  try {
    const before = p.replica.messages.length;
    p.sendText(JSON.stringify({ t: 'msg', name: 'attack:oversized', payload: {} }));
    await waitFor(
      () => p.replica.messages.length > before,
      'proof message after refused send',
      30_000,
    );
    // Only the proof message passed; wait several ticks to include any leaked send.
    const frame = localRoom(p.room.roomId).game.frame;
    await waitFor(() => localRoom(p.room.roomId).game.frame > frame + 6, 'message flush', 30_000);
    expect(p.replica.messages.slice(before)).toEqual([{ name: 'proof', payload: { sent: true } }]);
    expect(p.leftWith).toBeNull();
  } finally {
    await p.leave();
  }
}, 120_000);
