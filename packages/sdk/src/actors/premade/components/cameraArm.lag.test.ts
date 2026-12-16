import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { Transform as T } from '../../../ecs';
import { setYaw } from '../../../facing';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { stepActorAttachments } from '../../attachment';
import { runWorld } from '../world/testHelpers';
import { cameraArm, cameraArmSocket, stepCameraArm } from './cameraArm';
import { cameraComponent } from './camera';
import type { ActorHandle } from '../../types';

it('lags origin and quaternion independently and refreshes each fixed frame only once', () => {
  const arm = cameraArm(4, { collide: false, lagSpeed: 6, rotationLag: true, rotationLagSpeed: 3 });
  const Pawn = defineActor('ArmParityLag', {
    components: { root: scene(), arm, eye: cameraComponent({ attach: 'arm' }) },
    tick(self, ctx) {
      if (ctx.frame === 1) {
        self.setPosition(ctx, { x: 10, y: 0, z: 0 });
        setYaw(self.entity, Math.PI / 2);
      }
    },
  });
  let pawn: ActorHandle;
  const point = { x: 0, y: 0, z: 0 },
    target = { x: 0, y: 0, z: 0, w: 1 };
  const run = runWorld({
    init(ctx) {
      pawn = spawnActor(ctx, Pawn, { position: { x: 0, y: 0, z: 0 } });
    },
    systems: [
      (ctx) => {
        if (ctx.frame !== 1) return;
        const entity = pawn.component('arm');
        const angle = (Math.PI / 2) * (1 - Math.exp(-3 * ctx.dt));
        const x = 10 * (1 - Math.exp(-6 * ctx.dt)) - 4 * Math.sin(angle);
        expect(arm.unfixedPosition(entity, point)).toBe(true);
        expect(point.x).toBeCloseTo(x);
        expect(point.z).toBeCloseTo(-4 * Math.cos(angle));
        expect(arm.targetRotation(entity, target)).toBe(true);
        expect(target.y).toBeCloseTo(Math.SQRT1_2);
        const before = cameraArmSocket(entity)?.slice();
        stepCameraArm(pawn, ctx, 'arm');
        stepActorAttachments();
        expect(cameraArmSocket(entity)).toEqual(before);
        expect(T.x[pawn.component('eye')]).toBeCloseTo(x);
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});

it.each([0, 2])('clamps origin lag displacement with max distance %s', (maxDistance) => {
  const arm = cameraArm(4, { collide: false, lagSpeed: 1, lagMaxDistance: maxDistance });
  const Pawn = defineActor(`ArmParityLagDistance${String(maxDistance)}`, {
    components: { root: scene(), arm },
    tick(self, ctx) {
      if (ctx.frame === 1) self.setPosition(ctx, { x: 10, y: 0, z: 0 });
    },
  });
  let entity = 0;
  const out = { x: 0, y: 0, z: 0 };
  const run = runWorld({
    init(ctx) {
      entity = spawnActor(ctx, Pawn, { position: { x: 0, y: 0, z: 0 } }).component('arm');
    },
    systems: [
      (ctx) => {
        if (ctx.frame !== 1) return;
        arm.unfixedPosition(entity, out);
        expect(out.x).toBeCloseTo(maxDistance ? 8 : 10 * (1 - Math.exp(-ctx.dt)));
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});

it.each([true, false])(
  'substeps moving position and rotation targets with physics cap %s',
  (clampToPhysicsStep) => {
    const arm = cameraArm(4, {
      collide: false,
      lagSpeed: 6,
      rotationLag: true,
      rotationLagSpeed: 6,
      lagSubstepping: true,
      lagMaxTimeStep: 1 / 120,
      clampToPhysicsStep,
    });
    const Pawn = defineActor(`ArmParitySubstep${String(clampToPhysicsStep)}`, {
      components: { root: scene(), arm },
    });
    let pawn: ActorHandle;
    const out = { x: 0, y: 0, z: 0 };
    const run = runWorld(
      {
        init(ctx) {
          pawn = spawnActor(ctx, Pawn, { position: { x: 0, y: 0, z: 0 } });
        },
        systems: [
          (ctx) => {
            if (ctx.frame !== 1) return;
            pawn.setPosition(ctx, { x: 12, y: 0, z: 0 });
            setYaw(pawn.entity, Math.PI / 2);
            stepActorAttachments();
            stepCameraArm(pawn, { ...ctx, dt: 1 / 30 }, 'arm');
            const dt = clampToPhysicsStep ? ctx.dt : 1 / 30;
            const count = Math.ceil(dt * 120),
              alpha = 1 - Math.exp((-6 * dt) / count);
            let x = 0,
              angle = 0;
            for (let i = 1; i <= count; i++) {
              x += ((12 * i) / count - x) * alpha;
              angle += (((Math.PI / 2) * i) / count - angle) * alpha;
            }
            arm.unfixedPosition(pawn.component('arm'), out);
            expect(out.x).toBeCloseTo(x - 4 * Math.sin(angle));
            expect(out.z).toBeCloseTo(-4 * Math.cos(angle));
          },
        ],
      },
      2,
    );
    expect(run.host.log_).toEqual([]);
  },
);

it.each([false, true])(
  'snaps rotation when rotation lag is disabled or its speed is zero: %s',
  (rotationLag) => {
    const arm = cameraArm(4, {
      collide: false,
      rotationLag,
      rotationLagSpeed: rotationLag ? 0 : 10,
    });
    const Pawn = defineActor(`ArmParityRotationSnap${String(rotationLag)}`, {
      components: { root: scene(), arm },
      tick(self, ctx) {
        if (ctx.frame === 1) setYaw(self.entity, Math.PI / 2);
      },
    });
    let entity = 0;
    const out = { x: 0, y: 0, z: 0 };
    const run = runWorld({
      init(ctx) {
        entity = spawnActor(ctx, Pawn, { position: { x: 0, y: 0, z: 0 } }).component('arm');
      },
      systems: [
        (ctx) => {
          if (ctx.frame !== 1) return;
          arm.unfixedPosition(entity, out);
          expect(out.x).toBeCloseTo(-4);
          expect(out.z).toBeCloseTo(0);
        },
      ],
    });
    expect(run.host.log_).toEqual([]);
  },
);

it('restores arm lag history and reader results in a fresh guest without divergence', () => {
  const arm = cameraArm(4, {
    collide: false,
    lagSpeed: 6,
    rotationLag: true,
    lagSubstepping: true,
    lagMaxTimeStep: 1 / 120,
  });
  let observedSocket: readonly number[] | undefined;
  const Pawn = defineActor('ArmParitySnapshot', {
    components: { root: scene(), arm },
    restoreState(self) {
      observedSocket = cameraArmSocket(self.component('arm'))?.slice();
    },
    tick(self, ctx) {
      self.setPosition(ctx, { x: ctx.frame, y: 0, z: 0 });
      setYaw(self.entity, (ctx.frame * Math.PI) / 18);
    },
  });
  let entity = 0;
  const spec = {
    init(ctx: Parameters<typeof spawnActor>[0]) {
      entity = spawnActor(ctx, Pawn, { position: { x: 0, y: 0, z: 0 } }).component('arm');
    },
    systems: [
      () => {
        observedSocket = cameraArmSocket(entity)?.slice();
      },
    ],
  };
  const first = runWorld(spec, 3);
  const saved = first.guest.snapshot();
  const savedSocket = observedSocket;
  expect(savedSocket).toBeDefined();
  for (let frame = 3; frame < 8; frame++) first.guest.tick(createFrameInput({ frame }));
  const expected = observedSocket;
  const second = runWorld(spec, 0);
  observedSocket = undefined;
  second.guest.restore(saved);
  expect(observedSocket).toEqual(savedSocket);
  for (let frame = 3; frame < 8; frame++) second.guest.tick(createFrameInput({ frame }));
  expect(observedSocket).toEqual(expected);
  expect(first.host.log_).toEqual([]);
  expect(second.host.log_).toEqual([]);
});
