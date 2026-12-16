import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { RigidBody } from '../../../ecs';
import { physics } from '../../../physics';
import { defineActor } from '../../registry';
import { box, scene } from '../../components';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { actors } from '../../query';
import { runWorld } from '../world/testHelpers';
import {
  physicsJoint,
  constraintValue,
  setConstraintMotor,
  breakConstraint,
  type ConstraintKind,
} from './physicsJoint';

const origin = { x: 0, y: 0, z: 0 };
const body = defineActor('ConstraintTestBody', {
  components: { root: box([0.5, 0.5, 0.5], { body: 'dynamic' }) },
});
const kinds: ConstraintKind[] = ['hinge', 'slider', 'point', 'fixed', 'distance'];
it.each(kinds)(
  '%s emits one joint at the transformed anchor, passing limits and spring through the facade',
  (kind) => {
    const cls = defineActor(`ConstraintKind_${kind}`, {
      components: {
        root: box([1, 1, 1], { body: 'dynamic' }),
        joint: physicsJoint({
          kind,
          offset: [0, 0, 2],
          axis: [0, 0, 1],
          min: -30,
          max: 60,
          spring: { frequency: 2, damping: 0.5 },
          motor: { mode: 'position', target: 45, maxForce: 20 },
        }),
      },
    });
    const run = runWorld(
      {
        init(ctx) {
          spawnActor(ctx, cls, { position: { x: 3, y: 4, z: 5 }, yaw: 90 });
        },
      },
      1,
    );
    const joints = run.commands.filter((c) => c.tag === 'add-joint');
    expect(joints).toHaveLength(1);
    const joint = joints[0].val;
    expect(joint.kind).toBe(kind);
    expect(joint.bodyB).toBeUndefined();
    expect(joint.anchor.x).toBeCloseTo(5);
    expect(joint.anchor.y).toBeCloseTo(4);
    expect(joint.anchor.z).toBeCloseTo(5);
    if (kind === 'hinge' || kind === 'slider') {
      expect(joint.axis.x).toBeCloseTo(1);
      expect(joint.axis.y).toBeCloseTo(0);
      expect(joint.axis.z).toBeCloseTo(0);
    } else expect(joint.axis).toEqual({ x: 0, y: 1, z: 0 });
    if (kind === 'hinge' || kind === 'slider' || kind === 'distance') {
      const scale = kind === 'hinge' ? Math.PI / 180 : 1;
      expect(joint.limitMin).toBeCloseTo(-30 * scale);
      expect(joint.limitMax).toBeCloseTo(60 * scale);
      expect(joint.spring).toEqual({ frequency: 2, damping: 0.5 });
    }
    const motor = run.commands.find((c) => c.tag === 'set-joint-motor');
    expect(motor?.val).toMatchObject({ mode: 'position', maxForce: 20 });
    expect(motor?.val.target).toBeCloseTo(kind === 'hinge' ? Math.PI / 4 : 45);
    const next = run.guest.tick(createFrameInput({ frame: 1 }));
    expect(next.commands.filter((c) => c.tag === 'add-joint')).toEqual([]);
    expect(run.host.log_).toEqual([]);
  },
);

it('resolves bodies spawned later by name, and applies component-local rotation to the axis', () => {
  const cls = defineActor('ConstraintNamed', {
    components: {
      root: scene(),
      joint: physicsJoint({
        kind: 'hinge',
        actorA: 'a',
        actorB: 'b',
        rotation: { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 },
      }),
    },
  });
  let a = 0,
    b = 0;
  const run = runWorld(
    {
      init(ctx) {
        spawnActor(ctx, cls, { position: origin });
        a = RigidBody.handle[spawnActor(ctx, body, { name: 'a', position: origin }).entity];
        b = RigidBody.handle[spawnActor(ctx, body, { name: 'b', position: origin }).entity];
      },
    },
    1,
  );
  const joint = run.commands.find((c) => c.tag === 'add-joint')!;
  expect(joint.val).toMatchObject({ bodyA: a, bodyB: b });
  expect(joint.val.axis.y).toBeCloseTo(0);
  expect(joint.val.axis.z).toBeCloseTo(1);
  expect(joint.val.limitMin).toBeGreaterThan(joint.val.limitMax);
  expect(run.host.log_).toEqual([]);
});

const constrained = defineActor('ConstraintLifecycle', {
  components: {
    root: box([1, 1, 1], { body: 'dynamic' }),
    joint: physicsJoint({ kind: 'hinge' }),
  },
});
it.each(['destroy', 'break'] as const)(
  '%s releases exactly once, even when called repeatedly',
  (action) => {
    const run = runWorld(
      {
        init(ctx) {
          spawnActor(ctx, constrained, { name: 'joint', position: origin });
        },
        systems: [
          (ctx) => {
            if (ctx.frame !== 0) return;
            const actor = actors.named('joint')!;
            if (action === 'break') {
              breakConstraint(ctx, actor);
              breakConstraint(ctx, actor, 'joint');
              expect(constraintValue(actor)).toBeNull();
            }
            destroyActor(ctx, actor);
            destroyActor(ctx, actor);
          },
        ],
      },
      1,
    );
    expect(run.commands.filter((c) => c.tag === 'add-joint')).toHaveLength(1);
    expect(run.commands.filter((c) => c.tag === 'remove-joint')).toHaveLength(1);
    expect(run.host.log_).toEqual([]);
  },
);

it('break before the first step prevents creation, and bodyless actors create no joint', () => {
  const bodyless = defineActor('ConstraintBodyless', {
    components: { root: scene(), joint: physicsJoint({ kind: 'point' }) },
  });
  const run = runWorld(
    {
      init(ctx) {
        breakConstraint(ctx, spawnActor(ctx, constrained, { position: origin }));
        spawnActor(ctx, bodyless, { position: origin });
      },
    },
    2,
  );
  expect(run.commands.filter((c) => c.tag === 'add-joint' || c.tag === 'remove-joint')).toEqual([]);
  expect(run.host.log_).toEqual([]);
});

it.each(['actorA', 'actorB'] as const)(
  'logs a missing %s once across repeated steps without creating a joint',
  (field) => {
    const cls = defineActor(`ConstraintMissing_${field}`, {
      components: {
        root: box([1, 1, 1], { body: 'dynamic' }),
        joint: physicsJoint({ kind: 'hinge', [field]: 'missing-body' }),
      },
    });
    const run = runWorld(
      {
        init(ctx) {
          spawnActor(ctx, cls, { position: origin });
        },
      },
      4,
    );
    expect(run.host.log_).toHaveLength(1);
    expect(JSON.stringify(run.host.log_)).toContain('missing-body');
    expect(run.commands.filter((c) => c.tag === 'add-joint')).toEqual([]);
  },
);

it('motor updates convert once and readback returns the facade value', () => {
  const run = runWorld(
    {
      init(ctx) {
        spawnActor(ctx, constrained, { name: 'joint', position: origin });
      },
      systems: [
        (ctx) => {
          const actor = actors.named('joint')!;
          if (ctx.frame === 0) {
            expect(constraintValue(actor)).toBeNull();
            setConstraintMotor(ctx, actor, { mode: 'velocity', target: 180, maxForce: 9 });
            expect(() => constraintValue(actor, 'root')).toThrow(/Not a physics constraint/);
          } else {
            expect(constraintValue(actor, 'joint')).toBeCloseTo(90);
            const id = (actor.state.joint as { joint: number }).joint;
            expect(constraintValue(actor)).toBe(physics.jointValue(id));
          }
        },
      ],
    },
    1,
  );
  expect(run.commands.find((c) => c.tag === 'set-joint-motor')?.val).toMatchObject({
    mode: 'velocity',
    maxForce: 9,
  });
  expect(run.commands.find((c) => c.tag === 'set-joint-motor')?.val.target).toBeCloseTo(Math.PI);
  run.host.jointValue = () => Math.PI / 2;
  run.guest.tick(createFrameInput({ frame: 1 }));
  expect(run.host.log_).toEqual([]);
});

it('snapshot restore retains the joint ID without creation and replays motor conversion and one removal', () => {
  function boot() {
    return runWorld(
      {
        init(ctx) {
          spawnActor(ctx, constrained, { name: 'joint', position: origin });
        },
        systems: [
          (ctx) => {
            const actor = actors.named('joint')!;
            if (ctx.frame === 1) setConstraintMotor(ctx, actor, { mode: 'position', target: 90 });
            if (ctx.frame === 2) {
              breakConstraint(ctx, actor);
              breakConstraint(ctx, actor);
            }
            if (ctx.frame === 3) destroyActor(ctx, actor);
          },
        ],
      },
      1,
    );
  }
  const first = boot();
  const saved = first.guest.snapshot();
  const expected = [1, 2, 3].map((frame) =>
    structuredClone(first.guest.tick(createFrameInput({ frame }))),
  );
  const second = boot();
  second.guest.restore(saved);
  const actual = [1, 2, 3].map((frame) =>
    structuredClone(second.guest.tick(createFrameInput({ frame }))),
  );
  expect(actual).toEqual(expected);
  const commands = actual.flatMap((out) => out.commands);
  expect(commands.filter((c) => c.tag === 'add-joint')).toEqual([]);
  expect(commands.filter((c) => c.tag === 'remove-joint')).toHaveLength(1);
  expect(commands.find((c) => c.tag === 'set-joint-motor')?.val.target).toBeCloseTo(Math.PI / 2);
  expect(second.host.log_).toEqual([]);
});

it('derived lifecycle hooks preserve the component joint creation and cleanup', () => {
  const derived = defineActor('ConstraintDerived', {
    ...constrained.spec,
    beginPlay() {},
    tick() {},
    endPlay() {},
  });
  const run = runWorld(
    {
      init(ctx) {
        spawnActor(ctx, derived, { position: origin, name: 'derived' });
      },
      systems: [
        (ctx) => {
          destroyActor(ctx, actors.named('derived')!);
        },
      ],
    },
    1,
  );
  expect(run.commands.filter((c) => c.tag === 'add-joint')).toHaveLength(1);
  expect(run.commands.filter((c) => c.tag === 'remove-joint')).toHaveLength(1);
  expect(run.host.log_).toEqual([]);
});
