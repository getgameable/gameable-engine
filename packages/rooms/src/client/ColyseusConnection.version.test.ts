import { vi as timeoutConfig } from 'vitest';

// Real server and worker startup competes with other test processes.
timeoutConfig.setConfig({ testTimeout: 20_000 });

import { PROTOCOL_VERSION } from '@gameable/net';
import { Client } from '@colyseus/sdk';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

import { createRoomServer, type RoomServer } from '../server/host/createRoomServer.js';
import { stubGame } from '../server/testing/StubGame.js';
import { killSocket, waitFor } from '../server/testing/testServer.js';
import { createColyseusConnection, type ColyseusConnection } from './ColyseusConnection.js';
import type { SeatStorage } from './SeatTokens.js';

const MESSAGE = 'This game was updated. Reload the page to play.';
const ORIGIN = 'http://game.test';
let server: RoomServer;
let url: string;
const links: ColyseusConnection[] = [];

beforeAll(async () => {
  server = createRoomServer({ port: 0, origins: [ORIGIN], games: { stub: stubGame() } });
  url = `ws://127.0.0.1:${String(await server.listen())}`;
});
afterEach(() => {
  for (const link of links) link.leave();
  links.length = 0;
  vi.restoreAllMocks();
});
afterAll(async () => {
  await server.close();
});

interface Http {
  post(
    path: string,
    options: { headers: Record<string, string>; body: object },
  ): Promise<{ data: unknown }>;
}

it.each(['fresh', 'saved resume', 'socket resume'])(
  'ends an old-version %s without retry or fresh-join fallback',
  async (mode) => {
    const items = new Map<string, string>();
    const storage: SeatStorage = {
      getItem: (key) => items.get(key) ?? null,
      setItem: (key, value) => {
        items.set(key, value);
      },
      removeItem: (key) => {
        items.delete(key);
      },
    };
    const options = { url, game: 'stub', headers: { origin: ORIGIN }, storage, locks: null };
    const host = createColyseusConnection({ ...options, create: true });
    links.push(host);
    const hostStates: string[] = [];
    let code: string | undefined;
    if (mode !== 'fresh') {
      host.join(
        { name: 'Ana' },
        {
          onText: () => undefined,
          onRows: () => undefined,
          onState: (state, reason) => {
            hostStates.push(`${state}:${reason}`);
          },
        },
      );
      await waitFor(() => host.state === 'open', 'welcome');
      const room = host.colyseusRoom;
      if (room === null) throw new Error('no room');
      code = room.roomId;
      room.reconnection.delay = 1;
      room.reconnection.minDelay = 1;
      room.reconnection.maxDelay = 1;
      if (mode === 'saved resume') {
        room.reconnection.enabled = false;
        killSocket(room.roomId, room.sessionId);
        await waitFor(() => host.state === 'closed', 'drop');
      }
    }
    const link =
      mode === 'socket resume'
        ? host
        : createColyseusConnection({ ...options, create: mode === 'fresh' });
    if (link !== host) links.push(link);
    const requests: string[] = [];
    const refusals: unknown[] = [];
    // Model an older client bundle at the network boundary, against the real server.
    vi.spyOn(link as unknown as { client(): Client }, 'client').mockImplementation(() => {
      const client = new Client(`${url}?v=${String(PROTOCOL_VERSION - 1)}`, {
        headers: options.headers,
      });
      const http = client.http as unknown as Http;
      const post = http.post.bind(http);
      vi.spyOn(http, 'post').mockImplementation(async (path, request) => {
        requests.push(path);
        try {
          return await post(path, {
            ...request,
            body: { ...request.body, v: PROTOCOL_VERSION - 1 },
          });
        } catch (error) {
          refusals.push(error);
          throw error;
        }
      });
      const consume = client.consumeSeatReservation.bind(client);
      vi.spyOn(client, 'consumeSeatReservation').mockImplementation(async (reservation) => {
        try {
          return await consume(reservation);
        } catch (error) {
          refusals.push(error);
          throw error;
        }
      });
      return client;
    });
    const states: string[] = [];
    if (mode === 'socket resume') {
      const room = link.colyseusRoom;
      if (room === null) throw new Error('no room');
      killSocket(room.roomId, room.sessionId);
    } else {
      link.join(
        { name: 'old tab', room: code },
        {
          onText: () => undefined,
          onRows: () => undefined,
          onState: (state, reason) => {
            states.push(`${state}:${reason}`);
          },
        },
      );
    }
    await waitFor(() => link.state === 'closed', 'version refusal');
    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toMatchObject({ code: 426, message: MESSAGE });
    if (mode === 'socket resume') {
      expect(link.colyseusRoom?.reconnection.enabled).toBe(false);
      expect(hostStates.at(-1)).toBe('closed:version');
    } else expect(states.at(-1)).toBe('closed:version');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(requests).toHaveLength(1);
    expect(link.state).toBe('closed');
  },
);
