import { vi as timeoutConfig } from 'vitest';

// Real server and worker startup competes with other test processes.
timeoutConfig.setConfig({ testTimeout: 20_000 });

import { logger } from '@colyseus/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { TestPlayer } from './testing/TestPlayer.js';
import {
  killSocket,
  startTestServer,
  tinyEntry,
  waitFor,
  type TestServer,
} from './testing/testServer.js';

let server: TestServer;
beforeAll(async () => {
  server = await startTestServer({ tiny: tinyEntry() });
});
afterAll(async () => {
  await server.close();
});

describe('Colyseus player looks', () => {
  it('broadcasts a seated look change and default reset; invalid URLs keep the seat', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const a = await TestPlayer.joinOrCreate(server.endpoint, 'tiny', { name: 'A' });
    const b = await TestPlayer.joinById(server.endpoint, a.room.roomId, {
      name: 'B',
      game: 'tiny',
    });
    try {
      await waitFor(() => a.replica.players.length === 2, 'both seated');
      const look = 'https://example.com/new/character.json';
      a.sendText(JSON.stringify({ t: 'look', look }));
      await waitFor(
        () => a.replica.players[0]?.look === look && b.replica.players[0]?.look === look,
        'new look',
      );
      a.sendText('{"t":"look","look":"http://x"}');
      a.sendText('{"t":"look","look":"bad"}');
      // A pong follows the invalid frames on the same ordered channel.
      const pongs = a.replica.counts.pong;
      a.sendText('{"t":"ping","at":123}');
      await waitFor(() => a.replica.counts.pong > pongs, 'invalid looks processed');
      expect(a.replica.players[0].look).toBe(look);
      expect(b.replica.players[0].look).toBe(look);
      expect(a.leftWith).toBeNull();
      expect(
        warn.mock.calls.filter(([message]) => String(message).includes('invalid look')),
      ).toHaveLength(1);
      a.sendText('{"t":"look","look":null}');
      await waitFor(
        () => a.replica.players[0]?.look === undefined && b.replica.players[0]?.look === undefined,
        'default restored',
      );
      expect(a.replica.players).toHaveLength(2);
    } finally {
      warn.mockRestore();
      await a.leave();
      await b.leave();
    }
  });
  it.each(['https://example.com/character.json', 'http://x'])(
    'replicates the checked look to both pages: %s',
    async (look) => {
      const a = await TestPlayer.joinOrCreate(server.endpoint, 'tiny', { name: 'A', look });
      const b = await TestPlayer.joinById(server.endpoint, a.room.roomId, {
        name: 'B',
        game: 'tiny',
      });
      try {
        await waitFor(
          () => a.replica.players.length === 2 && b.replica.players.length === 2,
          'both player lists',
        );
        const players = [
          { id: 0, name: 'A', connected: true, ...(look.startsWith('https:') ? { look } : {}) },
          { id: 1, name: 'B', connected: true },
        ];
        expect(a.replica.players).toEqual(players);
        expect(b.replica.players).toEqual(players);
        const token = a.room.reconnectionToken;
        killSocket(a.room.roomId, a.room.sessionId);
        await waitFor(() => a.leftWith !== null, 'A dropped');
        await waitFor(() => !b.replica.players[0]?.connected, 'A held');
        await a.reconnect(token);
        await waitFor(
          () => a.replica.welcomes === 2 && b.replica.players[0]?.connected,
          'A resumed',
        );
        expect(a.replica.players).toEqual(players);
        expect(b.replica.players).toEqual(players);
      } finally {
        await a.leave();
        await b.leave();
      }
    },
  );
});
