import { BODY_STRIDE, type PhysicsWorld } from '@gameable/physics-jolt';
import type { WorldThing } from '@gameable/sdk';
import { Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { MachineDrive, outlineOverlap, STEERING, steerAngleAt } from './driving.js';

/** A thing that drives, as the world lists it (only what the layer reads). */
function machine(body: number, x: number, z: number): WorldThing {
  return {
    index: body,
    id: `bike-${String(body)}`,
    label: 'bike',
    kind: 'bike',
    about: '',
    state: 'loose',
    position: { x, y: 0.5, z },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    size: { x: 0.8, y: 1.0, z: 2.2 },
    min: { x: 0, y: 0, z: 0 },
    max: { x: 0, y: 0, z: 0 },
    stand: null,
    rests: 'floor',
    body,
    moved: false,
    joints: [],
    drives: true,
    rider: [],
  };
}

const HANDLING = {
  topSpeed: 33,
  zeroTo20: 2.8,
  turnLow: 1.7,
  turnHigh: 0.5,
  grip: 6,
  slideGrip: 0.4,
};

/** The least of a physics world the layer touches, recording what it is told. */
function fakePhysics(
  poses: Map<number, number[]>,
  rows: number[][] = [],
): PhysicsWorld & {
  writes: { body: number; linear: number[]; angular: number[] }[];
  placed: { body: number; position: number[] }[];
} {
  const writes: { body: number; linear: number[]; angular: number[] }[] = [];
  const placed: { body: number; position: number[] }[] = [];
  const fake = {
    writes,
    placed,
    readBodyPose(body: number, out: Float32Array, offset: number): boolean {
      const p = poses.get(body);
      if (p === undefined) return false;
      for (let i = 0; i < 7; i += 1) out[offset + i] = p[i] ?? 0;
      return true;
    },
    readBodies(out: Float32Array): number {
      rows.forEach((row, i) => {
        row.forEach((v, k) => {
          out[i * BODY_STRIDE + k] = v;
        });
      });
      return rows.length;
    },
    setVelocity(body: number, linear: readonly number[], angular: readonly number[]): void {
      writes.push({ body, linear: [...linear], angular: [...angular] });
    },
    setTransform(body: number, position: readonly number[]): void {
      placed.push({ body, position: [...position] });
    },
    raycast(): null {
      return null;
    },
  };
  return fake as unknown as typeof fake & PhysicsWorld;
}

describe('the steering', () => {
  it('allows a steer angle that shrinks with speed, between the table rows in a straight line', () => {
    expect((steerAngleAt(0) * 180) / Math.PI).toBeCloseTo(35, 5);
    expect((steerAngleAt(5) * 180) / Math.PI).toBeCloseTo(30, 5);
    expect((steerAngleAt(20) * 180) / Math.PI).toBeCloseTo(12, 5);
    expect((steerAngleAt(100) * 180) / Math.PI).toBeCloseTo(
      STEERING.angle[STEERING.angle.length - 1]?.[1] ?? 0,
      5,
    );
  });
});

describe('two machines on the ground', () => {
  it('overlap by their outlines, and the least way out points from the first to the second', () => {
    const a = { pos: new Vector3(0, 0, 0), heading: 0, size: [0.8, 1, 2.2] };
    const b = { pos: new Vector3(0.5, 0, 0.3), heading: 0, size: [0.8, 1, 2.2] };
    const sep = outlineOverlap(a, b);
    expect(sep).not.toBeNull();
    if (sep === null) return;
    expect(sep.nx).toBeCloseTo(1, 5);
    expect(sep.depth).toBeCloseTo(0.3, 5);
    expect(outlineOverlap(a, { ...b, pos: new Vector3(3, 0, 0) })).toBeNull();
  });

  it('are moved apart by each other share of their weight, and their closing speed is shared out', () => {
    const poses = new Map<number, number[]>();
    const rows = [
      [1, 0, 0.5, 0, 0, 0, 0, 1, 2, 0, 0, 0, 0, 0, 0],
      [2, 0.5, 0.5, 0.3, 0, 0, 0, 1, -2, 0, 0, 0, 0, 0, 0],
    ];
    const physics = fakePhysics(poses, rows);
    const a = new MachineDrive(machine(1, 0, 0), HANDLING, 'motorbike', 300, { ground: 2 });
    const b = new MachineDrive(machine(2, 0.5, 0.3), HANDLING, 'motorbike', 100, { ground: 2 });
    a.pos.set(0, 0.5, 0);
    b.pos.set(0.5, 0.5, 0.3);
    expect(MachineDrive.keepApart(physics, [a, b])).toBe(1);
    // The lighter one moves three times as far.
    expect(a.pos.x).toBeCloseTo(-0.075, 5);
    expect(b.pos.x).toBeCloseTo(0.725, 5);
    expect(physics.placed.map((p) => p.body)).toEqual([1, 2]);
    // Closing at 4 m/s along x: shared out, neither still closing.
    const [wa, wb] = physics.writes;
    expect(wa.linear[0]).toBeCloseTo(2 - 4 * 0.25, 5);
    expect(wb.linear[0]).toBeCloseTo(-2 + 4 * 0.75, 5);
  });
});

describe('a machine read off the physics', () => {
  it('knows its velocity, its heading and the jolt a step brought, and nothing across a placing', () => {
    const poses = new Map<number, number[]>([[1, [0, 0.5, 0, 0, 0, 0, 1]]]);
    const physics = fakePhysics(poses);
    const m = new MachineDrive(machine(1, 0, 0), HANDLING, 'motorbike', 300, { ground: 2 });
    m.read(physics, 1 / 60);
    poses.set(1, [0, 0.5, 0.2, 0, 0, 0, 1]);
    m.read(physics, 1 / 60);
    expect(m.vel.z).toBeCloseTo(12, 5);
    expect(m.speed).toBeCloseTo(12, 5);
    expect(m.heading).toBeCloseTo(0, 5);
    // The same speed again: no jolt but gravity's share.
    poses.set(1, [0, 0.5, 0.4, 0, 0, 0, 1]);
    m.read(physics, 1 / 60);
    expect(m.jolt.z).toBeCloseTo(0, 5);
    expect(m.jolt.y).toBeCloseTo(9.81 / 60, 5);
    // Placed 50 m away by the game: not motion.
    m.place(physics, 50, 0, 50, Math.PI / 2);
    expect(m.settle).toBe(4);
    expect(physics.placed[physics.placed.length - 1]?.position[0]).toBe(50);
    poses.set(1, [50, 0.55, 50, 0, Math.SQRT1_2, 0, Math.SQRT1_2]);
    m.read(physics, 1 / 60);
    expect(m.jolt.length()).toBe(0);
    expect(m.heading).toBeCloseTo(Math.PI / 2, 5);
  });
});
