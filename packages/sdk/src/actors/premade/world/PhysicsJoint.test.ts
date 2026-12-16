import { expect, it } from 'vitest';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import { createGuest } from '../../../runtime';
import { defineGame } from '../../../defineGame';
import { spawnActor } from '../../spawn';
import { breakConstraint, setConstraintMotor } from '../components/physicsJoint';
import { PhysicsJoint } from './PhysicsJoint';
import { box } from '../../components';
import { defineActor } from '../../registry';
import { actors } from '../../query';
import { destroyActor } from '../../lifecycle';
import { runWorld } from './testHelpers';

const body = defineActor('ConstraintLevelBody', {
  components: { root: box([1, 1, 1], { body: 'dynamic' }) },
});
it('a level constraint resolves subsequent named actors and uses every prop', () => {
  const run = runWorld(
    {
      level: {
        format: 1,
        actors: [
          {
            class: 'PhysicsJoint',
            name: 'hinge',
            position: [3, 2, 1],
            yaw: 90,
            props: {
              kind: 'hinge',
              actorA: 'door',
              actorB: 'frame',
              axis: [0, 0, 1],
              min: -90,
              max: 90,
              motorMode: 'position',
              motorTarget: 45,
              motorMaxForce: 80,
            },
          },
          { class: body.name, name: 'door', position: [0, 0, 0] },
          { class: body.name, name: 'frame', position: [1, 0, 0] },
        ],
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 1) destroyActor(ctx, actors.named('hinge')!);
        },
      ],
    },
    1,
  );
  const joints = run.commands.filter((c) => c.tag === 'add-joint');
  expect(joints).toHaveLength(1);
  expect(joints[0].val).toMatchObject({
    kind: 'hinge',
    anchor: { x: 3, y: 2, z: 1 },
  });
  expect(joints[0].val.limitMin).toBeCloseTo(-Math.PI / 2);
  expect(joints[0].val.limitMax).toBeCloseTo(Math.PI / 2);
  expect(joints[0].val.bodyB).toBeGreaterThan(0);
  expect(joints[0].val.axis.x).toBeCloseTo(1);
  expect(joints[0].val.axis.z).toBeCloseTo(0);
  expect(run.commands.find((c) => c.tag === 'set-joint-motor')?.val).toMatchObject({
    mode: 'position',
    maxForce: 80,
  });
  expect(run.commands.find((c) => c.tag === 'set-joint-motor')?.val.target).toBeCloseTo(
    Math.PI / 4,
  );
  const next = run.guest.tick(createFrameInput({ frame: 1 }));
  expect(next.commands.filter((c) => c.tag === 'remove-joint')).toHaveLength(1);
  expect(run.host.log_).toEqual([]);
});

it('level defaults anchor B to world, leave limits free and disable the motor', () => {
  const run = runWorld(
    {
      level: {
        format: 1,
        actors: [
          { class: body.name, name: 'door', position: [0, 0, 0] },
          {
            class: 'PhysicsJoint',
            position: [0, 1, 0],
            props: { kind: 'slider', actorA: 'door' },
          },
        ],
      },
    },
    1,
  );
  const joint = run.commands.find((c) => c.tag === 'add-joint')!;
  expect(joint.val.kind).toBe('slider');
  expect(joint.val.bodyB).toBeUndefined();
  expect(joint.val.limitMin).toBeGreaterThan(joint.val.limitMax);
  expect(joint.val.axis).toEqual({ x: 0, y: 1, z: 0 });
  expect(run.commands.find((c) => c.tag === 'set-joint-motor')?.val.mode).toBe('off');
  expect(run.host.log_).toEqual([]);
});

it('clients do not create joints or issue motor/removal commands', () => {
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 64 },
      init(ctx) {
        const actor = spawnActor(ctx, PhysicsJoint, { position: { x: 0, y: 0, z: 0 } });
        setConstraintMotor(ctx, actor, { mode: 'position', target: 90 });
        breakConstraint(ctx, actor);
        destroyActor(ctx, actor);
      },
    }),
  );
  guest.init(createGameConfig({ options: JSON.stringify({ net: { role: 'client' } }) }));
  const out = guest.tick(createFrameInput({ frame: 0 }));
  expect(
    out.commands.filter(
      (c) => c.tag === 'add-joint' || c.tag === 'set-joint-motor' || c.tag === 'remove-joint',
    ),
  ).toEqual([]);
  expect(host.log_).toEqual([]);
});
