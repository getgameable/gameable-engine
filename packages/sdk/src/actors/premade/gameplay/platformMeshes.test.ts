import { expect, it } from 'vitest';
import { SoftPlatform } from './softPlatform';
import { JumpPad } from './jumpPad';
import { spawnActor } from '../../spawn';
import type { ActorClass, ActorHandle } from '../../types';
import { runScene } from '../scene/testSupport';

function meshTests<P extends object>(cls: ActorClass<P>, props: Partial<P>) {
  it(`renders optional ${cls.name} meshes with independent scale and tint`, () => {
    let actor!: ActorHandle;
    const run = runScene(
      {
        init(ctx) {
          actor = spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 0 }, props });
        },
      },
      1,
    );
    const out = run.outputs[0];
    const spawnedMesh = out.commands.find(
      (c) => c.tag === 'spawn' && c.val.entity === actor.component('mesh'),
    );
    expect(spawnedMesh?.val).toMatchObject({ asset: expect.any(Number) as number });
    expect(out.commands.find((c) => c.tag === 'set-material-param')?.val).toMatchObject({
      entity: actor.component('mesh'),
      name: 'color',
      value: {
        tag: 'color',
        val: { r: Math.fround(0.2), g: Math.fround(0.4), b: Math.fround(0.6), a: 1 },
      },
    });
    const row = Array.from(out.transforms).findIndex(
      (v, i) => i % 12 === 0 && v === actor.component('mesh'),
    );
    expect(Array.from(out.transforms.slice(row + 9, row + 12))).toEqual([2, 3, 4]);
    const bodies = out.commands.filter((c) => c.tag === 'add-body');
    if (cls.name === 'JumpPad') {
      expect(bodies).toHaveLength(1);
      expect(bodies[0].val).toMatchObject({
        shape: { kind: 'box', halfExtents: { x: 1, y: 0.5, z: 1 } },
      });
    } else {
      expect(bodies).toHaveLength(1);
      expect(bodies[0].val).toMatchObject({
        body: 0,
        shape: { kind: 'box', halfExtents: { x: 2, y: Math.fround(0.15), z: 1 } },
      });
    }
    expect(run.host.warnings()).toEqual([]);
  });

  it(`keeps ${cls.name} invisible with the default empty asset`, () => {
    const run = runScene(
      {
        init(ctx) {
          spawnActor(ctx, cls, { position: { x: 0, y: 0, z: 0 } });
        },
      },
      1,
    );
    const spawns = run.outputs[0].commands.filter((c) => c.tag === 'spawn');
    expect(spawns).toHaveLength(2);
    for (const spawn of spawns) expect(spawn.val.asset).toBeUndefined();
    expect(run.host.warnings()).toEqual([]);
  });
}
meshTests(SoftPlatform, { asset: 'crate', scale: [2, 3, 4], tint: [0.2, 0.4, 0.6] });
meshTests(JumpPad, { asset: 'crate', scale: [2, 3, 4], tint: [0.2, 0.4, 0.6] });
