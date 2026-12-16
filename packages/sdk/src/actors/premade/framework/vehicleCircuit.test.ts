import { afterEach, expect, it } from 'vitest';
import { press, release } from '@gameable/test-harness';
import { createCircuitRace } from '../../../gameplay/circuitRace';
import { spawnActor } from '../../spawn';
import { possess, setSeat } from '../../framework/possession';
import type { ActorHandle } from '../../types';
import { WheeledVehicle } from './WheeledVehicle';
import { PlayerController } from './PlayerController';
import { bindVehicleInput } from './vehicleControls';
import { vehicleStateOf } from '../components/vehicleMovement';
import { vehicleTestGame } from './vehicleTestHelpers';
import { Velocity } from '../../../ecs';
import '../components/view';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
});
it('circuit respawn clears real car motion and steering, snaps camera and keeps the accepted lap', async () => {
  const race = createCircuitRace({
    id: 'vehicle-circuit',
    laps: 3,
    maxRacers: 1,
    racerRadius: 2,
    gates: [
      { position: [0, 0, 0], yaw: 0, halfExtents: [4, 3, 1] },
      { position: [0, 0, 20], yaw: 0, halfExtents: [4, 3, 1] },
    ],
    onRespawn(_ctx, racer) {
      expect(vehicleStateOf(pawn)?.speed).toBe(0);
      expect(racer.completedLaps).toBe(1);
    },
  });
  let pawn!: ActorHandle;
  const t = await vehicleTestGame({
    init(ctx) {
      pawn = spawnActor(ctx, WheeledVehicle, { position: { x: 0, y: 0.8, z: 0 } });
      const controller = spawnActor(ctx, PlayerController, { position: { x: 0, y: 0, z: 0 } });
      setSeat(controller, 0);
      possess(ctx, controller, pawn);
      bindVehicleInput(controller);
      race.init(ctx);
      race.register(ctx, { racer: 7, seat: 0, entity: pawn.entity });
    },
  });
  dispose = t.dispose;
  press(t.input, 'W');
  for (let i = 0; i < 180; i++) t.tick();
  expect(vehicleStateOf(pawn)!.speed).toBeGreaterThan(3);
  release(t.input, 'W');
  t.run((ctx) => {
    race.crossGate(ctx, 7, 1, 0.3);
    race.crossGate(ctx, 7, 0, 0.8);
    expect(race.respawn(ctx, 7)).toBe(true);
    expect(Velocity.x[pawn.entity]).toBe(0);
    expect(Velocity.z[pawn.entity]).toBe(0);
  });
  const out = t.tick();
  expect(out.commands.some((c) => c.tag === 'reset-vehicle')).toBe(true);
  t.tick();
  expect(race.progress(7)).toMatchObject({ completedLaps: 1, nextGate: 1 });
  expect(Math.abs(vehicleStateOf(pawn)!.speed)).toBeLessThan(0.05);
  expect(vehicleStateOf(pawn)!.steer).toBe(0);
  const view = t.guest.state.camera;
  expect(view.position.z).toBeCloseTo(pawn.position.z - 6, 2);
  expect(view.fovYDeg).toBe(75);
});

it('KillVolume resets an unregistered AI vehicle to its saved spawn and still destroys ordinary AI actors', async () => {
  const { AIController } = await import('./AIController');
  const { handleKillHeight } = await import('../world/KillVolume');
  const { resetVehicle } = await import('../components/vehicleMovement');
  const { defineActor } = await import('../../registry');
  const { scene } = await import('../../components');
  const Ordinary = defineActor('OrdinaryFallingActor', { components: { root: scene() } });
  let pawn!: ActorHandle;
  const t = await vehicleTestGame({
    init(ctx) {
      pawn = spawnActor(ctx, WheeledVehicle, { position: { x: 8, y: 0.8, z: 12 }, yaw: 90 });
      const brain = spawnActor(ctx, AIController, { position: pawn.position });
      possess(ctx, brain, pawn);
    },
  });
  dispose = t.dispose;
  t.tick();
  t.run((ctx) => {
    resetVehicle(ctx, pawn, { x: 100, y: -30, z: 0 }, 0);
    handleKillHeight(ctx, pawn);
    expect(pawn.alive).toBe(true);
    expect(pawn.position.x).toBe(8);
    expect(pawn.position.z).toBe(12);
    expect(pawn.rotation.y).toBeCloseTo(Math.SQRT1_2);
    const other = spawnActor(ctx, Ordinary, { position: { x: 0, y: -30, z: 0 } });
    handleKillHeight(ctx, other);
    expect(other.alive).toBe(false);
  });
  const out = t.tick();
  expect(out.commands.filter((c) => c.tag === 'reset-vehicle')).toHaveLength(2);
});
