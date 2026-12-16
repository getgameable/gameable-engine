import { expect, it } from 'vitest';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import type { ActorHandle } from '../../types';
import { MeshActor } from './MeshActor';
import { runScene } from './testSupport';

it('spawns independent mesh props, fixed box collision and tint; destroys all bodies', () => {
  let actor!: ActorHandle;
  const run = runScene({
    init(ctx) {
      actor = spawnActor(ctx, MeshActor, {
        position: { x: 2, y: 3, z: 4 },
        yaw: 90,
        props: {
          asset: 'crate',
          scale: [2, 3, 4],
          tint: [0.2, 0.4, 0.6],
          collision: 'block',
          halfExtents: [1, 2, 3],
        },
      });
      spawnActor(ctx, MeshActor, {
        position: { x: 0, y: 0, z: 0 },
        props: { asset: 'crate' },
      });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 1) destroyActor(ctx, actor);
      },
    ],
  });
  const commands = run.outputs[0].commands;
  const bodies = commands.filter((c) => c.tag === 'add-body');
  expect(bodies).toHaveLength(1);
  expect(bodies[0].val).toMatchObject({
    kind: 'fixed',
    shape: { kind: 'box', halfExtents: { x: 1, y: 2, z: 3 } },
  });
  const tint = commands.find((c) => c.tag === 'set-material-param');
  expect(tint?.val).toMatchObject({
    name: 'color',
    value: {
      tag: 'color',
      val: { r: Math.fround(0.2), g: Math.fround(0.4), b: Math.fround(0.6), a: 1 },
    },
  });
  const transforms = run.outputs[0].transforms;
  const mesh = actor.component('mesh');
  const row = Array.from(transforms).findIndex((v, i) => i % 12 === 0 && v === mesh);
  expect(Array.from(transforms.slice(row + 9, row + 12))).toEqual([2, 3, 4]);
  expect(run.outputs[1].commands.filter((c) => c.tag === 'remove-body')).toHaveLength(1);
  expect(run.outputs[1].commands.filter((c) => c.tag === 'despawn')).toHaveLength(3);
  expect(run.host.warnings()).toEqual([]);
});

it('supports an empty default mesh and rejects invalid box dimensions before creating entities', () => {
  const run = runScene({
    init(ctx) {
      spawnActor(ctx, MeshActor, { position: { x: 0, y: 0, z: 0 } });
      expect(() =>
        spawnActor(ctx, MeshActor, {
          position: { x: 0, y: 0, z: 0 },
          props: { halfExtents: [-1, 1, 1] },
        }),
      ).toThrow('halfExtents');
    },
  });
  expect(run.outputs[0].commands.filter((c) => c.tag === 'add-body')).toHaveLength(0);
  expect(run.host.warnings()).toEqual([]);
});
