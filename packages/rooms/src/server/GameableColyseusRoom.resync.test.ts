import { IDLE_CLOSE_CODE } from '../channels.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { type StubGame, stubEntry } from './testing/StubGame.js';
import { TestPlayer } from './testing/TestPlayer.js';
import { localRoom, startTestServer, type TestServer, waitFor } from './testing/testServer.js';

vi.setConfig({ testTimeout: 20_000 });
let server: TestServer;
beforeAll(async () => {
  server = await startTestServer({ stub: stubEntry(), custom: stubEntry({ staleMs: 10_000 }) });
});
afterAll(async () => {
  await server.close();
});

describe('GameableColyseusRoom: half-open reconnect', () => {
  it('hands a stale connected socket over without abuse or losing its seat', async () => {
    const player = await TestPlayer.create(server.endpoint, 'stub', { name: 'A' });
    const room = localRoom(player.room.roomId);
    const session = player.room.sessionId;
    const token = player.room.reconnectionToken;
    const old = room.clients.get(session)!;
    const seat = room.seats.get(session)!;
    const game = room.game as StubGame;
    const leave = vi.spyOn(old, 'leave');
    try {
      await waitFor(() => player.replica.welcomes === 1, 'welcome');
      seat.lastFrameAt = performance.now() - 3000;
      expect(room.holdsSeat(token.split(':')[1])).toBe(true);
      expect(room.clients.get(session)).toBe(old);
      expect(leave).not.toHaveBeenCalled();
      await player.reconnect(token);
      await waitFor(() => player.replica.welcomes === 2, 'resumed welcome');
      expect(room.clients.get(session)).not.toBe(old);
      expect(leave).toHaveBeenCalledExactlyOnceWith(IDLE_CLOSE_CODE, undefined);
      expect(room.seats.get(session)).toBe(seat);
      expect(seat.player.id).toBe(0);
      expect(seat.player.connected).toBe(true);
      expect(seat.dropped).toBeNull();
      expect(game.leaves).toEqual([]);
      expect(game.holds).toEqual([0]);
      expect(game.resumes).toEqual([0]);
    } finally {
      await player.leave();
    }
  });

  it('uses staleMs and accepts exactly at its boundary, without mutating in holdsSeat', async () => {
    const player = await TestPlayer.create(server.endpoint, 'custom', { name: 'A' });
    await waitFor(() => player.replica.welcomes === 1, 'welcome before handoff');
    const room = localRoom(player.room.roomId);
    const session = player.room.sessionId;
    const token = player.room.reconnectionToken.split(':')[1];
    const old = room.clients.get(session)!;
    const seat = room.seats.get(session)!;
    const now = performance.now();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(now);
    try {
      seat.lastFrameAt = now - 9999;
      expect(room.holdsSeat(token)).toBe(false);
      expect(room.checkReconnectionToken(token)).toBe('');
      seat.lastFrameAt = now - 10_000;
      expect(room.holdsSeat(token)).toBe(true);
      expect(room.clients.get(session)).toBe(old);
      expect(seat.player.connected).toBe(true);
      expect(room.checkReconnectionToken(token)).toBe(session);
      expect(room.clients.get(session)).toBeUndefined();
    } finally {
      clock.mockRestore();
    }
    await waitFor(() => player.leftWith !== null, 'old socket close');
    await player.reconnect(`${room.roomId}:${token}`);
    await player.leave();
  });

  it('refuses a connected token after recent input or text, preserving its holder', async () => {
    const player = await TestPlayer.create(server.endpoint, 'stub', { name: 'A' });
    const room = localRoom(player.room.roomId);
    const seat = room.seats.get(player.room.sessionId)!;
    const token = player.room.reconnectionToken;
    try {
      for (const send of [
        () => {
          player.sendInput();
        },
        () => {
          player.sendText('{"t":"ping","at":0}');
        },
      ]) {
        seat.lastFrameAt = performance.now() - 3000;
        send();
        await waitFor(() => performance.now() - seat.lastFrameAt < 1000, 'inbound timestamp');
        await expect(player.reconnect(token)).rejects.toThrow();
        expect(seat.player.connected).toBe(true);
        expect(seat.dropped).toBeNull();
        expect(player.leftWith).toBeNull();
      }
    } finally {
      await player.leave();
    }
  });
});
