/** Real Jolt prediction against replicated, interpolated mover poses. */
import { Mesh, Vector3, type Object3D } from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlayerRowFlag, RowFlag } from '../../../packages/net/src/protocol/constants';
import { settings } from './predictionSettings';
const BODY_Y = 3.15;
const FLOORS = settings.gameplay.floors;
const MOVERS = settings.gameplay.movers;
import { moverCarry } from 'gameable';
import { COURSE_BODY_BASE as FLOOR_BODY_BASE } from '../src/predictionCourse';
import {
  predictedClient,
  MOVER_ENTITY_BASE,
  LOCAL_ENTITY,
  REMOTE_ENTITY,
} from './predictionClient';

let client: Awaited<ReturnType<typeof predictedClient>> | undefined;
afterEach(async () => {
  await client?.close();
  client = undefined;
});
const moverBody = (i: number): number => FLOOR_BODY_BASE + FLOORS.length + i;

describe('modular page movers', () => {
  it.each([1, 2])(
    'carries supported feet on mover %i through 1.3 m of replicated travel',
    async (i) => {
      client = await predictedClient();
      const p = MOVERS[i];
      client.trailer([p.position[0], BODY_Y, p.position[2]], PlayerRowFlag.TELEPORT);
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
              position: [Math.min(tick / 120, 1) * 1.3, p.position[1], p.position[2]],
            },
          ]);
        client.frame();
        const shift = moverCarry(
          p,
          settings.gameplay.contact,
          previousX,
          root.position.x,
          authorityX,
          BODY_Y,
          p.position[2],
          true,
        );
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
    client.trailer([0, BODY_Y, p.position[2] + 2], PlayerRowFlag.TELEPORT);
    for (let tick = 0; tick < 12; tick += 1) client.frame();
    // Place the replicated capsule in the narrow lane at a rotated pose.
    client.net.pushRows(100, [
      {
        entity: MOVER_ENTITY_BASE + 3,
        flags: RowFlag.POSITION | RowFlag.TELEPORT,
        position: [0, p.position[1], p.position[2]],
      },
    ]);
    client.frame();
    const impulse = vi.spyOn(client.world, 'applyImpulse');
    const move = vi.spyOn(client.world, 'moveCharacter');
    client.press('W');
    for (let tick = 0; tick < 60; tick += 1) client.frame();
    const blocked = client.drawn();
    expect(blocked[2]).toBeGreaterThan(p.position[2] + 0.7);
    expect(blocked[2]).toBeLessThan(p.position[2] + 2);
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

describe('modular client prediction', () => {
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
    client.net.pushRows(30, [
      { entity: REMOTE_ENTITY, flags: RowFlag.POSITION, position: [0, 3.15, 2] },
    ]);
    client.frame();
    client.net.pushRows(33, [
      { entity: REMOTE_ENTITY, flags: RowFlag.POSITION, position: [0, 3.15, -1] },
    ]);
    client.frame();
    for (let i = 0; i < 3; i += 1) client.frame();
    const z = client.adapter.rows.filter((r) => r.entity === REMOTE_ENTITY).at(-1)?.position[2];
    expect(z).toBeGreaterThan(-1);
    expect(z).toBeLessThan(2);
  }, 60_000);
});

function visibleMeshes(root: Object3D): number {
  let count = 0;
  root.traverseVisible((node) => {
    if (node instanceof Mesh) count += 1;
  });
  return count;
}

describe('modular predicted player rendering', () => {
  it.each([0, 1])(
    'seat %i draws one character at the predicted move/jump pose and hides both capsules',
    async (seat) => {
      client = await predictedClient(seat, true, true);
      const render = client.rendered!;
      const local = render.graph.get(LOCAL_ENTITY)!;
      const own = render.graph.get(client.ownEntity)!;
      const remote = render.graph.get(REMOTE_ENTITY)!;
      expect(own.visible).toBe(false);
      expect(visibleMeshes(own)).toBe(0);
      // While the character is loading (or fails), the local stand-in stays hidden.
      expect(local.getObjectByName('aos:placeholder')?.visible).toBe(false);
      expect(visibleMeshes(local)).toBe(0);
      expect(remote.getObjectByName('aos:placeholder')?.visible).toBe(true);
      render.attach(LOCAL_ENTITY);
      render.attach(REMOTE_ENTITY);
      expect(visibleMeshes(local)).toBe(1);
      expect(render.entries.size).toBe(2);
      expect(render.entries.get(LOCAL_ENTITY)).toMatchObject({ on: true, carry: false });
      expect(render.entries.get(REMOTE_ENTITY)).toMatchObject({ on: true, carry: true });
      expect(render.motionRequests).toEqual([
        { entity: LOCAL_ENTITY, how: { on: true, carry: false } },
      ]);
      client.adapter.update?.(0, 1);
      const before = local.position.clone();
      client.press('W');
      client.press('Space');
      // A stale authority row must not move the local character back to its old pose.
      client.net.pushRows(30, [
        { entity: LOCAL_ENTITY, flags: RowFlag.POSITION, position: before.toArray() },
      ]);
      client.frame();
      const body = new Float32Array(7);
      client.world.readBodyPose(client.body, body, 0);
      expect(body[1]).toBeGreaterThan(before.y);
      expect(body[2]).toBeLessThan(before.z);
      expect(client.adapter.rows.at(-1)?.flags).toBe(RowFlag.POSITION);
      const tickDistance = before.distanceTo(new Vector3(body[0], body[1], body[2]));
      for (const alpha of [0, 0.5, 0.99]) {
        client.adapter.update?.(1 / 138, alpha);
        const expected = before.toArray().map((v, i) => v + (body[i] - v) * alpha);
        local.position
          .toArray()
          .forEach((v, i) => expect(Math.abs(v - expected[i])).toBeLessThan(1e-3));
        expect(
          local.position.distanceTo(new Vector3(body[0], body[1], body[2])),
        ).toBeLessThanOrEqual(tickDistance + 1e-6);
        const drawn = render.entries.get(LOCAL_ENTITY)!.holder.getWorldPosition(new Vector3());
        // Character origins are at their feet, 1.15 m below the capsule centre.
        drawn.y += 1.15;
        drawn.toArray().forEach((v, i) => expect(Math.abs(v - expected[i])).toBeLessThan(1e-3));
      }
      expect(client.shown.at(-1)?.follow).toBe(client.ownEntity);
      expect(visibleMeshes(local)).toBe(1);
      expect(visibleMeshes(own)).toBe(0);
      const snap = [body[0] + 2, before.y, body[2]];
      const beforeTeleport = client.adapter.rows.length;
      client.trailer(snap, PlayerRowFlag.TELEPORT);
      client.frame();
      for (const alpha of [0, 0.5, 0.99]) {
        client.adapter.update?.(1 / 138, alpha);
        expect(local.position.x).toBeCloseTo(snap[0], 3);
      }
      expect(
        client.adapter.rows
          .slice(beforeTeleport)
          .some((row) => row.entity === LOCAL_ENTITY && (row.flags & RowFlag.TELEPORT) !== 0),
      ).toBe(true);
      expect(client.net.stats.corrections).toBe(0);
    },
    60_000,
  );

  it('keeps remote characters interpolated from authority rows', async () => {
    client = await predictedClient(0, true, true);
    const render = client.rendered!;
    render.attach(LOCAL_ENTITY);
    render.attach(REMOTE_ENTITY);
    client.net.pushRows(30, [
      { entity: REMOTE_ENTITY, flags: RowFlag.POSITION, position: [0, 3.15, 2] },
    ]);
    client.frame();
    client.net.pushRows(33, [
      { entity: REMOTE_ENTITY, flags: RowFlag.POSITION, position: [0, 3.15, -1] },
    ]);
    client.frame();
    for (let i = 0; i < 3; i += 1) client.frame();
    const remote = render.graph.get(REMOTE_ENTITY)!;
    expect(remote.position.z).toBeGreaterThan(-1);
    expect(remote.position.z).toBeLessThan(2);
    expect(render.entries.get(REMOTE_ENTITY)?.on).toBe(true);
    expect(render.entries.get(LOCAL_ENTITY)).toMatchObject({ on: true, carry: false });
    expect(visibleMeshes(remote)).toBe(1);
  }, 60_000);

  it('restores the old seat when the local entity changes and handles a late seat', async () => {
    client = await predictedClient(0, true, true);
    const render = client.rendered!;
    const local = render.graph.get(LOCAL_ENTITY)!;
    const remote = render.graph.get(REMOTE_ENTITY)!;
    // Restoring carry must not override another caller's movement-system setting.
    render.characters.setMotion?.(LOCAL_ENTITY, { on: false });
    client.net.localEntity = 0;
    client.adapter.update?.(1 / 60, 0);
    expect(render.entries.get(LOCAL_ENTITY)).toMatchObject({ on: false, carry: true });
    expect(render.motionRequests.at(-1)).toEqual({ entity: LOCAL_ENTITY, how: { carry: true } });
    expect(local.getObjectByName('aos:placeholder')?.visible).toBe(true);
    client.net.localEntity = REMOTE_ENTITY;
    client.adapter.update?.(1 / 60, 0);
    expect(render.entries.get(REMOTE_ENTITY)).toMatchObject({ on: true, carry: false });
    expect(remote.getObjectByName('aos:placeholder')?.visible).toBe(false);
    expect(local.getObjectByName('aos:placeholder')?.visible).toBe(true);
  }, 60_000);

  it.each([120, 138, 144])(
    'interpolates the latest two predicted ticks at %i Hz',
    async (hz) => {
      client = await predictedClient(0, true, true);
      const render = client.rendered!;
      render.attach(LOCAL_ENTITY);
      const local = render.graph.get(LOCAL_ENTITY)!;
      const previous = new Vector3().fromArray(client.drawn());
      const current = previous.clone();
      const body = new Float32Array(7);
      let between = 0;
      client.press('W');
      for (let frame = 0; frame < hz / 2; frame += 1) {
        const timing = client.frame(1 / hz);
        if (timing.substeps > 0) {
          expect(timing.substeps).toBe(1);
          previous.copy(current);
          client.world.readBodyPose(client.body, body, 0);
          current.fromArray(body);
        }
        const expected = previous.clone().lerp(current, timing.alpha);
        expect(local.position.distanceTo(expected)).toBeLessThan(1e-4);
        expect(local.position.distanceTo(current)).toBeLessThanOrEqual(
          previous.distanceTo(current) + 1e-4,
        );
        if (timing.alpha > 0.01 && timing.alpha < 0.99 && previous.distanceTo(current) > 1e-4) {
          expect(local.position.distanceTo(previous)).toBeGreaterThan(0);
          expect(local.position.distanceTo(current)).toBeGreaterThan(0);
          between += 1;
        }
      }
      expect(between).toBeGreaterThan(10);
    },
    60_000,
  );

  it('snaps TELEPORT rows and resumes interpolation on the following tick', async () => {
    client = await predictedClient(0, true, true);
    const local = client.rendered!.graph.get(LOCAL_ENTITY)!;
    const remote = client.rendered!.graph.get(REMOTE_ENTITY)!;
    const respawn: [number, number, number] = [1, 3.15, 2];
    client.net.pushRows(30, [
      { entity: LOCAL_ENTITY, flags: RowFlag.POSITION | RowFlag.TELEPORT, position: respawn },
      { entity: REMOTE_ENTITY, flags: RowFlag.POSITION | RowFlag.TELEPORT, position: respawn },
    ]);
    client.trailer(respawn, PlayerRowFlag.TELEPORT);
    client.frame();
    for (const alpha of [0, 0.5, 0.99]) {
      client.adapter.update?.(1 / 138, alpha);
      expect(local.position.x).toBeCloseTo(respawn[0], 4);
      expect(local.position.z).toBeCloseTo(respawn[2], 4);
      expect(remote.position.toArray()).toEqual(respawn.map(Math.fround));
    }
    const before = client.drawn();
    client.press('W');
    client.frame();
    client.adapter.update?.(1 / 138, 0.5);
    const after = client.drawn();
    expect(local.position.z).toBeCloseTo((before[2] + after[2]) / 2, 4);
    expect(local.position.z).toBeGreaterThan(after[2]);
    expect(client.net.stats.corrections).toBe(0);
  }, 60_000);
});

it('consumes replicated carry only once across repeated physics/replay steps', async () => {
  client = await predictedClient();
  const p = MOVERS[1];
  client.trailer([p.position[0], BODY_Y, p.position[2]], PlayerRowFlag.TELEPORT);
  for (let i = 0; i < 12; i += 1) client.frame();
  const root = client.scene.getObjectByName(p.id)!;
  const pose = new Float32Array(7);
  root.position.x += 0.2;
  client.world.step(1 / 60);
  client.world.readBodyPose(client.body, pose, 0);
  const carried = pose[0];
  expect(carried).toBeCloseTo(0.2, 3);
  for (let i = 0; i < 8; i += 1) client.world.step(1 / 60);
  client.world.readBodyPose(client.body, pose, 0);
  expect(pose[0]).toBeCloseTo(carried, 4);
}, 60_000);

it('installs every course body before welcome and keeps guest handles separate', async () => {
  client = await predictedClient();
  expect(client.beforeJoinBodies).toBe(FLOORS.length + MOVERS.length);
  expect(client.body).toBeGreaterThan(0);
  expect(client.body).toBeLessThan(FLOOR_BODY_BASE);
  const pose = new Float32Array(7);
  for (let i = 0; i < FLOORS.length + MOVERS.length; i += 1)
    expect(client.world.readBodyPose(FLOOR_BODY_BASE + i, pose, 0)).toBe(true);
}, 60_000);

it('uses the shared strict support model at authored foot and edge boundaries', () => {
  const mover = MOVERS[1];
  const contact = settings.gameplay.contact;
  const x = mover.position[0];
  const z = mover.position[2];
  const y = mover.position[1] + mover.bounds[1] + contact.foot;
  expect(moverCarry(mover, contact, x, x + 0.1, x, y, z, true)).toBeCloseTo(0.1);
  expect(moverCarry(mover, contact, x, x, x, y, z, true)).toBe(0);
  expect(moverCarry(mover, contact, x, x + 0.1, x, y, z, false)).toBeUndefined();
  expect(moverCarry(mover, contact, x, x + 0.1, x + mover.bounds[0], y, z, true)).toBeUndefined();
  expect(moverCarry(mover, contact, x, x + 0.1, x, y, z + mover.bounds[2], true)).toBeUndefined();
  expect(
    moverCarry(mover, contact, x, x + 0.1, x, y + contact.carryTolerance + 1e-6, z, true),
  ).toBeUndefined();
});

it('does not repeat carry when an authority correction replays pending inputs', async () => {
  client = await predictedClient();
  const p = MOVERS[1];
  client.trailer([0, BODY_Y, p.position[2]], PlayerRowFlag.TELEPORT);
  for (let i = 0; i < 12; i += 1) client.frame();
  client.net.pushRows(100, [
    {
      entity: MOVER_ENTITY_BASE + 1,
      flags: RowFlag.POSITION | RowFlag.TELEPORT,
      position: [0.3, p.position[1], p.position[2]],
    },
  ]);
  for (let i = 0; i < 12; i += 1) client.frame();
  expect(client.drawn()[0]).toBeCloseTo(0.3, 3);
  const step = vi.spyOn(client.world, 'step');
  client.trailer([0.8, BODY_Y, p.position[2]], PlayerRowFlag.GROUNDED, [0, 0, 0], 6);
  client.frame();
  expect(client.net.stats.corrections).toBe(1);
  expect(step.mock.calls.length).toBeGreaterThan(1);
  expect(client.drawn()[0]).toBeCloseTo(0.8, 3);
}, 60_000);
