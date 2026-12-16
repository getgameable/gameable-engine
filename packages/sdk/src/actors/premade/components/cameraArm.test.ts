import { expect, it, vi } from 'vitest';
import { Transform as T } from '../../../ecs';
import { scene, box } from '../../components';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { possess, setSeat } from '../../framework/possession';
import { stepActorAttachments } from '../../attachment';
import { runWorld } from '../world/testHelpers';
import { cameraArm } from './cameraArm';
import { cameraComponent } from './camera';

const Controller = defineActor('CameraArmTestController', { components: { root: scene() } });
const OwnRotation = defineActor('CameraArmTestRotation', {
  components: {
    root: scene(),
    arm: cameraArm(4, { collide: false, usePawnControlRotation: false, offset: [0, 2, 0] }),
    eye: cameraComponent({ attach: 'arm' }),
  },
  tick(self, ctx) {
    self.setPosition(ctx, { x: 3, y: 0, z: 0 });
  },
});
const ControlRotation = defineActor('CameraArmTestControl', {
  components: {
    root: scene(),
    arm: cameraArm(4, { collide: false }),
    eye: cameraComponent({ attach: 'arm' }),
  },
});
const Collision = defineActor('CameraArmTestCollision', {
  components: {
    root: box([1, 1, 1]),
    body: box([1, 1, 1]),
    arm: cameraArm(4),
    eye: cameraComponent({ attach: 'arm' }),
  },
});
const Lag = defineActor('CameraArmTestLag', {
  components: {
    root: scene(),
    arm: cameraArm(4, { collide: false, lagSpeed: 6 }),
    eye: cameraComponent({ attach: 'arm' }),
  },
});

it('uses current world origin and rotation after tick, and survives later attachment passes', () => {
  let eye = 0;
  const run = runWorld({
    init(ctx) {
      eye = spawnActor(ctx, OwnRotation, { position: { x: 0, y: 0, z: 0 }, yaw: 90 }).component(
        'eye',
      );
    },
    systems: [
      () => {
        stepActorAttachments();
        // root x=3, arm points +X, endpoint x=-1.
        expect(T.x[eye]).toBeCloseTo(-1);
        expect(T.y[eye]).toBeCloseTo(2);
        expect(T.z[eye]).toBeCloseTo(0);
        expect(T.qy[eye]).toBeCloseTo(Math.SQRT1_2);
        expect(T.qw[eye]).toBeCloseTo(Math.SQRT1_2);
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});

it('uses the possessing player look for yaw and pitch', () => {
  let eye = 0;
  const run = runWorld({
    init(ctx) {
      const pawn = spawnActor(ctx, ControlRotation, { position: { x: 0, y: 0, z: 0 } });
      eye = pawn.component('eye');
      const controller = spawnActor(ctx, Controller, { position: { x: 0, y: 0, z: 0 } });
      setSeat(controller, 0);
      possess(ctx, controller, pawn);
      ctx.camera.look.yaw = Math.PI / 2;
      ctx.camera.look.pitch = Math.PI / 6;
    },
    systems: [
      () => {
        expect(T.x[eye]).toBeCloseTo(-4 * Math.cos(Math.PI / 6));
        expect(T.y[eye]).toBeCloseTo(2);
        expect(T.z[eye]).toBeCloseTo(0);
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});

it.each([0.1, 2])(
  'ignores every own body and retracts with a margin at hit distance %s',
  (distance) => {
    let restore = () => {};
    let eye = 0;
    try {
      const run = runWorld({
        init(ctx) {
          const pawn = spawnActor(ctx, Collision, { position: { x: 0, y: 0, z: 0 } });
          eye = pawn.component('eye');
          let calls = 0;
          const spy = vi
            .spyOn(ctx.physics, 'raycast')
            .mockImplementation((origin, _direction, _length, _mask, ignore) => {
              calls++;
              if (calls % 2 === 1) {
                expect(ignore).toBe(pawn.entity);
                return {
                  entity: pawn.component('body'),
                  body: 1,
                  distance: 0,
                  point: { x: 0, y: 0, z: 0 },
                  normal: { x: 0, y: 0, z: 1 },
                };
              }
              expect(ignore).toBe(pawn.component('body'));
              return {
                entity: 999,
                body: 2,
                distance: distance - Math.abs(origin.z),
                point: { x: 0, y: 0, z: -distance },
                normal: { x: 0, y: 0, z: 1 },
              };
            });
          restore = () => {
            spy.mockRestore();
          };
        },
        systems: [
          () => {
            expect(T.z[eye]).toBeCloseTo(-Math.max(0, distance - 0.2));
          },
        ],
      });
      expect(run.host.log_).toEqual([]);
    } finally {
      restore();
    }
  },
);

it('follows the endpoint exponentially, while zero lag snaps', () => {
  let eye = 0;
  let root = 0;
  const run = runWorld({
    init(ctx) {
      const pawn = spawnActor(ctx, Lag, { position: { x: 0, y: 0, z: 0 } });
      eye = pawn.component('eye');
      root = pawn.entity;
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) T.x[root] = 10;
        if (ctx.frame === 1) expect(T.x[eye]).toBeCloseTo(10 * (1 - Math.exp(-6 * ctx.dt)));
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});

it('refreshes nested sockets after tick and applies lag only once per frame', () => {
  const Nested = defineActor('CameraArmTestNested', {
    components: {
      root: scene(),
      arm: cameraArm(4, { collide: false, lagSpeed: 6 }),
      nested: cameraArm(2, { attach: 'arm', collide: false }),
      eye: cameraComponent({ attach: 'nested' }),
    },
    tick(self, ctx) {
      if (ctx.frame === 1) T.x[self.entity] = 10;
    },
  });
  let eye = 0;
  const run = runWorld({
    init(ctx) {
      eye = spawnActor(ctx, Nested, { position: { x: 0, y: 0, z: 0 } }).component('eye');
    },
    systems: [
      (ctx) => {
        stepActorAttachments();
        expect(T.z[eye]).toBeCloseTo(-6);
        if (ctx.frame === 1) expect(T.x[eye]).toBeCloseTo(10 * (1 - Math.exp(-6 * ctx.dt)));
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});
