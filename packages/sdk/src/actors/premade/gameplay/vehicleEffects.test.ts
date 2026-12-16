import { afterEach, expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { setActiveRuntime } from '../../../state';
import { actors } from '../../query';
import { spawnActor } from '../../spawn';
import { WheeledVehicle } from '../framework/WheeledVehicle';
import { vehicleTestGame } from '../framework/vehicleTestHelpers';
import { resetVehicle } from '../components/vehicleMovement';
import { respawnPlayer, setRespawnPoint } from '../world/respawnPlayer';
import { boot } from './testUtils';
import { applyVehicleImpulse, setVehicleGrip, clearVehicleGrip } from './vehicleEffects';
import type { ActorHandle } from '../../types';

const origin = { x: 0, y: 1, z: 0 };
afterEach(() => setActiveRuntime(null));
function setup(client = false) {
  let pawn!: ActorHandle;
  const t = boot(
    {
      init(ctx) {
        pawn = spawnActor(ctx, WheeledVehicle, { position: origin, name: 'effect-car' });
      },
    },
    { player: false, client },
  );
  setActiveRuntime(t.guest.state);
  let frame = 0;
  return {
    ...t,
    pawn,
    tick() {
      const out = t.guest.tick(createFrameInput({ frame: frame++ }));
      setActiveRuntime(t.guest.state);
      return out.commands.find((c) => c.tag === 'set-vehicle-input')?.val.gripScale;
    },
  };
}
it('combines sources by minimum, refreshes the same source and expires on simulated time', () => {
  const t = setup();
  setVehicleGrip(t.ctx, t.pawn, 'oil', 0.4, 0.1);
  setVehicleGrip(t.ctx, t.pawn, 'rocket', 0.2, 0.05);
  expect(t.tick()).toBeCloseTo(0.2);
  setVehicleGrip(t.ctx, t.pawn, 'oil', 0.6, 0.2);
  for (let i = 0; i < 5; i++) t.tick();
  expect(t.tick()).toBeCloseTo(0.6);
  for (let i = 0; i < 8; i++) t.tick();
  expect(t.tick()).toBe(1);
  t.guest.shutdown();
});
it('clears one source or every source and rejects nonfinite effects', () => {
  const t = setup();
  setVehicleGrip(t.ctx, t.pawn, 1, -4, 10);
  setVehicleGrip(t.ctx, t.pawn, 2, 0.5, 10);
  expect(t.tick()).toBe(0);
  clearVehicleGrip(t.ctx, t.pawn, 1);
  expect(t.tick()).toBe(0.5);
  clearVehicleGrip(t.ctx, t.pawn);
  expect(t.tick()).toBe(1);
  expect(() => { setVehicleGrip(t.ctx, t.pawn, 'x', NaN, 1); }).toThrow('finite');
  expect(() => { applyVehicleImpulse(t.ctx, t.pawn, { x: NaN, y: 0, z: 0 }, origin); }).toThrow(
    'finite',
  );
  t.guest.shutdown();
});
it.each(['reset', 'respawn'] as const)(
  '%s clears all sources, including after snapshot restore',
  (mode) => {
    const t = setup();
    setVehicleGrip(t.ctx, t.pawn, 'oil', 0.1, 10);
    expect(t.tick()).toBeCloseTo(0.1);
    const saved = t.guest.snapshot();
    t.guest.restore(saved);
    setActiveRuntime(t.guest.state);
    const car = actors.named('effect-car')!;
    expect(t.tick()).toBeCloseTo(0.1);
    if (mode === 'reset') resetVehicle(t.ctx, car, origin, 0);
    else {
      setRespawnPoint(car.entity, origin, 0);
      respawnPlayer(t.ctx, car.entity);
    }
    expect(t.tick()).toBe(1);
    expect(t.tick()).toBe(1);
    t.guest.shutdown();
  },
);
it('authority guards ignore client mutation', () => {
  const t = setup(true);
  setVehicleGrip(t.ctx, t.pawn, 'x', 0, 10);
  applyVehicleImpulse(t.ctx, t.pawn, origin, origin);
  const out = t.guest.tick(createFrameInput());
  expect(out.commands.some((c) => c.tag === 'apply-impulse')).toBe(false);
  t.guest.shutdown();
});
it('an off-centre impulse translates and spins a chassis on real host Jolt physics', async () => {
  let car!: ActorHandle;
  const t = await vehicleTestGame({
    init(ctx) {
      car = spawnActor(ctx, WheeledVehicle, { position: { x: 0, y: 5, z: 0 } });
    },
  });
  try {
    t.tick();
    t.run((ctx) => { applyVehicleImpulse(ctx, car, { x: 6000, y: 0, z: 0 }, { x: 0, y: 5, z: 1.5 }); });
    t.tick();
    for (let i = 0; i < 10; i++) t.tick();
    expect(car.position.x).toBeGreaterThan(0.5);
    expect(Math.abs(car.rotation.y)).toBeGreaterThan(0.05);
  } finally {
    t.dispose();
  }
});
