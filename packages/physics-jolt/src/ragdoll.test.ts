import { Quaternion, Vector3 } from 'three/webgpu';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { loadJolt, type JoltModule } from './jolt.js';
import { clampToRange, segmentDistance, type RagdollLimit, type RagdollSpec } from './ragdoll.js';
import { createPhysicsWorld, RAGDOLL_ID_BASE, type PhysicsWorld } from './world.js';

const L_WORLD = 0b0001;
const L_PART = 0b0010;
const ALL = 0xffff;

let jolt: JoltModule;
const live: PhysicsWorld[] = [];

beforeAll(async () => {
  jolt = await loadJolt();
}, 60_000);

afterEach(() => {
  while (live.length > 0) live.pop()?.dispose();
});

/**
 * A world with a floor whose top is at y = 0.
 *
 * @returns The world.
 */
function floored(): PhysicsWorld {
  const world = createPhysicsWorld(jolt, { gravity: [0, -9.81, 0], maxBodies: 256 });
  live.push(world);
  world.addBody({
    id: 1,
    shape: 'box',
    dims: [20, 0.5, 20],
    position: [0, -0.5, 0],
    rotation: [0, 0, 0, 1],
    mass: 0,
    kind: 'static',
    layer: L_WORLD,
    mask: ALL,
    friction: 0.8,
    restitution: 0,
  });
  return world;
}

/**
 * A hinge about x, folding 0 to 120 degrees.
 *
 * @returns The limit.
 */
const hinge = (): RagdollLimit => ({
  twist: [1, 0, 0],
  plane: [0, 1, 0],
  centre: [0, 0, 0, 1],
  normalHalf: 0,
  planeHalf: 0,
  twistMin: (-2 * Math.PI) / 180,
  twistMax: (120 * Math.PI) / 180,
  margin: (8 * Math.PI) / 180,
  damp: 2.5,
  friction: 0.15,
  torque: 45,
});

/**
 * Two parts: a thigh standing on the floor and a shin above it on a hinge, both upright.
 *
 * @returns The spec.
 */
function twoParts(): RagdollSpec {
  return {
    layer: L_PART,
    mask: ALL,
    parts: [
      {
        name: 'thigh',
        parent: -1,
        mass: 7,
        shape: { kind: 'capsule', a: [0, 0.1, 0], b: [0, 0.4, 0], radius: 0.07 },
        restPosition: [0, 0.07, 0],
        restRotation: [0, 0, 0, 1],
        limit: null,
      },
      {
        name: 'shin',
        parent: 0,
        mass: 3.5,
        shape: { kind: 'capsule', a: [0, 0.5, 0], b: [0, 0.85, 0], radius: 0.05 },
        restPosition: [0, 0.47, 0],
        restRotation: [0, 0, 0, 1],
        limit: hinge(),
        linearCast: true,
      },
    ],
  };
}

/**
 * The spec's rest pose as a pose buffer.
 *
 * @param spec The spec.
 * @returns 7 floats per part.
 */
function restPoses(spec: RagdollSpec): Float32Array {
  const out = new Float32Array(spec.parts.length * 7);
  spec.parts.forEach((p, k) => {
    out.set(p.restPosition, k * 7);
    out.set(p.restRotation, k * 7 + 3);
  });
  return out;
}

describe('createRagdoll', () => {
  it('builds the parts led by their pose, asleep, and reports their ids', () => {
    const world = floored();
    const ragdoll = world.createRagdoll(twoParts());
    expect(ragdoll.count).toBe(2);
    expect(ragdoll.isKinematic(0)).toBe(true);
    expect(ragdoll.isKinematic(1)).toBe(true);
    expect(ragdoll.awake).toBe(false);
    expect(ragdoll.partIds[0]).toBe(RAGDOLL_ID_BASE);
    expect(ragdoll.partIds[1]).toBe(RAGDOLL_ID_BASE + 1);
    expect(world.ragdollPartOf(ragdoll.partIds[1])).toEqual({ ragdoll, part: 1 });
    expect(world.ragdollPartOf(1)).toBeNull();
    // The load of the hinge: the shin's weight at its lever.
    expect(ragdoll.load[1]).toBeGreaterThan(0);
    expect(ragdoll.inertia[1]).toBeGreaterThan(0);
    // The world's own bodies are not disturbed: the floor is the only guest body.
    expect(world.bodyCount).toBe(1);
    expect(world.movingBodyCount).toBe(0);
  });

  it('a part led by the pose goes where it is told and reads back', () => {
    const world = floored();
    const spec = twoParts();
    const ragdoll = world.createRagdoll(spec);
    const poses = restPoses(spec);
    poses[0] = 1;
    poses[7] = 1;
    ragdoll.place(poses);
    const out = new Float32Array(7);
    ragdoll.readPose(0, out, 0);
    expect(out[0]).toBeCloseTo(1, 5);
    expect(out[1]).toBeCloseTo(0.07, 5);
    poses[0] = 1.5;
    ragdoll.moveKinematic(0, poses, 0, 1 / 60);
    world.step(1 / 60);
    ragdoll.readPose(0, out, 0);
    expect(out[0]).toBeCloseTo(1.5, 3);
  });

  it('a chain let go falls onto the floor and comes to rest on it, not through it', () => {
    const world = floored();
    const spec = twoParts();
    const ragdoll = world.createRagdoll(spec);
    // Lift the pair a metre up and let go.
    const poses = restPoses(spec);
    poses[1] += 1;
    poses[8] += 1;
    ragdoll.place(poses);
    ragdoll.kinematic(0, false);
    ragdoll.kinematic(1, false);
    ragdoll.gravity(0, 1);
    ragdoll.gravity(1, 1);
    expect(ragdoll.awake).toBe(true);
    const out = new Float32Array(7);
    let lowest = Infinity;
    let frames = 0;
    for (; frames < 60 * 6; frames += 1) {
      world.step(1 / 60);
      ragdoll.readPose(0, out, 0);
      lowest = Math.min(lowest, out[1]);
      if (frames > 60 && !ragdoll.awake) break;
    }
    ragdoll.readPose(0, out, 0);
    // The thigh's capsule has radius 0.07: its joint can lie no lower than about the
    // radius above the floor, and never under it.
    expect(lowest).toBeGreaterThan(-0.02);
    expect(out[1]).toBeGreaterThan(0.03);
    expect(out[1]).toBeLessThan(0.6);
    ragdoll.readPose(1, out, 0);
    expect(out[1]).toBeGreaterThan(0.03);
    // It settled and went to sleep well inside six seconds.
    expect(ragdoll.awake).toBe(false);
    expect(frames).toBeLessThan(60 * 6);
    // The joint held: the shin is still within its bone's length of the thigh.
    const thigh = new Float32Array(7);
    ragdoll.readPose(0, thigh, 0);
    const d = Math.hypot(out[0] - thigh[0], out[1] - thigh[1], out[2] - thigh[2]);
    expect(d).toBeLessThan(0.5);
  });

  it('gives a row for an awake ragdoll, as readBodies lays a body out, and none for a led one', () => {
    const world = floored();
    const spec = twoParts();
    const ragdoll = world.createRagdoll(spec);
    const rows = new Float32Array(15 * 4);
    // Led by its pose (asleep to the physics): no row.
    expect(world.readRagdollRows?.(rows, 0)).toBe(0);
    const poses = restPoses(spec);
    poses[1] += 1;
    poses[8] += 1;
    ragdoll.place(poses);
    ragdoll.kinematic(0, false);
    ragdoll.kinematic(1, false);
    ragdoll.gravity(0, 1);
    ragdoll.gravity(1, 1);
    for (let k = 0; k < 10; k += 1) world.step(1 / 60);
    // Written after the rows already there (offset 1), the first part's: id, place, turn,
    // speeds, and 1 as a character's.
    expect(world.readRagdollRows?.(rows, 1)).toBe(1);
    const pose = new Float32Array(7);
    ragdoll.readPose(0, pose, 0);
    expect(rows[15]).toBe(ragdoll.partIds[0]);
    expect(rows[16]).toBeCloseTo(pose[0], 5);
    expect(rows[17]).toBeCloseTo(pose[1], 5);
    expect(rows[18]).toBeCloseTo(pose[2], 5);
    // Falling: its speed is downward.
    expect(rows[24]).toBeLessThan(0);
    expect(rows[29]).toBe(1);
    // No room for a row: none written.
    expect(world.readRagdollRows?.(new Float32Array(15), 1)).toBe(0);
  });

  it('a push moves a part the physics leads and is ignored on a led one', () => {
    const world = floored();
    const spec = twoParts();
    const ragdoll = world.createRagdoll(spec);
    ragdoll.place(restPoses(spec));
    ragdoll.impulse(0, [5, 0, 0], [0, 0.2, 0]);
    world.step(1 / 60);
    const out = new Float32Array(7);
    ragdoll.readPose(0, out, 0);
    expect(out[0]).toBeCloseTo(0, 4);
    ragdoll.kinematic(0, false);
    ragdoll.kinematic(1, false);
    ragdoll.impulse(0, [5, 0, 0], [0, 0.2, 0]);
    world.step(1 / 60);
    ragdoll.readPose(0, out, 0);
    expect(out[0]).toBeGreaterThan(0.005);
    const velocity = new Float32Array(6);
    ragdoll.readVelocity(0, velocity, 0);
    expect(velocity[0]).toBeGreaterThan(0.1);
  });

  it('a driven joint pulls its part toward the target', () => {
    const world = floored();
    const spec = twoParts();
    const ragdoll = world.createRagdoll(spec);
    const poses = restPoses(spec);
    poses[1] += 1;
    poses[8] += 1;
    ragdoll.place(poses);
    ragdoll.kinematic(1, false);
    ragdoll.gravity(1, 0);
    // Fold the shin 60 degrees about the hinge, against the thigh.
    const target = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 3);
    for (let i = 0; i < 90; i += 1) {
      ragdoll.drive(1, [target.x, target.y, target.z, target.w], 1, 6);
      world.step(1 / 60);
    }
    const out = new Float32Array(7);
    ragdoll.readPose(1, out, 0);
    const q = new Quaternion(out[3], out[4], out[5], out[6]);
    const angle = 2 * Math.acos(Math.min(1, Math.abs(q.dot(target))));
    expect(angle).toBeLessThan(0.25);
    expect(ragdoll.overshoot).toBeLessThan(0.3);
  });

  it('a ray lands on a part and names it', () => {
    const world = floored();
    const spec = twoParts();
    const ragdoll = world.createRagdoll(spec);
    ragdoll.place(restPoses(spec));
    const hit = world.raycast([2, 0.25, 0], [-1, 0, 0], 5, ALL);
    expect(hit).not.toBeNull();
    expect(hit?.body).toBe(ragdoll.partIds[0]);
    expect(world.ragdollPartOf(hit?.body ?? 0)?.part).toBe(0);
  });

  it('dispose takes the parts out of the world', () => {
    const world = floored();
    const spec = twoParts();
    const ragdoll = world.createRagdoll(spec);
    ragdoll.place(restPoses(spec));
    const before = world.revision;
    ragdoll.dispose();
    expect(world.revision).toBeGreaterThan(before);
    world.step(1 / 60);
    expect(world.raycast([2, 0.25, 0], [-1, 0, 0], 5, ALL)).toBeNull();
    expect(world.ragdollPartOf(ragdoll.partIds[0])).toBeNull();
    expect(() => {
      ragdoll.kinematic(0, false);
    }).toThrow(/disposed/);
    // Twice is a no-op.
    ragdoll.dispose();
  });

  it('two ragdolls collide with each other', () => {
    const world = floored();
    const spec = twoParts();
    const a = world.createRagdoll(spec);
    const b = world.createRagdoll(spec);
    const poses = restPoses(spec);
    a.place(poses);
    // b straight above a, let go: it must land on a, not pass through it.
    const above = restPoses(spec);
    above[1] += 1.2;
    above[8] += 1.2;
    b.place(above);
    b.kinematic(0, false);
    b.kinematic(1, false);
    for (let i = 0; i < 120; i += 1) world.step(1 / 60);
    const out = new Float32Array(7);
    b.readPose(0, out, 0);
    // a stands 0.85 m tall under it.
    expect(out[1]).toBeGreaterThan(0.3);
  });
});

describe('clampToRange', () => {
  const limit = hinge();
  it('leaves a turn inside the range alone', () => {
    const q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.5);
    const out = new Quaternion();
    expect(clampToRange(q, limit, out)).toBe(false);
    expect(Math.abs(q.dot(out))).toBeCloseTo(1, 5);
  });
  it('brings a twist past the range to its end', () => {
    const q = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 2.5);
    const out = new Quaternion();
    expect(clampToRange(q, limit, out)).toBe(true);
    const end = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), limit.twistMax);
    expect(Math.abs(end.dot(out))).toBeCloseTo(1, 4);
  });
  it('a hinge counts any swing as past', () => {
    const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.3);
    const out = new Quaternion();
    expect(clampToRange(q, limit, out)).toBe(true);
    expect(Math.abs(out.w)).toBeCloseTo(1, 4);
  });
  it('a cone clamps the swing to its ellipse', () => {
    const cone: RagdollLimit = { ...limit, normalHalf: 0.5, planeHalf: 0.5 };
    const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1.2);
    const out = new Quaternion();
    expect(clampToRange(q, cone, out)).toBe(true);
    const angle = 2 * Math.acos(Math.min(1, Math.abs(out.w)));
    expect(angle).toBeCloseTo(0.5, 2);
  });
});

describe('segmentDistance', () => {
  it('measures parallel segments and crossing ones', () => {
    const d = segmentDistance(
      new Vector3(0, 0, 0),
      new Vector3(1, 0, 0),
      new Vector3(0, 1, 0),
      new Vector3(1, 1, 0),
    );
    expect(d).toBeCloseTo(1, 6);
    const x = segmentDistance(
      new Vector3(-1, 0, 0),
      new Vector3(1, 0, 0),
      new Vector3(0, -1, 0.5),
      new Vector3(0, 1, 0.5),
    );
    expect(x).toBeCloseTo(0.5, 6);
  });
});
