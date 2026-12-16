import { afterEach, expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { setActiveRuntime } from '../../../state';
import { setYaw } from '../../../facing';
import { defineProjectile } from './projectile';
import { loadLevel } from '../../level';
import { spawnActor } from '../../spawn';
import { actors } from '../../query';
import { destroyActor } from '../../lifecycle';
import type { ActorHandle } from '../../types';
import { WheeledVehicle } from '../framework/WheeledVehicle';
import { boot } from './testUtils';
import { VehicleGripVolume } from './VehicleGripVolume';

const origin = { x: 0, y: 0, z: 0 };
afterEach(() => setActiveRuntime(null));
function setup() {
  let car!: ActorHandle;
  const t = boot(
    {
      init(ctx) {
        car = spawnActor(ctx, WheeledVehicle, { position: origin });
        loadLevel(ctx, {
          format: 1,
          actors: [
            {
              class: 'VehicleGripVolume',
              name: 'oil',
              position: [3, 0, 0],
              props: { radius: 2.2, duration: 0.15, gripScale: 0.2, recovery: 0.1 },
            },
          ],
        });
      },
    },
    { player: false },
  );
  setActiveRuntime(t.guest.state);
  let frame = 0;
  return {
    ...t,
    car,
    tick() {
      const out = t.guest.tick(createFrameInput({ frame: frame++ }));
      setActiveRuntime(t.guest.state);
      return out.commands.find((c) => c.tag === 'set-vehicle-input')?.val.gripScale;
    },
  };
}
it('level-placed oil overlaps the chassis edge, refreshes, expires, then recovers', () => {
  const t = setup();
  // Centre is outside radius; the nearest chassis edge lies inside it.
  for (let i = 0; i < 8; i++) expect(t.tick()).toBeCloseTo(0.2);
  for (let i = 0; i < 15; i++) t.tick();
  expect(actors.named('oil')).toBeNull();
  expect(t.tick()).toBe(1);
  t.guest.shutdown();
});
it('runtime-spawned sources combine by minimum; leaving and destroying oil retain only recovery', () => {
  const t = setup();
  const oil = spawnActor(t.ctx, VehicleGripVolume, {
    position: origin,
    props: { radius: 1, duration: 10, gripScale: 0.1, recovery: 0.05 },
  });
  expect(t.tick()).toBeCloseTo(0.1);
  destroyActor(t.ctx, oil);
  for (let i = 0; i < 5; i++) t.tick();
  expect(t.tick()).toBeCloseTo(0.2);
  t.car.setPosition(t.ctx, { x: 50, y: 0, z: 0 });
  for (let i = 0; i < 10; i++) t.tick();
  expect(t.tick()).toBe(1);
  t.guest.shutdown();
});
it('restores oil lifetime and source without duplicating the modifier', () => {
  const t = setup();
  expect(t.tick()).toBeCloseTo(0.2);
  t.guest.restore(t.guest.snapshot());
  setActiveRuntime(t.guest.state);
  expect(t.tick()).toBeCloseTo(0.2);
  for (let i = 0; i < 25; i++) t.tick();
  expect(t.tick()).toBe(1);
  t.guest.shutdown();
});
it('zero lifetime applies nothing and zero recovery holds only while overlapping', () => {
  const t = setup();
  destroyActor(t.ctx, actors.named('oil')!);
  spawnActor(t.ctx, VehicleGripVolume, { position: origin, props: { duration: 0, gripScale: 0 } });
  expect(t.tick()).toBe(1);
  spawnActor(t.ctx, VehicleGripVolume, {
    position: origin,
    props: { recovery: 0, gripScale: 0.1 },
  });
  expect(t.tick()).toBeCloseTo(0.1);
  t.car.setPosition(t.ctx, { x: 50, y: 0, z: 0 });
  expect(t.tick()).toBe(1);
  t.guest.shutdown();
});
it('rejects invalid properties at runtime spawn', () => {
  const t = setup();
  expect(() =>
    spawnActor(t.ctx, VehicleGripVolume, { position: origin, props: { recovery: NaN } }),
  ).toThrow('Invalid VehicleGripVolume');
  t.guest.shutdown();
});

it('uses rotated chassis geometry and the largest sphere scale axis', () => {
  const t = setup();
  destroyActor(t.ctx, actors.named('oil')!);
  spawnActor(t.ctx, VehicleGripVolume, {
    position: { x: 1.95, y: 0, z: 0 },
    scale: [2, 1, 1],
    props: { radius: 0.1, recovery: 0, gripScale: 0.25 },
  });
  expect(t.tick()).toBe(1);
  setYaw(t.car.entity, Math.PI / 2);
  expect(t.tick()).toBe(0.25);
  t.guest.shutdown();
});
it('a terrain projectile impact can spawn oil that affects a vehicle on the next step', () => {
  const Shot = defineProjectile('OilImpactTest', {
    props: { hitResponse: 'effect' },
    onProjectileHit(_self, hit, ctx) {
      spawnActor(ctx, VehicleGripVolume, { position: hit.point });
    },
  });
  const t = boot(
    {
      init(ctx) {
        spawnActor(ctx, WheeledVehicle, { position: origin });
        spawnActor(ctx, Shot, { position: origin });
      },
    },
    {
      player: false,
      host: {
        raycast: () => ({
          body: 0,
          entity: 0,
          point: origin,
          normal: { x: 0, y: 1, z: 0 },
          distance: 0,
        }),
      },
    },
  );
  const first = t.guest.tick(createFrameInput());
  expect(first.commands.find((c) => c.tag === 'set-vehicle-input')?.val.gripScale).toBe(1);
  const second = t.guest.tick(createFrameInput({ frame: 1 }));
  expect(second.commands.find((c) => c.tag === 'set-vehicle-input')?.val.gripScale).toBeCloseTo(
    0.15,
  );
  t.guest.shutdown();
});
