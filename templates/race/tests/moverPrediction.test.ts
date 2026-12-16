/** Real Jolt prediction against replicated, interpolated mover poses. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlayerRowFlag, RowFlag } from 'gameable/net';
import { BODY_Y, FLOORS, MOVERS } from '../src/course';
import { moverCarry } from '../src/moverCarry';
import { FLOOR_BODY_BASE } from '../src/predictionColliders';
import { predictedClient, MOVER_ENTITY_BASE } from './predictedClient';

let client: Awaited<ReturnType<typeof predictedClient>> | undefined;
afterEach(async () => {
  await client?.close();
  client = undefined;
});
const moverBody = (i: number): number => FLOOR_BODY_BASE + FLOORS.length + i;

describe('race page movers', () => {
  it.each([1, 2])(
    'carries supported feet on mover %i through 1.3 m of replicated travel',
    async (i) => {
      client = await predictedClient();
      const p = MOVERS[i];
      client.trailer([p[0], BODY_Y, p[2]], PlayerRowFlag.TELEPORT);
      for (let tick = 0; tick < 12; tick += 1) client.frame();
      const root = client.scene.getObjectByName(`obstacle-${i}`)!;
      expect(client.world.groundState(client.body)).toBe('on-ground');
      let previousX = root.position.x;
      let authorityX = client.drawn()[0];
      const bodyPose = new Float32Array(7);
      const impulse = vi.spyOn(client.world, 'applyImpulse');
      for (let tick = 0; tick <= 126; tick += 1) {
        // The room sends 20 Hz rows; the page interpolates them at 60 Hz.
        if (tick % 3 === 0)
          client.net.pushRows(100 + tick, [
            {
              entity: MOVER_ENTITY_BASE + i,
              flags: RowFlag.POSITION,
              position: [Math.min(tick / 120, 1) * 1.3, p[1], p[2]],
            },
          ]);
        client.frame();
        const shift = moverCarry(previousX, root.position.x, p, authorityX, BODY_Y, p[2], true);
        expect(shift).toBeDefined();
        authorityX = authorityX + root.position.x - previousX;
        previousX = root.position.x;
        const at = client.drawn();
        expect(Math.abs(at[0] - authorityX)).toBeLessThan(0.05);
        expect(Math.abs(at[1] - BODY_Y)).toBeLessThan(0.05);
        expect(client.world.groundState(client.body)).toBe('on-ground');
        client.world.readBodyPose(moverBody(i), bodyPose, 0);
        expect(bodyPose[0]).toBeCloseTo(root.position.x, 5);
      }
      expect(root.position.x).toBeCloseTo(1.3, 5);
      expect(client.drawn()[0]).toBeCloseTo(1.3, 3);
      expect(impulse).not.toHaveBeenCalled();
      // No rows: the mover and carried feet stay put instead of advancing a clock.
      for (let tick = 0; tick < 12; tick += 1) client.frame();
      expect(client.drawn()[0]).toBeCloseTo(1.3, 3);
    },
    60_000,
  );

  it('blocks walking into a side capsule without a local knock impulse', async () => {
    client = await predictedClient();
    const p = MOVERS[3];
    client.trailer([0, BODY_Y, p[2] + 2], PlayerRowFlag.TELEPORT);
    for (let tick = 0; tick < 12; tick += 1) client.frame();
    // Place the replicated capsule in the narrow lane at a rotated pose.
    client.net.pushRows(100, [
      {
        entity: MOVER_ENTITY_BASE + 3,
        flags: RowFlag.POSITION | RowFlag.TELEPORT,
        position: [0, p[1], p[2]],
      },
    ]);
    client.frame();
    const impulse = vi.spyOn(client.world, 'applyImpulse');
    const move = vi.spyOn(client.world, 'moveCharacter');
    client.press('W');
    for (let tick = 0; tick < 60; tick += 1) client.frame();
    const blocked = client.drawn();
    expect(blocked[2]).toBeGreaterThan(p[2] + 0.7);
    expect(blocked[2]).toBeLessThan(p[2] + 2);
    expect(Math.abs(blocked[0])).toBeLessThan(0.05);
    expect(impulse).not.toHaveBeenCalled();
    for (const [, velocity] of move.mock.calls)
      expect(Math.hypot(velocity[0], velocity[2])).toBeLessThanOrEqual(4.001);
    client.input.hold('W', false);
    for (let tick = 0; tick < 12; tick += 1) client.frame();
    expect(client.drawn()[2]).toBeCloseTo(blocked[2], 3);
  }, 60_000);

  it('leaves absent replicas at their last pose and removes all mover bodies on disposal/rejoin', async () => {
    client = await predictedClient();
    const world = client.world;
    const pose = new Float32Array(7);
    client.net.pushRows(100, [
      {
        entity: MOVER_ENTITY_BASE + 1,
        flags: RowFlag.POSITION | RowFlag.TELEPORT,
        position: [0.8, 1.5, -34.5],
      },
    ]);
    client.frame();
    client.net.cmd({ tag: 'despawn', val: MOVER_ENTITY_BASE + 1 });
    for (let tick = 0; tick < 12; tick += 1) client.frame();
    client.world.readBodyPose(moverBody(1), pose, 0);
    expect(pose[0]).toBeCloseTo(0.8, 5);
    const dispose = world.dispose.bind(world);
    const cleanup = vi.spyOn(world, 'dispose').mockImplementation(() => {
      // The engine disposes the mover module before it destroys the physics world.
      expect(world.bodyCount).toBe(FLOORS.length + 1);
      for (let i = 0; i < MOVERS.length; i += 1)
        expect(world.readBodyPose(moverBody(i), pose, 0)).toBe(false);
      dispose();
    });
    await client.close();
    expect(cleanup).toHaveBeenCalledOnce();
    client = undefined;
    client = await predictedClient();
    expect(client.world.bodyCount).toBe(FLOORS.length + MOVERS.length + 1);
  }, 60_000);
});
