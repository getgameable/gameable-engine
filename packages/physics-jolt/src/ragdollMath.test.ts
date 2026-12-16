import * as THREE from 'three/webgpu';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { loadJolt, type JoltModule } from './jolt.js';
import { clampToRange, segmentDistance, type RagdollLimit, type RagdollSpec } from './ragdoll.js';
import { Quaternion, Vector3 } from './ragdollMath.js';
import { createPhysicsWorld } from './world.js';

// The ragdoll's own Vector3 and Quaternion against three r186's: every method the ragdoll
// calls gives the same number, bit for bit (Object.is: a -0 is not a 0), on random input
// and on the edges (opposite directions, zero lengths); and a whole fall run on three's
// classes lands on the same numbers as on these.

/**
 * A seeded random number generator (mulberry32), so a failure can be run again.
 *
 * @param seed The seed.
 * @returns A function giving numbers in 0..1.
 */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = rng(20261002);

/**
 * A number in -r..r.
 *
 * @param r The range.
 * @returns The number.
 */
const n = (r = 5): number => (random() * 2 - 1) * r;

/**
 * A random point, as plain numbers.
 *
 * @returns x, y, z.
 */
const v3 = (): [number, number, number] => [n(), n(), n()];

/**
 * A random direction of unit length, as three normalises it.
 *
 * @returns x, y, z.
 */
function unit(): [number, number, number] {
  const v = new THREE.Vector3(...v3()).normalize();
  return [v.x, v.y, v.z];
}

/**
 * A random turn of unit length, as three normalises it.
 *
 * @returns x, y, z, w.
 */
function turn(): [number, number, number, number] {
  const q = new THREE.Quaternion(n(1), n(1), n(1), n(1)).normalize();
  return [q.x, q.y, q.z, q.w];
}

/** A vector or a turn, read by its parts. */
interface Parts {
  x: number;
  y: number;
  z: number;
  w?: number;
}

/**
 * The parts of a vector or a turn, or a number alone.
 *
 * @param o The vector, turn or number.
 * @returns Its parts.
 */
function parts(o: number | Parts): number[] {
  if (typeof o === 'number') return [o];
  return o.w === undefined ? [o.x, o.y, o.z] : [o.x, o.y, o.z, o.w];
}

/**
 * Expect two vectors or turns, or two numbers, to be the same bit for bit.
 *
 * @param ours The ragdoll's.
 * @param theirs Three's.
 */
function same(ours: number | Parts, theirs: number | Parts): void {
  const a = parts(ours);
  const b = parts(theirs);
  expect(a.length).toBe(b.length);
  a.forEach((x, i) => {
    expect(Object.is(x, b[i]), `part ${String(i)}: ${String(x)} vs ${String(b[i])}`).toBe(true);
  });
}

const ROUNDS = 2000;

describe('the ragdoll math against three r186', () => {
  it('Vector3: every method, on random input', () => {
    for (let i = 0; i < ROUNDS; i += 1) {
      const a = v3();
      const b = v3();
      const q = turn();
      const s = n(3);
      const A = (): Vector3 => new Vector3(...a);
      const TA = (): THREE.Vector3 => new THREE.Vector3(...a);
      same(new Vector3(), new THREE.Vector3());
      same(A(), TA());
      same(new Vector3().set(...b), new THREE.Vector3().set(...b));
      same(A().clone(), TA().clone());
      same(new Vector3().copy(TA()), new THREE.Vector3().copy(TA()));
      same(A().add(new Vector3(...b)), TA().add(new THREE.Vector3(...b)));
      same(
        A().addScaledVector(new Vector3(...b), s),
        TA().addScaledVector(new THREE.Vector3(...b), s),
      );
      same(A().sub(new Vector3(...b)), TA().sub(new THREE.Vector3(...b)));
      same(
        new Vector3().subVectors(A(), new Vector3(...b)),
        new THREE.Vector3().subVectors(TA(), new THREE.Vector3(...b)),
      );
      same(A().multiplyScalar(s), TA().multiplyScalar(s));
      same(
        A().applyQuaternion(new Quaternion(...q)),
        TA().applyQuaternion(new THREE.Quaternion(...q)),
      );
      same(A().dot(new Vector3(...b)), TA().dot(new THREE.Vector3(...b)));
      same(A().length(), TA().length());
      same(A().normalize(), TA().normalize());
      same(
        new Vector3().crossVectors(A(), new Vector3(...b)),
        new THREE.Vector3().crossVectors(TA(), new THREE.Vector3(...b)),
      );
      same(A().distanceTo(new Vector3(...b)), TA().distanceTo(new THREE.Vector3(...b)));
    }
  });

  it('Vector3: a zero vector normalises to zero', () => {
    same(new Vector3().normalize(), new THREE.Vector3().normalize());
    same(new Vector3(-0, 0, -0).normalize(), new THREE.Vector3(-0, 0, -0).normalize());
  });

  it('Quaternion: every method, on random input', () => {
    for (let i = 0; i < ROUNDS; i += 1) {
      const p = turn();
      const q = turn();
      const raw: [number, number, number, number] = [n(2), n(2), n(2), n(2)];
      const from = unit();
      const to = unit();
      same(new Quaternion(), new THREE.Quaternion());
      same(new Quaternion(...p), new THREE.Quaternion(...p));
      same(new Quaternion().set(...q), new THREE.Quaternion().set(...q));
      same(
        new Quaternion().copy(new THREE.Quaternion(...q)),
        new THREE.Quaternion().copy(new THREE.Quaternion(...q)),
      );
      same(
        new Quaternion().setFromUnitVectors(new Vector3(...from), new Vector3(...to)),
        new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(...from),
          new THREE.Vector3(...to),
        ),
      );
      same(new Quaternion(...p).invert(), new THREE.Quaternion(...p).invert());
      // Not of unit length: three's invert is the conjugate all the same.
      same(new Quaternion(...raw).invert(), new THREE.Quaternion(...raw).invert());
      same(
        new Quaternion(...p).dot(new Quaternion(...q)),
        new THREE.Quaternion(...p).dot(new THREE.Quaternion(...q)),
      );
      same(new Quaternion(...raw).length(), new THREE.Quaternion(...raw).length());
      same(new Quaternion(...raw).normalize(), new THREE.Quaternion(...raw).normalize());
      same(
        new Quaternion(...p).premultiply(new Quaternion(...q)),
        new THREE.Quaternion(...p).premultiply(new THREE.Quaternion(...q)),
      );
    }
  });

  it('matches Three.js when framing a rider and interpolating a falling joint', () => {
    for (let i = 0; i < 100; i += 1) {
      const axis = new THREE.Vector3(...unit());
      const a = new THREE.Quaternion(...turn());
      const b = new THREE.Quaternion(...turn());
      const angle = n(Math.PI);
      const t = random();
      const matrix = new THREE.Matrix4().makeRotationFromQuaternion(a);
      const x = new THREE.Vector3().setFromMatrixColumn(matrix, 0);
      const y = new THREE.Vector3().setFromMatrixColumn(matrix, 1);
      const z = new THREE.Vector3().setFromMatrixColumn(matrix, 2);

      same(
        new Quaternion().setFromBasis(x, y, z),
        new THREE.Quaternion().setFromRotationMatrix(matrix),
      );
      same(
        new Quaternion().setFromAxisAngle(axis, angle),
        new THREE.Quaternion().setFromAxisAngle(axis, angle),
      );
      same(new Quaternion().copy(a).clone().multiply(b), a.clone().multiply(b));
      same(new Quaternion().copy(a).slerp(b, t), a.clone().slerp(b, t));
      expect(new Vector3().copy(axis).lengthSq()).toBe(axis.lengthSq());
      same(new Vector3().copy(axis).negate(), axis.clone().negate());
    }
  });

  it('Quaternion: opposite directions turn as three turns them, both of its axis choices', () => {
    const cases: [number, number, number][] = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    for (let i = 0; i < 200; i += 1) cases.push(unit());
    let xBranch = 0;
    let zBranch = 0;
    for (const u of cases) {
      const back: [number, number, number] = [-u[0], -u[1], -u[2]];
      if (Math.abs(u[0]) > Math.abs(u[2])) xBranch += 1;
      else zBranch += 1;
      same(
        new Quaternion().setFromUnitVectors(new Vector3(...u), new Vector3(...back)),
        new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(...u),
          new THREE.Vector3(...back),
        ),
      );
      // A capsule drawn top to bottom: the ragdoll's own case (up to its bone pointing down).
      same(
        new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(...u)),
        new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          new THREE.Vector3(...u),
        ),
      );
    }
    expect(xBranch).toBeGreaterThan(10);
    expect(zBranch).toBeGreaterThan(10);
  });

  it('Quaternion: nearly opposite directions fall on the same side of three epsilon', () => {
    for (let i = 0; i < 400; i += 1) {
      const u = unit();
      // -u bent by about 1e-4 .. 1e-3 radians: r runs from about 5e-9 to 5e-7, across 1e-8.
      const bend = (1e-4 + random() * 9e-4) * (i % 2 === 0 ? 1 : 0.1);
      const v = new THREE.Vector3(-u[0] + n(bend), -u[1] + n(bend), -u[2] + n(bend)).normalize();
      same(
        new Quaternion().setFromUnitVectors(new Vector3(...u), new Vector3(v.x, v.y, v.z)),
        new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...u), v.clone()),
      );
    }
  });

  it('Quaternion: a zero turn normalises to none', () => {
    same(new Quaternion(0, 0, 0, 0).normalize(), new THREE.Quaternion(0, 0, 0, 0).normalize());
  });
});

/**
 * The ragdoll's segment distance as it was on three's Vector3, the
 * reference the one on the local math is held to.
 *
 * @param p1 Start of the first.
 * @param q1 End of the first.
 * @param p2 Start of the second.
 * @param q2 End of the second.
 * @returns Metres.
 */
function segmentDistanceOnThree(
  p1: THREE.Vector3,
  q1: THREE.Vector3,
  p2: THREE.Vector3,
  q2: THREE.Vector3,
): number {
  const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
  const d1 = new THREE.Vector3().subVectors(q1, p1);
  const d2 = new THREE.Vector3().subVectors(q2, p2);
  const r = new THREE.Vector3().subVectors(p1, p2);
  const a = d1.dot(d1);
  const e = d2.dot(d2);
  const f = d2.dot(r);
  let s = 0;
  let t = 0;
  if (a <= 1e-12 && e <= 1e-12) return r.length();
  if (a <= 1e-12) t = clamp01(f / e);
  else {
    const c = d1.dot(r);
    if (e <= 1e-12) s = clamp01(-c / a);
    else {
      const b = d1.dot(d2);
      const den = a * e - b * b;
      s = den > 1e-12 ? clamp01((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp01(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp01((b - c) / a);
      }
    }
  }
  const c1 = p1.clone().addScaledVector(d1, s);
  const c2 = p2.clone().addScaledVector(d2, t);
  return c1.distanceTo(c2);
}

describe('the exported helpers take three objects and give what they gave', () => {
  it('segmentDistance: three Vector3s and the local ones, against the old one on three', () => {
    for (let i = 0; i < ROUNDS; i += 1) {
      const ends = [v3(), v3(), v3(), v3()];
      // Some segments of no length, and some parallel ones.
      if (i % 7 === 0) ends[1] = [...ends[0]];
      if (i % 11 === 0) ends[3] = [...ends[2]];
      if (i % 13 === 0) {
        const d = [ends[1][0] - ends[0][0], ends[1][1] - ends[0][1], ends[1][2] - ends[0][2]];
        ends[3] = [ends[2][0] + d[0], ends[2][1] + d[1], ends[2][2] + d[2]];
      }
      const three = ends.map((e) => new THREE.Vector3(...e));
      const local = ends.map((e) => new Vector3(...e));
      const want = segmentDistanceOnThree(three[0], three[1], three[2], three[3]);
      same(segmentDistance(three[0], three[1], three[2], three[3]), want);
      same(segmentDistance(local[0], local[1], local[2], local[3]), want);
    }
  });

  it('clampToRange: three Quaternions in and out, and the local ones, give the same turn', () => {
    for (let i = 0; i < ROUNDS; i += 1) {
      const q = turn();
      const hinge = i % 3 === 0;
      const limit: RagdollLimit = {
        twist: [1, 0, 0],
        plane: [0, 1, 0],
        centre: [0, 0, 0, 1],
        normalHalf: hinge ? 0 : random() * 1.5,
        planeHalf: hinge ? 0 : random() * 1.5,
        twistMin: -random() * 1.5,
        twistMax: random() * 2,
        margin: 0.14,
        damp: 2,
        friction: 0.1,
        torque: 40,
      };
      const threeOut = new THREE.Quaternion();
      const localOut = new Quaternion();
      const a = clampToRange(new THREE.Quaternion(...q), limit, threeOut);
      const b = clampToRange(new Quaternion(...q), limit, localOut);
      expect(a).toBe(b);
      same(localOut, threeOut);
    }
  });
});

// A whole fall: the same ragdoll, once on the local math and once with the math module
// swapped for three's own classes, read back every frame.

let jolt: JoltModule;

beforeAll(async () => {
  jolt = await loadJolt();
}, 60_000);

afterEach(() => {
  vi.doUnmock('./ragdollMath.js');
});

/**
 * A unit turn from rough parts.
 *
 * @param x The x part.
 * @param y The y part.
 * @param z The z part.
 * @param w The w part.
 * @returns x, y, z, w of unit length.
 */
function tilt(x: number, y: number, z: number, w: number): [number, number, number, number] {
  const l = Math.hypot(x, y, z, w);
  return [x / l, y / l, z / l, w / l];
}

/**
 * A cone joint about the given axes.
 *
 * @param twist The twist axis, unit.
 * @param plane Square to it, unit.
 * @param centre The middle of the range.
 * @returns The limit.
 */
function cone(
  twist: [number, number, number],
  plane: [number, number, number],
  centre: [number, number, number, number] = [0, 0, 0, 1],
): RagdollLimit {
  return {
    twist,
    plane,
    centre,
    normalHalf: 0.5,
    planeHalf: 0.35,
    twistMin: -0.3,
    twistMax: 0.4,
    margin: 0.14,
    damp: 2,
    friction: 0.2,
    torque: 60,
  };
}

/**
 * Six parts touching every sum the ragdoll does: a turned box for the hips (a box's
 * capsule, turned rest frames), a spine leaning on a turned centre, two thighs and a shin
 * drawn top to bottom (the opposite-directions turn), a hinge, a part kept from another,
 * and an arm that overlaps a thigh where it is placed (the overlap test: 7.2 cm between
 * their axes, under the 8.8 cm it allows).
 *
 * @returns The spec.
 */
function body(): RagdollSpec {
  return {
    layer: 0b10,
    mask: 0xffff,
    parts: [
      {
        name: 'hips',
        parent: -1,
        mass: 10,
        shape: {
          kind: 'box',
          centre: [0, 1.0, 0],
          half: [0.16, 0.1, 0.11],
          rotation: tilt(0.03, 0.08, 0.02, 1),
          round: 0.03,
        },
        restPosition: [0, 1.0, 0],
        restRotation: tilt(0.05, 0.1, 0, 1),
        limit: null,
      },
      {
        name: 'spine',
        parent: 0,
        mass: 14,
        shape: { kind: 'capsule', a: [0, 1.12, 0], b: [0.02, 1.45, 0.015], radius: 0.11 },
        restPosition: [0, 1.08, 0],
        restRotation: tilt(0.02, -0.04, 0.03, 1),
        limit: cone([0, 1, 0], [1, 0, 0], tilt(0.04, 0, 0.05, 1)),
      },
      {
        name: 'thigh_l',
        parent: 0,
        mass: 7,
        shape: { kind: 'capsule', a: [0.1, 0.94, 0], b: [0.1, 0.56, 0], radius: 0.07 },
        restPosition: [0.1, 0.96, 0],
        restRotation: [0, 0, 0, 1],
        limit: cone([0, -1, 0], [1, 0, 0]),
      },
      {
        name: 'shin_l',
        parent: 2,
        mass: 3.5,
        shape: { kind: 'capsule', a: [0.1, 0.5, 0], b: [0.1, 0.12, 0], radius: 0.05 },
        restPosition: [0.1, 0.52, 0],
        restRotation: [0, 0, 0, 1],
        limit: {
          twist: [1, 0, 0],
          plane: [0, 1, 0],
          centre: [0, 0, 0, 1],
          normalHalf: 0,
          planeHalf: 0,
          twistMin: -0.03,
          twistMax: 2.1,
          margin: 0.14,
          damp: 2.5,
          friction: 0.15,
          torque: 45,
        },
        linearCast: true,
      },
      {
        name: 'thigh_r',
        parent: 0,
        mass: 7,
        shape: { kind: 'capsule', a: [-0.1, 0.94, 0], b: [-0.13, 0.56, 0.03], radius: 0.07 },
        restPosition: [-0.1, 0.96, 0],
        restRotation: tilt(0, 0, 0.04, 1),
        limit: cone([-0.078, -0.995, 0.06], [1, 0, 0]),
        noCollide: [2],
      },
      {
        name: 'arm_r',
        parent: 1,
        mass: 3,
        shape: {
          kind: 'box',
          centre: [-0.15, 1.1, 0.02],
          half: [0.04, 0.24, 0.04],
          rotation: tilt(0, 0, -0.06, 1),
          round: 0.01,
        },
        restPosition: [-0.15, 1.34, 0.02],
        restRotation: tilt(0, 0.02, -0.06, 1),
        limit: cone([0, -1, 0], [0, 0, 1]),
        friction: 0.4,
      },
    ],
  };
}

/**
 * Build the ragdoll in a world of its own with a floor, throw it, and read it back every
 * frame: every part's pose and speed, and how far past its range any joint is.
 *
 * @param makeWorld `createPhysicsWorld` from one copy of the package.
 * @returns Every number read, in order.
 */
function fall(makeWorld: typeof createPhysicsWorld): Float64Array {
  const world = makeWorld(jolt, { gravity: [0, -9.81, 0], maxBodies: 64 });
  world.addBody({
    id: 1,
    shape: 'box',
    dims: [20, 0.5, 20],
    position: [0, -0.5, 0],
    rotation: [0, 0, 0, 1],
    mass: 0,
    kind: 'static',
    layer: 0b1,
    mask: 0xffff,
    friction: 0.8,
    restitution: 0,
  });
  const spec = body();
  const ragdoll = world.createRagdoll(spec);
  const count = spec.parts.length;
  const poses = new Float32Array(count * 7);
  const speeds = new Float32Array(count * 6);
  spec.parts.forEach((p, k) => {
    poses.set([p.restPosition[0] + 0.2, p.restPosition[1] + 0.4, p.restPosition[2]], k * 7);
    poses.set(p.restRotation, k * 7 + 3);
    speeds.set([0.8, 0.5, -0.3, 1.5, -0.7, 2.2], k * 6);
  });
  ragdoll.place(poses, speeds);
  for (let k = 0; k < count; k += 1) {
    if (k !== 5) ragdoll.kinematic(k, false);
  }
  const frames = 150;
  const out = new Float64Array(frames * (count * 13 + 1));
  const pose = new Float32Array(7);
  const speed = new Float32Array(6);
  const led = poses.slice(5 * 7, 6 * 7);
  let o = 0;
  for (let f = 0; f < frames; f += 1) {
    if (f < 30) {
      // The arm led for half a second, then let go.
      led[0] += 0.01;
      led[1] -= 0.004;
      ragdoll.moveKinematic(5, led, 0, 1 / 60);
    } else if (f === 30) ragdoll.kinematic(5, false);
    if (f >= 10 && f < 60) ragdoll.drive(1, tilt(0.25, 0, 0.1, 1), 0.8);
    else if (f === 60) ragdoll.drive(1, null, 0);
    if (f === 45) ragdoll.impulse(0, [30, 0, -10], [0.05, 0.9, 0]);
    world.step(1 / 60);
    for (let k = 0; k < count; k += 1) {
      ragdoll.readPose(k, pose, 0);
      ragdoll.readVelocity(k, speed, 0);
      for (const x of pose) out[o++] = x;
      for (const x of speed) out[o++] = x;
    }
    out[o++] = ragdoll.overshoot;
  }
  world.dispose();
  return out;
}

describe('a whole fall on the local math lands on the numbers it landed on three', () => {
  it('reads back the same poses, speeds and overshoots, frame for frame', async () => {
    const ours = fall(createPhysicsWorld);
    vi.resetModules();
    vi.doMock('./ragdollMath.js', async () => {
      const three = await import('three/webgpu');
      return { Vector3: three.Vector3, Quaternion: three.Quaternion };
    });
    // The copy below is built on three's classes (three's carry `isVector3`; the local ones do not).
    const math = await import('./ragdollMath.js');
    expect('isVector3' in new math.Vector3()).toBe(true);
    expect('isVector3' in new Vector3()).toBe(false);
    const onThree = await import('./world.js');
    const theirs = fall(onThree.createPhysicsWorld);
    expect(ours.length).toBe(theirs.length);
    let differ = 0;
    let finite = true;
    for (let i = 0; i < ours.length; i += 1) {
      if (!Object.is(ours[i], theirs[i])) differ += 1;
      if (!Number.isFinite(ours[i])) finite = false;
    }
    expect(finite).toBe(true);
    expect(differ).toBe(0);
    // It did fall: the hips came down from 1.4 m to the floor; and its joints went past
    // their ranges on the way (the soft ends ran).
    const stride = 6 * 13 + 1;
    expect(ours[1]).toBeGreaterThan(1.3);
    expect(ours[(150 - 1) * stride + 1]).toBeLessThan(0.4);
    let most = 0;
    for (let f = 0; f < 150; f += 1) most = Math.max(most, ours[f * stride + stride - 1]);
    expect(most).toBeGreaterThan(0.1);
  }, 60_000);

  it('sees a difference when there is one (positive control for the zero above)', async () => {
    // Without this, a comparison that never sees the swap would make the zero meaningless:
    // the same fall on a math whose turned points are off by a tenth of a millimetre.
    const ours = fall(createPhysicsWorld);
    vi.resetModules();
    vi.doMock('./ragdollMath.js', async () => {
      const three = await import('three/webgpu');
      class Off extends three.Vector3 {
        override applyQuaternion(q: THREE.Quaternion): this {
          super.applyQuaternion(q);
          this.x += 1e-4;
          return this;
        }
      }
      return { Vector3: Off, Quaternion: three.Quaternion };
    });
    const off = await import('./world.js');
    const theirs = fall(off.createPhysicsWorld);
    let differ = 0;
    for (let i = 0; i < ours.length; i += 1) if (!Object.is(ours[i], theirs[i])) differ += 1;
    expect(differ).toBeGreaterThan(0);
  }, 60_000);
});
