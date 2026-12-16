import { describe, expect, it, vi } from 'vitest';

import { PROTOCOL_VERSION } from '../protocol/constants.js';

import { loopbackPair } from '../testing/index.js';
import { createLoopbackConnection } from './LoopbackConnection.js';
import { createNetClient } from './NetClient.js';

describe('NetClient hello look', () => {
  it.each([undefined, 'https://example.com/new/character.json'])(
    'setLook sends a frame and updates the reconnect hello: %s',
    async (look) => {
      const pairs = [loopbackPair(), loopbackPair()];
      const texts: string[][] = [[], []];
      for (let i = 0; i < pairs.length; i += 1)
        pairs[i][1].onMessage((data) => {
          if (typeof data === 'string') texts[i].push(data);
        });
      let index = 0;
      let retry: (() => void) | undefined;
      const connection = createLoopbackConnection({
        connect: () => pairs[index++][0],
        timers: {
          setTimer: (fn) => {
            retry = fn;
            return 1;
          },
          clearTimer: () => undefined,
        },
      });
      const net = createNetClient(connection, { name: 'A', look: 'https://example.com/old.json' });
      const welcome = JSON.stringify({
        t: 'welcome',
        player: 0,
        entity: 0,
        secret: 's',
        frame: 0,
        snapshot: { entities: [] },
        players: [{ id: 0, name: 'A', connected: true, look: 'https://example.com/old.json' }],
      });
      try {
        net.start();
        pairs[0][1].send(welcome);
        await vi.waitFor(() => {
          expect(net.state).toBe('joined');
        });
        net.setLook(look);
        await vi.waitFor(() => {
          expect(texts[0]).toHaveLength(2);
        });
        expect(JSON.parse(texts[0][1])).toEqual({ t: 'look', look: look ?? null });
        net.setLook('http://invalid');
        expect(texts[0]).toHaveLength(2);
        connection.reconnect('test');
        retry?.();
        await vi.waitFor(() => {
          expect(texts[1]).toHaveLength(1);
        });
        expect(JSON.parse(texts[1][0])).toEqual({
          t: 'hello',
          v: PROTOCOL_VERSION,
          room: 'solo',
          name: 'A',
          seat: { id: 0, secret: 's' },
          ...(look === undefined ? {} : { look }),
        });
        // A resumed seat may still have the old look if the change frame was lost.
        pairs[1][1].send(welcome);
        await vi.waitFor(() => {
          expect(texts[1]).toHaveLength(2);
        });
        expect(JSON.parse(texts[1][1])).toEqual({ t: 'look', look: look ?? null });
      } finally {
        net.leave();
      }
    },
  );
  it.each([undefined, 'https://example.com/character.json'])(
    'sends the optional look through loopback: %s',
    async (look) => {
      const [page, server] = loopbackPair();
      const texts: string[] = [];
      server.onMessage((data) => {
        if (typeof data === 'string') texts.push(data);
      });
      const connection = createLoopbackConnection({ connect: () => page });
      const net = createNetClient(connection, {
        name: 'A',
        ...(look === undefined ? {} : { look }),
      });
      net.start();
      await Promise.resolve();
      expect(texts).toHaveLength(1);
      expect(JSON.parse(texts[0])).toEqual({
        t: 'hello',
        v: PROTOCOL_VERSION,
        room: 'solo',
        name: 'A',
        ...(look === undefined ? {} : { look }),
      });
      const players = [
        { id: 0, name: 'A', connected: true, ...(look === undefined ? {} : { look }) },
      ];
      server.send(
        JSON.stringify({
          t: 'welcome',
          player: 0,
          entity: 0,
          secret: 's',
          frame: 0,
          snapshot: { entities: [] },
          players,
        }),
      );
      await Promise.resolve();
      expect(net.players).toEqual(players);
      connection.leave();
    },
  );
});
