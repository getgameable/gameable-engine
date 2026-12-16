import { afterEach, describe, expect, it } from 'vitest';
import { PlayerRowFlag, RowFlag } from 'gameable/net';
import { FLOORS, MOVERS } from '../src/course';
import { predictedClient, REMOTE_ENTITY } from './predictedClient';

let client: Awaited<ReturnType<typeof predictedClient>> | undefined;
afterEach(async () => { await client?.close(); client = undefined; });

describe('race client prediction', () => {
  it('jumps and walks next tick without a new row, then reconciles an authority correction', async () => {
    client = await predictedClient();
    const before = client.drawn();
    client.press('Space');
    client.press('W');
    client.frame(); // no authority ticks or rows while the input is applied
    const jumped = client.drawn();
    expect(jumped[1]).toBeGreaterThan(before[1] + 0.05);
    expect(jumped[2]).toBeLessThan(before[2]);
    const corrected = [jumped[0] + 0.5, jumped[1], jumped[2]];
    // An authority knock sends position and velocity; prediction cannot undo
    // its displacement even while the player is holding their walk input.
    client.trailer(corrected, 0, [7, 0, 0]);
    client.frame();
    expect(client.drawn()[0]).toBeCloseTo(corrected[0], 3);
    expect(client.net.stats.corrections).toBe(1);
    expect(client.sandbox.dead).toBe(false);
  }, 60_000);

  it('starts frozen and race-freeze holds movement and jumping until released', async () => {
    client = await predictedClient(0, false);
    client.press('W');
    client.press('Space');
    const initial = client.drawn();
    client.frame();
    client.drawn().forEach((v, i) => expect(v).toBeCloseTo(initial[i], 3));
    client.freeze(false);
    client.frame();
    expect(client.drawn()[2]).toBeLessThan(initial[2]);
    client.freeze(true);
    const before = client.drawn();
    client.press('Space');
    for (let i = 0; i < 5; i += 1) client.frame();
    client.drawn().forEach((v, i) => expect(v).toBeCloseTo(before[i], 3));
    client.freeze(false);
    client.frame();
    expect(client.drawn()[2]).toBeLessThan(before[2]);
  }, 60_000);

  it('snaps a respawn trailer without a correction and keeps remote rows interpolated', async () => {
    client = await predictedClient();
    expect(client.world.bodyCount).toBe(FLOORS.length + MOVERS.length + 1);
    const before = client.drawn();
    client.trailer([before[0] + 2, before[1], before[2]], PlayerRowFlag.TELEPORT);
    client.frame();
    expect(client.drawn()[0]).toBeCloseTo(before[0] + 2, 3);
    expect(client.net.stats.corrections).toBe(0);
    client.net.pushRows(30, [{ entity: REMOTE_ENTITY, flags: RowFlag.POSITION, position: [0, 3.15, 2] }]);
    client.frame();
    client.net.pushRows(33, [{ entity: REMOTE_ENTITY, flags: RowFlag.POSITION, position: [0, 3.15, -1] }]);
    client.frame();
    for (let i = 0; i < 3; i += 1) client.frame();
    const z = client.adapter.rows.filter((r) => r.entity === REMOTE_ENTITY).at(-1)?.position[2];
    expect(z).toBeGreaterThan(-1);
    expect(z).toBeLessThan(2);
  }, 60_000);
});
