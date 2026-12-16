import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadJolt, type JoltModule } from './jolt.js';
import {
  createPhysicsWorld,
  type BodyArgs,
  type JointAxis,
  type JointKind,
  type PhysicsWorld,
} from './world.js';
let jolt: JoltModule;
const worlds: PhysicsWorld[] = [];
beforeAll(async () => {
  jolt = await loadJolt();
});
afterEach(() => {
  for (const world of worlds) world.dispose();
  worlds.length = 0;
  vi.restoreAllMocks();
});
function body(id: number, position: BodyArgs['position'] = [0, 0, 0]): BodyArgs {
  return {
    id,
    shape: 'box',
    dims: [0.2, 0.4, 0.3],
    position,
    rotation: [0, 0, 0, 1],
    mass: 1,
    kind: 'dynamic',
    layer: 1,
    mask: 0,
    friction: 0,
    restitution: 0,
    linearDamping: 0,
    angularDamping: 0,
  };
}
function world(): PhysicsWorld {
  const w = createPhysicsWorld(jolt, { gravity: [0, 0, 0], maxBodies: 64 });
  worlds.push(w);
  w.addBody(body(1));
  return w;
}
function step(w: PhysicsWorld, count = 120): void {
  for (let i = 0; i < count; i += 1) w.step(1 / 60);
}
function pose(w: PhysicsWorld): Float32Array {
  const out = new Float32Array(60);
  w.readBodies(out);
  return out;
}
const locked: JointAxis = { mode: 'locked', min: 0, max: 0 };

describe('game joints', () => {
  it.each<JointKind>(['fixed', 'point', 'hinge', 'slider', 'distance', 'six-dof'])(
    'creates and removes %s to world and between bodies',
    (kind) => {
      const w = world();
      w.addBody(body(2, [2, 0, 0]));
      expect(w.addJoint({ id: 0xffffffff, kind, bodyA: 1, bodyB: null, anchor: [0, 0, 0] })).toBe(
        true,
      );
      expect(w.addJoint({ id: 2, kind, bodyA: 1, bodyB: 2, anchor: [1, 0, 0] })).toBe(true);
      step(w, 2);
      expect(w.jointIds()).toEqual([2, 0xffffffff]);
      w.removeBody(1);
      expect(w.jointIds()).toEqual([]);
      expect(w.hasJoint(2)).toBe(false);
    },
  );
  it('fixed preserves a rotated relative pose and point preserves its anchor while rotating', () => {
    const fixed = world();
    fixed.setTransform(1, [0, 0, 0], [0, Math.sin(0.3), 0, Math.cos(0.3)]);
    fixed.addJoint({ id: 1, kind: 'fixed', bodyA: 1, bodyB: null, anchor: [0, 0, 0] });
    fixed.setVelocity(1, [1, 2, 3], [2, 3, 4]);
    step(fixed);
    expect(pose(fixed)[2]).toBeCloseTo(0, 3);
    expect(pose(fixed)[3]).toBeCloseTo(0, 3);
    expect(pose(fixed)[1]).toBeCloseTo(0, 3);
    expect(pose(fixed)[5]).toBeCloseTo(Math.sin(0.3), 3);
    expect(fixed.jointValue(1)).toBeNull();
    const point = world();
    point.addJoint({ id: 1, kind: 'point', bodyA: 1, bodyB: null, anchor: [0, 0, 0] });
    point.setVelocity(1, [1, 2, 3], [0, 2, 0]);
    step(point, 30);
    expect(pose(point)[1]).toBeCloseTo(0, 3);
    expect(pose(point)[5]).not.toBeCloseTo(0, 1);
    expect(point.jointValue(1)).toBeNull();
  });
  it.each<JointKind>(['hinge', 'slider'])('%s holds limits and locks other axes', (kind) => {
    const w = world();
    w.addJoint({ id: 1, kind, bodyA: 1, bodyB: null, anchor: [0, 0, 0], min: -0.3, max: 0.3 });
    w.setVelocity(1, [5, 5, 5], [5, 5, 5]);
    step(w);
    expect(Math.abs(w.jointValue(1)!)).toBeLessThan(0.32);
    const row = pose(w);
    if (kind === 'hinge') {
      expect(row[1]).toBeCloseTo(0, 3);
      expect(row[4]).toBeCloseTo(0, 3);
      expect(row[6]).toBeCloseTo(0, 3);
    } else {
      expect(row[2]).toBeCloseTo(0, 3);
      expect(row[3]).toBeCloseTo(0, 3);
      expect(row[7]).toBeCloseTo(1, 3);
    }
  });
  it('distance limits length and a soft limit oscillates', () => {
    const w = world();
    w.addJoint({
      id: 1,
      kind: 'distance',
      bodyA: 1,
      bodyB: null,
      anchor: [0, 0, 0],
      anchorB: [0, 2, 0],
      min: 1,
      max: 2,
    });
    w.setVelocity(1, [0, -8, 0], [0, 0, 0]);
    step(w);
    expect(w.jointValue(1)).toBeGreaterThanOrEqual(0.99);
    expect(w.jointValue(1)).toBeLessThanOrEqual(2.01);
    const soft = world();
    soft.addJoint({
      id: 1,
      kind: 'distance',
      bodyA: 1,
      bodyB: null,
      anchor: [0, 0, 0],
      anchorB: [0, 2, 0],
      min: 2,
      max: 2,
      spring: { frequency: 2, damping: 0.05 },
    });
    soft.setVelocity(1, [0, -5, 0], [0, 0, 0]);
    let above = false,
      below = false;
    for (let i = 0; i < 120; i += 1) {
      soft.step(1 / 60);
      above ||= soft.jointValue(1)! > 2.05;
      below ||= soft.jointValue(1)! < 1.95;
    }
    expect(above && below).toBe(true);
  });
  it('six-dof respects free, locked and limited translation axes', () => {
    const w = world();
    w.addJoint({
      id: 1,
      kind: 'six-dof',
      bodyA: 1,
      bodyB: null,
      anchor: [0, 0, 0],
      axes: [
        { mode: 'free', min: 0, max: 0 },
        locked,
        { mode: 'limited', min: -0.2, max: 0.2 },
        locked,
        locked,
        locked,
      ],
    });
    w.setVelocity(1, [2, 2, 2], [2, 2, 2]);
    step(w);
    expect(Math.abs(w.jointValue(1, 0)!)).toBeGreaterThan(1);
    expect(w.jointValue(1, 1)).toBeCloseTo(0, 3);
    expect(Math.abs(w.jointValue(1, 2)!)).toBeLessThan(0.22);
    for (let i = 3; i < 6; i += 1) expect(w.jointValue(1, i)).toBeCloseTo(0, 3);
  });
  it.each<JointKind>(['hinge', 'slider'])(
    '%s velocity and position motors, off, and wake',
    (kind) => {
      const w = world();
      w.addBody(body(2));
      w.addJoint({ id: 1, kind, bodyA: 1, bodyB: 2, anchor: [0, 0, 0] });
      w.sleep(1);
      w.sleep(2);
      expect(w.isAwake(1)).toBe(false);
      expect(w.setJointMotor(1, 0, 'velocity', 0.5, 0)).toBe(true);
      expect(w.isAwake(1) && w.isAwake(2)).toBe(true);
      step(w, 30);
      const before = w.jointValue(1)!;
      step(w, 30);
      expect(w.jointValue(1)! - before).toBeCloseTo(0.25, 2);
      w.setJointMotor(1, 0, 'position', 0.8, 0);
      step(w);
      expect(w.jointValue(1)).toBeCloseTo(0.8, 2);
      w.setJointMotor(1, 0, 'off', 0, 0);
      w.setVelocity(
        1,
        kind === 'slider' ? [1, 0, 0] : [0, 0, 0],
        kind === 'hinge' ? [0, 1, 0] : [0, 0, 0],
      );
      w.setVelocity(2, [0, 0, 0], [0, 0, 0]);
      step(w, 30);
      expect(w.jointValue(1)).toBeGreaterThan(1.1);
      expect(w.setJointMotor(1, 1, 'position', 0, 0)).toBe(false);
    },
  );
  it.each([0, 1, 2, 3, 4, 5])(
    'six-dof motor axis %i reaches velocity and position target',
    (axis) => {
      const w = world();
      const axes = [locked, locked, locked, locked, locked, locked];
      axes[axis] = { mode: 'free', min: 0, max: 0 };
      w.addJoint({ id: 1, kind: 'six-dof', bodyA: 1, bodyB: null, anchor: [0, 0, 0], axes });
      w.setJointMotor(1, axis, 'velocity', 0.4, 0);
      step(w, 30);
      const before = w.jointValue(1, axis)!;
      step(w, 30);
      expect(w.jointValue(1, axis)! - before).toBeCloseTo(0.2, 2);
      w.setJointMotor(1, axis, 'position', 0.7, 0);
      step(w);
      expect(w.jointValue(1, axis)).toBeCloseTo(0.7, 2);
      expect(w.setJointMotor(1, axis, 'off', 0, 0)).toBe(true);
    },
  );
  it('rejects duplicate ids, unknown bodies and capacity with one warning per cause', () => {
    const w = createPhysicsWorld(jolt, { maxJoints: 1 });
    worlds.push(w);
    w.addBody(body(1));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const args = {
      id: 0xffffffff,
      kind: 'fixed' as const,
      bodyA: 1,
      bodyB: null,
      anchor: [0, 0, 0] as const,
    };
    w.addJoint(args);
    for (let i = 0; i < 2; i += 1) {
      expect(w.addJoint(args)).toBe(false);
      expect(w.addJoint({ ...args, id: 2 })).toBe(false);
    }
    w.removeJoint(args.id);
    for (let i = 0; i < 2; i += 1) expect(w.addJoint({ ...args, bodyA: 99 })).toBe(false);
    expect(warn).toHaveBeenCalledTimes(3);
    expect(w.removeJoint(99)).toBe(false);
    expect(w.jointValue(99)).toBeNull();
    expect(w.setJointMotor(99, 0, 'off', 0, 0)).toBe(false);
  });
  it('destroys every settings object and removes constraints before dispose', () => {
    const destroy = vi.spyOn(jolt, 'destroy');
    const remove = vi.spyOn(jolt.PhysicsSystem.prototype, 'RemoveConstraint');
    const w = world();
    const kinds: JointKind[] = ['fixed', 'point', 'hinge', 'slider', 'distance', 'six-dof'];
    kinds.forEach((kind, id) => w.addJoint({ id, kind, bodyA: 1, bodyB: null, anchor: [0, 0, 0] }));
    const settings = destroy.mock.calls.filter(
      ([value]) => value instanceof jolt.TwoBodyConstraintSettings,
    );
    expect(settings).toHaveLength(6);
    w.dispose();
    expect(remove).toHaveBeenCalledTimes(6);
    expect(w.jointIds()).toEqual([]);
  });
  it('replays a hinged door and motorized slider bit-identically', () => {
    function run(): Float32Array {
      const w = world();
      w.addBody(body(2, [3, 0, 0]));
      w.addJoint({
        id: 1,
        kind: 'hinge',
        bodyA: 1,
        bodyB: null,
        anchor: [-0.2, 0, 0],
        min: -1,
        max: 1,
      });
      w.addJoint({
        id: 2,
        kind: 'slider',
        bodyA: 2,
        bodyB: null,
        anchor: [3, 0, 0],
        min: -2,
        max: 2,
      });
      w.setJointMotor(1, 0, 'position', 0.8, 10);
      w.setJointMotor(2, 0, 'velocity', 0.5, 10);
      step(w, 300);
      return pose(w);
    }
    expect(new Uint32Array(run().buffer)).toEqual(new Uint32Array(run().buffer));
  });
});

it('steady motor and coordinate reads construct no Jolt scratch objects', () => {
  const w = world();
  w.addJoint({
    id: 1,
    kind: 'six-dof',
    bodyA: 1,
    bodyB: null,
    anchor: [0, 0, 0],
    axes: Array.from({ length: 6 }, () => ({ mode: 'free', min: 0, max: 0 })),
  });
  const vector = vi.spyOn(jolt, 'Vec3');
  const quaternion = vi.spyOn(jolt, 'Quat');
  for (let i = 0; i < 120; i += 1) {
    for (let axis = 0; axis < 6; axis += 1) {
      w.setJointMotor(1, axis, 'position', 0.1, 10);
      expect(w.jointValue(1, axis)).not.toBeNull();
    }
    w.step(1 / 60);
  }
  expect(vector).not.toHaveBeenCalled();
  expect(quaternion).not.toHaveBeenCalled();
});

it('removes joints naming the second body and ignores mutations to construction arguments', () => {
  const w = world();
  w.addBody(body(2));
  const args = {
    id: 1,
    kind: 'hinge' as JointKind,
    bodyA: 1,
    bodyB: 2,
    anchor: [0, 0, 0] as const,
  };
  w.addJoint(args);
  args.kind = 'fixed';
  args.bodyA = 99;
  expect(w.setJointMotor(1, 0, 'position', 0.3, 0)).toBe(true);
  step(w);
  expect(w.jointValue(1)).toBeCloseTo(0.3, 2);
  w.removeBody(2);
  expect(w.jointIds()).toEqual([]);
});

it.each([3, 4, 5])('six-dof rotation axis %i respects limits', (axis) => {
  const w = world();
  const axes = [locked, locked, locked, locked, locked, locked];
  axes[axis] = { mode: 'limited', min: -0.3, max: 0.3 };
  w.addJoint({ id: 1, kind: 'six-dof', bodyA: 1, bodyB: null, anchor: [0, 0, 0], axes });
  w.setJointMotor(1, axis, 'velocity', 2, 0);
  step(w);
  expect(w.jointValue(1, axis)).toBeGreaterThan(0.25);
  expect(w.jointValue(1, axis)).toBeLessThan(0.32);
});

it('fixed keeps two moving bodies at their relative pose', () => {
  const w = world();
  w.addBody(body(2, [2, 0, 0]));
  w.addJoint({ id: 1, kind: 'fixed', bodyA: 1, bodyB: 2, anchor: [1, 0, 0] });
  w.applyImpulse(1, [0, 2, 0]);
  step(w);
  const row = pose(w);
  expect(Math.hypot(row[16] - row[1], row[17] - row[2], row[18] - row[3])).toBeCloseTo(2, 2);
  for (let i = 4; i < 8; i += 1) expect(row[15 + i]).toBeCloseTo(row[i], 3);
});

it.each([null, 2])('slider positive target moves A along +axis relative to B=%s', (bodyB) => {
  const w = world();
  if (bodyB !== null) w.addBody({ ...body(2, [0, 2, 0]), kind: 'static' });
  w.addJoint({ id: 1, kind: 'slider', bodyA: 1, bodyB, anchor: [0, 0, 0], axis: [1, 0, 0] });
  w.setJointMotor(1, 0, 'position', 1.5, 0);
  step(w);
  expect(pose(w)[1]).toBeCloseTo(1.5, 2);
  expect(w.jointValue(1)).toBeCloseTo(1.5, 2);
});

function door(w: PhysicsWorld): void {
  w.removeBody(1);
  w.addBody({ ...body(1, [0.5, 1, 0]), dims: [0.5, 1, 0.05], mass: 10 });
}

it('hinge positive target rotates a door by the right-hand rule about +y', () => {
  const w = world();
  door(w);
  w.addJoint({ id: 1, kind: 'hinge', bodyA: 1, bodyB: null, anchor: [0, 1, 0], axis: [0, 1, 0] });
  w.setJointMotor(1, 0, 'position', Math.PI / 2, 0);
  step(w);
  expect(Math.abs(pose(w)[3] + 0.5)).toBeLessThan(0.05);
  expect(w.jointValue(1)).toBeCloseTo(Math.PI / 2, 2);
});

it.each<JointKind>(['hinge', 'slider'])(
  '%s limit holds against the default velocity motor for 3 s',
  (kind) => {
    const w = world();
    door(w);
    const max = kind === 'hinge' ? Math.PI / 4 : 1;
    w.addJoint({ id: 1, kind, bodyA: 1, bodyB: null, anchor: [0, 1, 0], min: -max, max });
    w.setJointMotor(1, 0, 'velocity', 3, 0);
    step(w, 180);
    expect(w.jointValue(1)).toBeGreaterThan(max - 0.05);
    expect(w.jointValue(1)).toBeLessThan(max + (kind === 'hinge' ? 0.05 : 0.02));
  },
);

it.each([0, 4])('six-dof positive motor axis %i moves A in the world frame', (axis) => {
  const w = world();
  const axes = [locked, locked, locked, locked, locked, locked];
  axes[axis] = { mode: 'free', min: 0, max: 0 };
  w.addJoint({ id: 1, kind: 'six-dof', bodyA: 1, bodyB: null, anchor: [0, 0, 0], axes });
  w.setJointMotor(1, axis, 'position', 0.7, 0);
  step(w);
  const row = pose(w);
  expect(axis === 0 ? row[1] : 2 * Math.atan2(row[5], row[7])).toBeCloseTo(0.7, 2);
  expect(w.jointValue(1, axis)).toBeCloseTo(0.7, 2);
});

it.each([undefined, { min: 2, max: 1 }])(
  'distance without valid limits is a rigid rod: %s',
  (limits) => {
    const w = world();
    w.addJoint({
      id: 1,
      kind: 'distance',
      bodyA: 1,
      bodyB: null,
      anchor: [0, 0, 0],
      anchorB: [0, 2, 0],
      ...limits,
    });
    w.setVelocity(1, [0, -8, 0], [0, 0, 0]);
    step(w);
    expect(w.jointValue(1)).toBeCloseTo(2, 2);
    expect(pose(w)[2]).toBeCloseTo(0, 2);
  },
);

it('preserves an explicit positive motor force ceiling', () => {
  const w = world();
  w.addJoint({ id: 1, kind: 'slider', bodyA: 1, bodyB: null, anchor: [0, 0, 0] });
  w.setJointMotor(1, 0, 'velocity', 10, 1);
  step(w, 60);
  // A 1 kg body driven by 1 N gains 1 m/s in one second.
  expect(pose(w)[8]).toBeCloseTo(1, 3);
});

it('distance keeps anchorB on B when Jolt body order is reversed', () => {
  const w = world();
  w.addJoint({
    id: 1,
    kind: 'distance',
    bodyA: 1,
    bodyB: null,
    anchor: [0, 0, 0],
    anchorB: [0, 2, 0],
  });
  w.setVelocity(1, [2, 0, 0], [0, 0, 0]);
  step(w, 30);
  expect(pose(w)[1]).toBeGreaterThan(0.8);
  expect(pose(w)[2]).toBeGreaterThan(0.1);
  expect(w.jointValue(1)).toBeCloseTo(2, 2);
});
