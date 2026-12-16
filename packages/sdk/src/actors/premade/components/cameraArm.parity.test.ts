import { afterEach, expect, it, vi } from 'vitest';
import { Transform as T } from '../../../ecs';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { possess, setSeat } from '../../framework/possession';
import { runWorld } from '../world/testHelpers';
import { cameraArm, cameraArmSocket } from './cameraArm';
import { cameraComponent } from './camera';
import { angles, fromAngles } from './cameraArm/math';
import type { CameraArmOptions } from './cameraArm';
import type { ActorHandle } from '../../types';

afterEach(() => {
  vi.restoreAllMocks();
});

it('applies world target offset and rotated socket offset before attachment and probing', () => {
  const arm = cameraArm(4, {
    targetOffset: [1, 2, 3],
    socketOffset: [2, 1, 0],
    probeSize: 0.3,
    probeMask: { staticGeometry: true },
  });
  const Pawn = defineActor('ArmParityOffsets', {
    components: { root: scene(), arm, eye: cameraComponent({ attach: 'arm' }) },
  });
  let pawn: ActorHandle;
  const point = { x: 0, y: 0, z: 0 };
  const q = { x: 0, y: 0, z: 0, w: 1 };
  const run = runWorld({
    init(ctx) {
      pawn = spawnActor(ctx, Pawn, { position: { x: 10, y: 0, z: 0 }, yaw: 90 });
      expect(arm.unfixedPosition(pawn.component('arm'), point)).toBe(false);
      vi.spyOn(ctx.physics, 'sphereCast').mockImplementation(
        (origin, radius, direction, distance, mask, ignore) => {
          expect(origin).toEqual({ x: 11, y: 2, z: 3 });
          expect(radius).toBe(0.3);
          expect(distance).toBeCloseTo(Math.sqrt(21));
          expect(direction.x).toBeCloseTo(-4 / Math.sqrt(21));
          expect(mask).toEqual({ staticGeometry: true });
          expect(ignore).toBe(pawn.entity);
          return null;
        },
      );
    },
    systems: [
      () => {
        const entity = pawn.component('arm');
        expect(arm.unfixedPosition(entity, point)).toBe(true);
        expect(point.x).toBeCloseTo(7);
        expect(point.y).toBeCloseTo(3);
        expect(point.z).toBeCloseTo(1);
        expect(T.x[pawn.component('eye')]).toBeCloseTo(point.x);
        expect(arm.desiredRotation(entity, q)).toBe(true);
        expect(q.y).toBeCloseTo(Math.SQRT1_2);
        expect(arm.targetRotation(entity, q)).toBe(true);
        expect(arm.collisionFixApplied(entity)).toBe(false);
        expect(arm.targetArmLength(entity)).toBe(4);
        expect(arm.targetRotation(pawn.entity, q)).toBe(false);
        expect(arm.targetArmLength(pawn.entity)).toBeNull();
        const socket = cameraArmSocket(entity);
        expect(socket).not.toBeNull();
        for (const [i, value] of [point.x, point.y, point.z].entries())
          expect(socket?.[i]).toBeCloseTo(value);
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});

it.each(['inheritPitch', 'inheritYaw', 'inheritRoll'] as const)(
  'retains local %s while inheriting the other axes',
  (axis) => {
    const local = { x: 0, y: 0, z: 0, w: 1 };
    const parent = { x: 0, y: 0, z: 0, w: 1 };
    const expectedWorld = { x: 0, y: 0, z: 0, w: 1 };
    fromAngles(local, 0.12, 0.23, 0.34);
    fromAngles(parent, 0.4, 0.5, 0.6);
    const arm = cameraArm(4, {
      collide: false,
      usePawnControlRotation: false,
      rotation: local,
      [axis]: false,
    });
    const Pawn = defineActor(`ArmParity${axis}`, { components: { root: scene(), arm } });
    let entity = 0;
    const result = [0, 0, 0],
      world = [0, 0, 0];
    const run = runWorld({
      init(ctx) {
        const pawn = spawnActor(ctx, Pawn, { position: { x: 0, y: 0, z: 0 }, rotation: parent });
        entity = pawn.component('arm');
      },
      systems: [
        () => {
          expect(arm.desiredRotation(entity, expectedWorld)).toBe(true);
          angles(expectedWorld, world);
          expect(arm.targetRotation(entity, expectedWorld)).toBe(true);
          angles(expectedWorld, result);
          for (let i = 0; i < 3; i++) {
            const selected = ['inheritPitch', 'inheritYaw', 'inheritRoll'][i] === axis;
            expect(result[i]).toBeCloseTo(selected ? [0.12, 0.23, 0.34][i] : world[i]);
          }
        },
      ],
    });
    expect(run.host.log_).toEqual([]);
  },
);

it('applies inheritance constraints after pawn control rotation', () => {
  const arm = cameraArm(4, { collide: false, inheritYaw: false });
  const Pawn = defineActor('ArmParityControlPawn', { components: { root: scene(), arm } });
  const Controller = defineActor('ArmParityControlController', { components: { root: scene() } });
  let entity = 0;
  const q = { x: 0, y: 0, z: 0, w: 1 },
    result = [0, 0, 0];
  const run = runWorld({
    init(ctx) {
      const pawn = spawnActor(ctx, Pawn, { position: { x: 0, y: 0, z: 0 }, yaw: 45 });
      entity = pawn.component('arm');
      const controller = spawnActor(ctx, Controller, { position: { x: 0, y: 0, z: 0 } });
      setSeat(controller, 0);
      possess(ctx, controller, pawn);
      ctx.camera.look.yaw = Math.PI / 2;
      ctx.camera.look.pitch = Math.PI / 6;
    },
    systems: [
      () => {
        arm.desiredRotation(entity, q);
        angles(q, result);
        expect(result[1]).toBeCloseTo(Math.PI / 4);
        arm.targetRotation(entity, q);
        angles(q, result);
        expect(result[0]).toBeCloseTo(Math.PI / 6);
        expect(result[1]).toBeCloseTo(0);
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});

it('reports the unfixed endpoint and retracts sphere probes before attaching children', () => {
  const arm = cameraArm(4, { probeSize: 0.25, probeMargin: 0.1, lagSpeed: 0.1 });
  const Pawn = defineActor('ArmParityCollision', {
    components: { root: scene(), body: scene(), arm, eye: cameraComponent({ attach: 'arm' }) },
  });
  let pawn: ActorHandle;
  const out = { x: 0, y: 0, z: 0 };
  const run = runWorld({
    init(ctx) {
      pawn = spawnActor(ctx, Pawn, { position: { x: 0, y: 0, z: 0 } });
      let calls = 0;
      vi.spyOn(ctx.physics, 'sphereCast').mockImplementation(
        (origin, _radius, _direction, _distance, _mask, ignore) => {
          calls++;
          const own = calls % 2 === 1;
          expect(ignore).toBe(own ? pawn.entity : pawn.component('body'));
          return {
            entity: own ? pawn.component('body') : 999,
            body: 1,
            distance: own ? 0 : 1 - Math.abs(origin.z),
            point: out,
            normal: out,
          };
        },
      );
    },
    systems: [
      () => {
        expect(arm.unfixedPosition(pawn.component('arm'), out)).toBe(true);
        expect(out.z).toBeCloseTo(-4);
        expect(T.z[pawn.component('eye')]).toBeCloseTo(-0.9);
        expect(arm.collisionFixApplied(pawn.component('arm'))).toBe(true);
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});

it.each([
  { collide: false },
  { collide: true, doCollisionTest: false },
  { collide: false, doCollisionTest: true },
])('honors collision toggles %j', (options) => {
  const arm = cameraArm(4, options);
  const Pawn = defineActor(`ArmParityToggle${JSON.stringify(options)}`, {
    components: { root: scene(), arm },
  });
  let entity = 0;
  const run = runWorld({
    init(ctx) {
      entity = spawnActor(ctx, Pawn, { position: { x: 0, y: 0, z: 0 } }).component('arm');
      vi.spyOn(ctx.physics, 'raycast').mockReturnValue({
        entity: 999,
        body: 1,
        distance: 1,
        point: { x: 0, y: 0, z: -1 },
        normal: { x: 0, y: 0, z: 1 },
      });
      vi.spyOn(ctx.physics, 'sphereCast').mockReturnValue(null);
    },
    systems: [
      (ctx) => {
        expect(arm.collisionFixApplied(entity)).toBe(options.doCollisionTest === true);
        expect(ctx.physics.sphereCast).not.toHaveBeenCalled();
        if (options.doCollisionTest !== true) expect(ctx.physics.raycast).not.toHaveBeenCalled();
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});

it.each([
  { probeSize: -1 },
  { rotationLagSpeed: NaN },
  { lagMaxTimeStep: 0 },
  { lagMaxDistance: -1 },
  { targetOffset: [Infinity, 0, 0] },
  { socketOffset: [0, NaN, 0] },
] satisfies CameraArmOptions[])('rejects invalid arm tuning %j', (options) => {
  expect(() => cameraArm(4, options)).toThrow(/Invalid spring arm/);
});
