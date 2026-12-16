/**
 * The race client guest's own camera: `walk.ts` must not spawn or
 * aim at its invisible `OwnBody` when the page does not predict, for every
 * seat, not only seat 0 — the camera the client emits would otherwise win
 * the page's local-camera gate over the authority's replicated one, and the
 * body never moves without a predicted physics world to put it in.
 */
import { createFrameInput, createInputState } from 'gameable/test';
import { describe, expect, it } from 'vitest';
import { boot } from './authority';
import { predictedClient } from './predictedClient';
import { PlayerRowFlag } from 'gameable/net';

/**
 * @param seat The client's own seat.
 * @param predict `features.multiplayer.predict`, actually passed to this
 *   page's client loop (not just declared on the game).
 * @returns `game-config.options` for a room client on that seat.
 */
function clientOptions(seat: number, predict: boolean): string {
  return JSON.stringify({ net: { role: 'client', localPlayer: seat, maxPlayers: 12, predict } });
}

describe('race client guest: OwnBody and its camera', () => {
  it.each([0, 1])('seat %i follows the predicted body after an immediate jump and a teleport', async (seat) => {
    const client = await predictedClient(seat);
    try {
      expect(client.shown.at(-1)?.follow).toBe(client.ownEntity);
      const before = client.drawn();
      client.press('Space');
      client.frame();
      expect(client.drawn()[1]).toBeGreaterThan(before[1]);
      expect(client.shown.at(-1)?.follow).toBe(client.ownEntity);
      Array.from(client.ownPosition).forEach((v, i) => expect(v).toBeCloseTo(client.drawn()[i], 4));
      const at = [before[0] + 1, before[1], before[2]];
      client.trailer(at, PlayerRowFlag.TELEPORT);
      client.frame();
      expect(client.shown.at(-1)?.follow).toBe(client.ownEntity);
      expect(client.ownPosition[0]).toBeCloseTo(at[0], 3);
      Array.from(client.ownPosition).forEach((v, i) => expect(v).toBeCloseTo(client.drawn()[i], 4));
    } finally { await client.close(); }
  }, 60_000);

  it.each([0, 1])('seat %i spawns nothing and aims no camera when the page does not predict', (seat) => {
    const { guest } = boot(clientOptions(seat, false));
    let output = guest.tick(createFrameInput({ frame: 0 }));
    for (let frame = 1; frame < 5; frame += 1) {
      output = guest.tick(createFrameInput({ frame, input: createInputState() }));
    }
    const spawns = output.commands.filter((c) => c.tag === 'spawn');
    const localSpawns = output.localCommands.filter((c) => c.tag === 'spawn');
    const ownCameras = output.commands.filter((c) => c.tag === 'set-player-camera');
    expect(spawns).toHaveLength(0);
    expect(localSpawns).toHaveLength(0);
    expect(ownCameras).toHaveLength(0);
  });

  it.each([0, 1])('seat %i still spawns OwnBody and aims its camera when the page predicts', (seat) => {
    const { guest } = boot(clientOptions(seat, true));
    const everySpawn: unknown[] = [];
    const ownCameras: number[] = [];
    for (let frame = 0; frame < 5; frame += 1) {
      const output = guest.tick(createFrameInput({ frame, input: createInputState() }));
      everySpawn.push(...[...output.commands, ...output.localCommands].filter((c) => c.tag === 'spawn'));
      for (const c of output.commands)
        if (c.tag === 'set-player-camera') ownCameras.push(c.val.player);
    }
    expect(everySpawn.length).toBeGreaterThan(0);
    expect(ownCameras).toContain(seat);
  });
});
