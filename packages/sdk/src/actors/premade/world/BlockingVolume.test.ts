import { expect, it } from 'vitest';
import { spawnActor } from '../../spawn';
import { BlockingVolume } from './BlockingVolume';
import { runWorld } from './testHelpers';
it('BlockingVolume makes invisible fixed bodies with independent dimensions', () => {
  const run = runWorld({
    init(ctx) {
      spawnActor(ctx, BlockingVolume, {
        position: { x: 0, y: 0, z: 0 },
        props: { halfExtents: [4, 2, 1] },
      });
      spawnActor(ctx, BlockingVolume, { position: { x: 5, y: 0, z: 0 } });
    },
  });
  const bodies = run.commands.filter((c) => c.tag === 'add-body').map((c) => c.val);
  expect(
    bodies.map((c) => [
      c.kind,
      c.shape.halfExtents.x,
      c.shape.halfExtents.y,
      c.shape.halfExtents.z,
    ]),
  ).toEqual([
    ['fixed', 4, 2, 1],
    ['fixed', 1, 1, 1],
  ]);
  expect(bodies.every((c) => !c.flags.sensor)).toBe(true);
  expect(run.host.log_).toEqual([]);
});
it('BlockingVolume rejects invalid dimensions before spawning a body', () => {
  runWorld({
    init(ctx) {
      expect(() =>
        spawnActor(ctx, BlockingVolume, {
          position: { x: 0, y: 0, z: 0 },
          props: { halfExtents: [-1, 2, 3] },
        }),
      ).toThrow('Invalid actor dimensions');
    },
  });
});
