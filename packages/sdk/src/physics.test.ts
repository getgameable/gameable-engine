import { describe, expect, it, vi } from 'vitest';
import { defineGame } from './defineGame';
import { physics } from './physics';
import { prefab, resetPrefabRegistry } from './prefab';
import { createGuest } from './runtime';
import { createStubHost, stubConfig, stubFrame } from './testing';
import type { JointAxis, JointId } from './types';

const at = { x: 0, y: 1, z: 0 };
const axis = { x: 0, y: 1, z: 0 };
const rotation = { x: 0, y: 0, z: 0, w: 1 };
const locked: JointAxis = { mode: 'locked', min: -90, max: 90 };

describe('physics joints', () => {
  it('creates every joint helper, converts angular units, and ignores bodyless entities', () => {
    resetPrefabRegistry();
    const Box = prefab({ body: { shape: 'box', kind: 'dynamic' } });
    const host = createStubHost();
    host.jointValue = () => Math.PI / 2;
    const ids: JointId[] = [];
    const guest = createGuest(
      host,
      defineGame({
        systems: [
          (ctx) => {
            const a = ctx.spawn(Box, at);
            const b = ctx.spawn(Box, at);
            expect(physics.hinge(999, 0, { anchor: at, axis })).toBe(0);
            expect(physics.point(a, 999, { anchor: at })).toBe(0);
            ids.push(physics.hinge(a, b, { anchor: at, axis, minDeg: -90, maxDeg: 90 }));
            ids.push(physics.slider(a, 0, { anchor: at, axis, min: -2, max: 2 }));
            ids.push(physics.point(a, 0, { anchor: at }));
            ids.push(physics.fixed(a, 0));
            ids.push(physics.distance(a, b, { anchor: at, anchorB: axis, min: 1, max: 2 }));
            ids.push(
              physics.sixDof(a, 0, {
                anchor: at,
                axes: [locked, locked, locked, locked, locked, locked],
              }),
            );
            physics.setMotor(ids[0], { mode: 'position', target: 90 });
            physics.setMotor(ids[1], { mode: 'velocity', target: 2 });
            physics.setMotor(ids[5], { mode: 'position', axis: 3, target: 180 });
            expect(physics.jointValue(ids[0])).toBeCloseTo(90);
            expect(physics.jointValue(ids[1])).toBeCloseTo(Math.PI / 2);
            expect(physics.jointValue(ids[5], 3)).toBeCloseTo(90);
            physics.removeJoint(ids[2]);
          },
        ],
      }),
    );
    guest.init(stubConfig());
    const out = guest.tick(stubFrame(0));
    expect(ids).toEqual([1, 2, 3, 4, 5, 6]);
    const joints = out.commands.filter((c) => c.tag === 'add-joint').map((c) => c.val);
    expect(joints.map((c) => c.kind)).toEqual([
      'hinge',
      'slider',
      'point',
      'fixed',
      'distance',
      'six-dof',
    ]);
    expect(joints[0].bodyB).toBe(2);
    expect(joints[1].bodyB).toBeUndefined();
    expect(joints[0].limitMin).toBeCloseTo(-Math.PI / 2);
    expect(joints[1].limitMin).toBe(-2);
    expect(joints[5].axes[0].max).toBe(90);
    expect(joints[5].axes[3].max).toBeCloseTo(Math.PI / 2);
    expect(
      out.commands.filter((c) => c.tag === 'set-joint-motor').map((c) => c.val.target),
    ).toEqual([Math.fround(Math.PI / 2), 2, Math.fround(Math.PI)]);
    expect(out.commands.some((c) => c.tag === 'remove-joint' && c.val === 3)).toBe(true);
  });
  it('restores joint counters and angular metadata with the snapshot', () => {
    resetPrefabRegistry();
    const Box = prefab({ body: { shape: 'box', kind: 'dynamic' } });
    const host = createStubHost();
    host.jointValue = () => Math.PI;
    const guest = createGuest(
      host,
      defineGame({
        systems: [
          (ctx) => {
            const a = ctx.spawn(Box, at);
            physics.hinge(a, 0, { anchor: at, axis });
            if (ctx.frame > 0) {
              expect(physics.jointValue(1)).toBeCloseTo(180);
              physics.setMotor(1, { mode: 'position', target: 90 });
            }
          },
        ],
      }),
    );
    guest.init(stubConfig());
    guest.tick(stubFrame(0));
    const snapshot = guest.snapshot();
    const id = guest.tick(stubFrame(1)).commands.find((c) => c.tag === 'add-joint')!.val.joint;
    guest.tick(stubFrame(2));
    guest.restore(snapshot);
    expect(guest.tick(stubFrame(1)).commands.find((c) => c.tag === 'add-joint')!.val.joint).toBe(
      id,
    );
  });
});

it('forwards every shape query with dimensions, orientation and filters', () => {
  const host = createStubHost();
  const casts: unknown[][] = [];
  const overlaps: unknown[][] = [];
  const cast = vi.fn((...args: Parameters<typeof host.shapeCast>) => {
    casts.push(structuredClone(args));
    return null;
  });
  const overlap = vi.fn((...args: Parameters<typeof host.overlapShape>) => {
    overlaps.push(structuredClone(args));
    return [];
  });
  host.shapeCast = cast;
  host.overlapShape = overlap;
  const guest = createGuest(
    host,
    defineGame({
      systems: [
        () => {
          const shape = { kind: 'cylinder' as const, halfExtents: at };
          physics.sphereCast(at, 2, axis, 10, { enemy: true }, 7);
          physics.boxCast(at, axis, rotation, axis, 10);
          physics.capsuleCast(at, 2, 3, rotation, axis, 10);
          physics.shapeCast(shape, at, rotation, axis, 10);
          physics.overlapBox(at, axis, rotation, 4, { enemy: true }, 7);
          physics.overlapCapsule(at, 2, 3, rotation);
          physics.overlapShape(shape, at, rotation);
          expect(physics.jointValue(0)).toBeNull();
        },
      ],
    }),
  );
  guest.init(stubConfig());
  guest.tick(stubFrame(0));
  expect(cast).toHaveBeenCalledTimes(4);
  expect(overlap).toHaveBeenCalledTimes(3);
  expect(casts[0]).toEqual([
    { kind: 'sphere', halfExtents: { x: 2, y: 2, z: 2 } },
    at,
    rotation,
    axis,
    10,
    expect.objectContaining({ layers: { enemy: true }, excludeEntity: 7 }),
  ]);
  expect(casts[1][0]).toEqual({ kind: 'box', halfExtents: axis });
  expect(casts[2][0]).toEqual({ kind: 'capsule', halfExtents: { x: 2, y: 3, z: 2 } });
  expect(overlaps[0]).toEqual([
    { kind: 'box', halfExtents: axis },
    at,
    rotation,
    expect.objectContaining({ layers: { enemy: true }, excludeEntity: 7 }),
    4,
  ]);
  expect(overlaps[1][0]).toEqual({ kind: 'capsule', halfExtents: { x: 2, y: 3, z: 2 } });
  expect(overlaps[2][0]).toEqual({ kind: 'cylinder', halfExtents: at });
  expect(casts[3]).toEqual([
    { kind: 'cylinder', halfExtents: at },
    at,
    rotation,
    axis,
    10,
    expect.objectContaining({ solidOnly: true }),
  ]);
});
