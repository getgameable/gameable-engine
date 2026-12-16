import { afterEach, expect, it } from 'vitest';
import { press, release } from '@gameable/test-harness';
import type { GameContext } from '../../../defineGame';
import { RigidBody } from '../../../ecs';
import { spawnActor } from '../../spawn';
import { possess, setSeat } from '../../framework/possession';
import type { ActorHandle } from '../../types';
import { actorState } from '../../state';
import { vehicleStateOf, resetVehicle } from '../components/vehicleMovement';
import { WheeledVehicle } from './WheeledVehicle';
import { PlayerController } from './PlayerController';
import { bindVehicleInput } from './vehicleControls';
import { vehicleTestGame } from './vehicleTestHelpers';
import '../components/view';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
});
async function setup() {
  let pawn!: ActorHandle, controller!: ActorHandle, ctx!: GameContext;
  const t = await vehicleTestGame({
    init(c) {
      ctx = c;
      pawn = spawnActor(c, WheeledVehicle, {
        name: 'car',
        position: { x: 0, y: 0.8, z: 0 },
        props: { mass: 950 },
      });
      controller = spawnActor(c, PlayerController, { position: { x: 0, y: 0, z: 0 } });
      setSeat(controller, 0);
      possess(c, controller, pawn);
      bindVehicleInput(controller);
    },
  });
  dispose = t.dispose;
  return { ...t, pawn, controller, ctx };
}
it('a pawn spawned before its controller drives forward on real host car physics with W', async () => {
  const t = await setup();
  const created = t.tick();
  expect(
    created.commands.filter(
      (c) => c.tag === 'add-body' && c.val.body === 0 && c.val.shape.kind === 'sphere',
    ),
  ).toHaveLength(4);
  for (let i = 0; i < 89; i++) t.tick();
  const start = t.pawn.position.z;
  press(t.input, 'W');
  const out = t.tick();
  expect(out.commands.find((c) => c.tag === 'set-vehicle-input')?.val.controls.throttle).toBe(1);
  for (let i = 0; i < 120; i++) t.tick();
  expect(t.pawn.position.z - start).toBeGreaterThan(4);
  expect(vehicleStateOf(t.pawn)!.speed).toBeGreaterThan(4);
  const link = actorState().links.get(t.pawn.component('wheel0'))!;
  expect(Math.abs(link.rotation[0])).toBeGreaterThan(0.01);
  expect(t.ctx.camera.state.fovYDeg).toBe(75);
});
it.each(['A', 'D'] as const)(
  'steers physically with %s while camera look never steers the car',
  async (key) => {
    const t = await setup();
    for (let i = 0; i < 90; i++) t.tick();
    press(t.input, 'W');
    for (let i = 0; i < 90; i++) t.tick();
    press(t.input, key);
    t.ctx.camera.look.yaw = 2;
    for (let i = 0; i < 60; i++) t.tick();
    expect(Math.sign(vehicleStateOf(t.pawn)!.steer)).toBe(key === 'D' ? 1 : -1);
    // Viewed from behind a +Z car, screen right is world -X.
    expect(Math.sign(t.pawn.position.x)).toBe(key === 'D' ? -1 : 1);
    expect(Math.abs(t.pawn.rotation.y)).toBeGreaterThan(0.01);
  },
);
it('retains camera ownership and snaps lag on reset while clearing real motion', async () => {
  const t = await setup();
  press(t.input, 'W');
  for (let i = 0; i < 180; i++) t.tick();
  release(t.input, 'W');
  t.run((ctx) => {
    resetVehicle(ctx, t.pawn, { x: 30, y: 1, z: 40 }, Math.PI / 2);
  });
  const out = t.tick();
  expect(
    out.commands.some(
      (c) => c.tag === 'reset-vehicle' && c.val.body === RigidBody.handle[t.pawn.entity],
    ),
  ).toBe(true);
  t.tick();
  expect(t.ctx.player).toBe(t.pawn.entity);
  expect(t.ctx.camera.state.position.x).toBeCloseTo(24, 3);
  expect(t.ctx.camera.state.position.z).toBeCloseTo(40, 3);
  expect(t.ctx.camera.state.fovYDeg).toBe(75);
  const view = t.ctx.camera.state.rotation;
  // The camera's local -Z points toward the car (+X after this reset).
  expect(-2 * (view.x * view.z + view.w * view.y)).toBeCloseTo(1, 3);
  expect(Math.abs(vehicleStateOf(t.pawn)!.speed)).toBeLessThan(0.01);
});

it('drives on a BlockingVolume floor, crosses sensors, and stops at its wall', async () => {
  const { BlockingVolume } = await import('../world/BlockingVolume');
  const { TriggerBox } = await import('../world/TriggerBox');
  const { KillVolume } = await import('../world/KillVolume');
  let pawn!: ActorHandle;
  const t = await vehicleTestGame({
    init(ctx) {
      spawnActor(ctx, BlockingVolume, {
        position: { x: 0, y: 4, z: 0 },
        props: { halfExtents: [8, 1, 20] },
      });
      spawnActor(ctx, BlockingVolume, {
        position: { x: 0, y: 7, z: 10 },
        props: { halfExtents: [8, 2, 0.5] },
      });
      spawnActor(ctx, TriggerBox, { position: { x: 0, y: 6, z: 3 } });
      spawnActor(ctx, KillVolume, { position: { x: 20, y: 6, z: 3 } });
      pawn = spawnActor(ctx, WheeledVehicle, { position: { x: 0, y: 5.8, z: -5 } });
      const controller = spawnActor(ctx, PlayerController, { position: pawn.position });
      setSeat(controller, 0);
      possess(ctx, controller, pawn);
      bindVehicleInput(controller);
    },
  });
  dispose = t.dispose;
  const out = t.tick();
  const sensors = out.commands.filter((c) => c.tag === 'add-body' && c.val.flags.sensor);
  expect(sensors).toHaveLength(2);
  expect(sensors.every((c) => c.tag === 'add-body' && c.val.mask.user4)).toBe(true);
  for (let i = 0; i < 90; i++) t.tick();
  expect(pawn.position.y).toBeGreaterThan(5);
  press(t.input, 'W');
  for (let i = 0; i < 360; i++) t.tick();
  expect(pawn.position.z).toBeGreaterThan(6);
  expect(pawn.position.z).toBeLessThan(9);
  expect(pawn.position.y).toBeGreaterThan(5);
  expect(Math.abs(vehicleStateOf(pawn)!.speed)).toBeLessThan(0.5);
});
