import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { defineActor } from '../../registry';
import { box } from '../../components';
import { spawnActor } from '../../spawn';
import { ForceField } from './ForceField';
import { runWorld } from './testHelpers';

const origin = { x: 0, y: 0, z: 0 };
const target = defineActor('RadialActorTestTarget', {
  components: { root: box([0.5, 0.5, 0.5], { body: 'dynamic' }) },
});
it('fires on the first component step once, using props even when derived hooks replace actor hooks', () => {
  const derived = defineActor('RadialActorTestDerived', {
    ...ForceField.spec,
    construct() {},
    beginPlay() {},
    tick() {},
  });
  const run = runWorld(
    {
      init(ctx) {
        spawnActor(ctx, derived, {
          position: origin,
          props: { fireOnBeginPlay: true, radius: 4, impulseStrength: 8, falloff: 'linear' },
        });
        spawnActor(ctx, target, { position: { x: 2, y: 0, z: 0 } });
      },
    },
    1,
  );
  const impulses = run.commands.filter((c) => c.tag === 'apply-impulse');
  expect(impulses).toHaveLength(1);
  expect(impulses[0].val.impulse.x).toBeCloseTo(4);
  for (let frame = 1; frame <= 3; frame++)
    expect(
      run.guest.tick(createFrameInput({ frame })).commands.filter((c) => c.tag === 'apply-impulse'),
    ).toHaveLength(0);
  expect(run.host.log_).toEqual([]);
});
it('does not fire by default and respects active for continuous force', () => {
  const run = runWorld(
    {
      init(ctx) {
        spawnActor(ctx, ForceField, { position: origin });
        spawnActor(ctx, ForceField, {
          position: origin,
          props: { forceStrength: 60, active: false },
        });
        spawnActor(ctx, target, { position: { x: 2, y: 0, z: 0 } });
      },
    },
    1,
  );
  expect(run.commands.filter((c) => c.tag === 'apply-impulse')).toHaveLength(0);
  expect(run.host.log_).toEqual([]);
});
it('snapshot restore keeps the fired flag and continuous force settings', () => {
  function boot() {
    return runWorld(
      {
        init(ctx) {
          spawnActor(ctx, ForceField, {
            position: origin,
            props: { fireOnBeginPlay: true, forceStrength: 60 },
          });
          spawnActor(ctx, target, { position: { x: 2, y: 0, z: 0 } });
        },
      },
      1,
    );
  }
  const first = boot(),
    saved = first.guest.snapshot();
  const expected = structuredClone(first.guest.tick(createFrameInput({ frame: 1 })));
  expect(expected.commands.filter((c) => c.tag === 'apply-impulse')).toHaveLength(1);
  const second = boot();
  second.guest.restore(saved);
  expect(second.guest.tick(createFrameInput({ frame: 1 }))).toEqual(expected);
  expect(second.host.log_).toEqual([]);
});
