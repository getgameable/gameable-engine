import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { defineActor } from '../../registry';
import { scene, box } from '../../components';
import { spawnActor } from '../../spawn';
import { actors } from '../../query';
import { Velocity } from '../../../ecs';
import { prefab } from '../../../prefab';
import { runWorld } from '../world/testHelpers';
import { radialForce, fireImpulse } from './radialForce';

const origin = { x: 0, y: 0, z: 0 };
const dynamic = defineActor('RadialTestDynamic', {
  components: { root: box([0.5, 0.5, 0.5], { body: 'dynamic', mass: 4 }) },
});
const fixed = defineActor('RadialTestStatic', { components: { root: box([1, 1, 1]) } });
const kinematic = defineActor('RadialTestKinematic', {
  components: { root: box([1, 1, 1], { body: 'kinematic' }) },
});
const source = defineActor('RadialTestSource', {
  components: {
    root: box([1, 1, 1], { body: 'dynamic' }),
    force: radialForce({ radius: 5, impulseStrength: 20 }),
  },
});
it('fires exactly one outward impulse per in-range dynamic body, excluding own, static and kinematic bodies', () => {
  const run = runWorld(
    {
      init(ctx) {
        const self = spawnActor(ctx, source, { position: origin });
        spawnActor(ctx, dynamic, { position: { x: 3, y: 0, z: 0 } });
        spawnActor(ctx, dynamic, { position: { x: 0, y: -4, z: 0 } });
        spawnActor(ctx, dynamic, { position: { x: 6, y: 0, z: 0 } });
        spawnActor(ctx, fixed, { position: { x: 1, y: 0, z: 0 } });
        spawnActor(ctx, kinematic, { position: { x: 2, y: 0, z: 0 } });
        fireImpulse(ctx, self);
      },
    },
    1,
  );
  const impulses = run.commands.filter((c) => c.tag === 'apply-impulse');
  expect(impulses).toHaveLength(2);
  expect(impulses.map((c) => c.val.impulse)).toEqual([
    { x: 20, y: 0, z: 0 },
    { x: 0, y: -20, z: 0 },
  ]);
  expect(run.host.log_).toEqual([]);
});
const linear = defineActor('RadialTestLinear', {
  components: {
    root: scene(),
    force: radialForce({ radius: 4, impulseStrength: 10, falloff: 'linear', active: false }),
  },
});
it('linear falloff reaches zero at the radius and a disabled continuous source can still fire explicitly', () => {
  const run = runWorld(
    {
      init(ctx) {
        const self = spawnActor(ctx, linear, { position: origin });
        for (const x of [0, 1, 2, 4]) spawnActor(ctx, dynamic, { position: { x, y: 0, z: 0 } });
        fireImpulse(ctx, self, 'force');
      },
    },
    1,
  );
  const impulses = run.commands.filter((c) => c.tag === 'apply-impulse');
  expect(impulses).toHaveLength(4);
  // A body exactly at the centre has no outward direction and receives the zero vector.
  expect(impulses.map((c) => c.val.impulse.x)).toEqual([0, 7.5, 5, 0]);
});
const continuous = defineActor('RadialTestContinuous', {
  components: { root: scene(), force: radialForce({ forceStrength: 60, radius: 5 }) },
});
const inactive = defineActor('RadialTestInactive', {
  components: { root: scene(), force: radialForce({ forceStrength: 60, active: false }) },
});
it('continuous force applies force times dt each active step and ignores inactive components', () => {
  const run = runWorld(
    {
      init(ctx) {
        spawnActor(ctx, continuous, { position: origin });
        spawnActor(ctx, inactive, { position: origin });
        // Ordinary prefab bodies participate too, without requiring an actor handle.
        ctx.spawn(prefab({ body: { kind: 'dynamic', shape: 'sphere', dims: [0.5] } }), {
          x: 2,
          y: 0,
          z: 0,
        });
      },
    },
    1,
  );
  const impulses = run.commands.filter((c) => c.tag === 'apply-impulse');
  expect(impulses).toHaveLength(1);
  expect(impulses[0].val.impulse.x).toBeCloseTo(1);
  expect(run.host.log_).toEqual([]);
});
const velocity = defineActor('RadialTestVelocity', {
  components: { root: scene(), force: radialForce({ velocityChange: true, impulseStrength: 3 }) },
});
it('velocityChange adds a mass-independent change to existing velocity', () => {
  const run = runWorld(
    {
      init(ctx) {
        const self = spawnActor(ctx, velocity, { position: origin });
        const target = spawnActor(ctx, dynamic, { position: { x: 2, y: 0, z: 0 } });
        Velocity.x[target.entity] = 4;
        Velocity.y[target.entity] = 2;
        fireImpulse(ctx, self);
        fireImpulse(ctx, self);
        expect(Velocity.x[target.entity]).toBeCloseTo(10);
        expect(Velocity.y[target.entity]).toBeCloseTo(2);
      },
    },
    1,
  );
  expect(run.commands.filter((c) => c.tag === 'apply-impulse')).toHaveLength(0);
  const velocities = run.commands.filter((c) => c.tag === 'set-body-velocity');
  expect(velocities).toHaveLength(2);
  expect(velocities.map((c) => c.val.linear?.x)).toEqual([expect.closeTo(7), expect.closeTo(10)]);
});
it('impulse origin follows the component transform and rejects other components', () => {
  const offset = defineActor('RadialTestOffset', {
    components: { root: scene(), force: { ...radialForce(), offset: [0, 0, 2] } },
  });
  const run = runWorld(
    {
      init(ctx) {
        const self = spawnActor(ctx, offset, { position: { x: 3, y: 0, z: 0 }, yaw: 90 });
        spawnActor(ctx, dynamic, { position: { x: 5, y: 2, z: 0 } });
        fireImpulse(ctx, self, 'force');
        expect(() => { fireImpulse(ctx, self, 'root'); }).toThrow(/Not a radial force/);
      },
    },
    1,
  );
  const impulses = run.commands.filter((c) => c.tag === 'apply-impulse');
  expect(impulses).toHaveLength(1);
  expect(impulses[0].val.impulse.y).toBeCloseTo(10);
});
it('snapshot restore reproduces continuous force commands in a fresh guest', () => {
  function boot() {
    return runWorld(
      {
        init(ctx) {
          spawnActor(ctx, continuous, { position: origin, name: 'source' });
          spawnActor(ctx, dynamic, { position: { x: 2, y: 0, z: 0 } });
        },
        systems: [
          (ctx) => {
            if (ctx.frame === 2) fireImpulse(ctx, actors.named('source')!);
          },
        ],
      },
      1,
    );
  }
  const first = boot(),
    saved = first.guest.snapshot();
  const expected = [1, 2, 3].map((frame) =>
    structuredClone(first.guest.tick(createFrameInput({ frame }))),
  );
  const second = boot();
  second.guest.restore(saved);
  const actual = [1, 2, 3].map((frame) =>
    structuredClone(second.guest.tick(createFrameInput({ frame }))),
  );
  expect(actual).toEqual(expected);
  expect(second.host.log_).toEqual([]);
});
