import { expect, it } from 'vitest';
import { rotatingMovement } from './rotatingMovement';
import { scene } from '../../../components';
import { defineActor } from '../../../registry';
import { spawnActor } from '../../../spawn';
import { boot, origin } from '../testUtils';
import type { ActorHandle } from '../../../types';

it('rotates at degrees per second on the authority, preserving unit rotation', () => {
  let actor!: ActorHandle;
  const cls = defineActor('SpinMovement', {
    components: { root: scene(), spin: rotatingMovement({ degreesPerSecond: [0, 90, 0] }) },
  });
  const env = boot({
    init(ctx) {
      actor = spawnActor(ctx, cls, { position: origin });
    },
  });
  env.run(60);
  expect(actor.rotation.y).toBeCloseTo(Math.SQRT1_2, 5);
  expect(actor.rotation.w).toBeCloseTo(Math.SQRT1_2, 5);
});
it('rejects invalid rates and does not integrate clients', () => {
  expect(() => rotatingMovement({ degreesPerSecond: [0, NaN, 0] })).toThrow();
  let actor!: ActorHandle;
  const cls = defineActor('ClientSpin', {
    components: { root: scene(), spin: rotatingMovement({ degreesPerSecond: [90, 10, 20] }) },
  });
  const env = boot(
    {
      init(ctx) {
        actor = spawnActor(ctx, cls, { position: origin });
      },
    },
    { client: true },
  );
  env.run(5);
  expect(actor.rotation).toEqual({ x: 0, y: 0, z: 0, w: 1 });
});
