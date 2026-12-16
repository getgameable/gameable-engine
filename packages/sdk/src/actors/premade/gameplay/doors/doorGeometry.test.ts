import { expect, it } from 'vitest';
import { simulate } from '@gameable/test-harness';
import { HingedDoor } from './HingedDoor';
import { SlidingDoor } from './SlidingDoor';
import { openDoor } from './doorApi';
import { boot, origin } from '../testUtils';
import { defineActor } from '../../../registry';
import { spawnActor } from '../../../spawn';
import { Transform as T, RigidBody } from '../../../../ecs';
import type { ActorHandle } from '../../../types';
import type { HingedDoorProps } from './HingedDoor';
import type { SlidingDoorProps } from './SlidingDoor';

it('spawns sensible zero-prop doors, with draw-only painted details', () => {
  let hinge!: ActorHandle<HingedDoorProps>, slide!: ActorHandle<SlidingDoorProps>;
  const env = boot({
    init(ctx) {
      hinge = spawnActor(ctx, HingedDoor, { position: origin });
      slide = spawnActor(ctx, SlidingDoor, { position: { x: 3, y: 0, z: 0 } });
    },
  });
  expect(hinge.props.look).toBe('wood');
  expect(slide.props.look).toBe('metal');
  expect(hinge.props.openPrompt).toBe('E: open');
  expect(hinge.props.closePrompt).toBe('E: close');
  expect(hinge.props.lockedPrompt).toBe('Locked');
  expect(HingedDoor.spec.components.leaf.dims).toEqual([0.5, 1.05, 0.05]);
  expect(RigidBody.handle[hinge.component('leaf')]).toBeGreaterThan(0);
  expect(RigidBody.handle[hinge.component('leafPaint')]).toBe(0);
  expect(RigidBody.handle[slide.component('second')]).toBe(0);
  const out = env.run();
  expect(out.commandTags.flat()).toContain('set-material-param');
});

it.each(['left', 'right'] as const)(
  'keeps the %s hinge edge fixed while the leaf centre follows an arc',
  (hinge) => {
    let door!: ActorHandle<HingedDoorProps>;
    const env = boot({
      init(ctx) {
        door = spawnActor(ctx, HingedDoor, {
          position: { x: 2, y: 1, z: 3 },
          yaw: 37,
          props: { hinge, swingDegrees: 90, seconds: 1 / 60, swingAway: false },
        });
        openDoor(ctx, door);
      },
    });
    const leaf = door.component('leaf'),
      edge = hinge === 'left' ? -0.5 : 0.5;
    const beforeX = T.x[leaf] + edge * (1 - 2 * T.qy[leaf] ** 2);
    const beforeZ = T.z[leaf] - edge * 2 * T.qw[leaf] * T.qy[leaf];
    const x = T.x[leaf],
      z = T.z[leaf];
    env.run();
    expect(T.x[leaf] + edge * (1 - 2 * T.qy[leaf] ** 2)).toBeCloseTo(beforeX);
    expect(T.z[leaf] - edge * 2 * T.qw[leaf] * T.qy[leaf]).toBeCloseTo(beforeZ);
    expect(Math.hypot(T.x[leaf] - x, T.z[leaf] - z)).toBeCloseTo(Math.SQRT1_2);
  },
);

it.each(['left', 'right'] as const)('swings the %s hinge away from either player side', (hinge) => {
  for (const z of [-0.5, 0.5]) {
    let door!: ActorHandle<HingedDoorProps>;
    const env = boot({
      init(ctx) {
        T.z[ctx.player] = z;
        door = spawnActor(ctx, HingedDoor, {
          position: origin,
          props: { hinge, seconds: 1 / 60, swingDegrees: 90 },
        });
        HingedDoor.spec.onInteract!(door, ctx.player, ctx);
      },
    });
    env.run();
    expect(T.z[door.component('leaf')] * z).toBeLessThan(0);
  }
});

it.each(['left', 'right', 'up'] as const)('slides %s in a rotated closed local frame', (slide) => {
  let door!: ActorHandle<SlidingDoorProps>;
  const env = boot({
    init(ctx) {
      door = spawnActor(ctx, SlidingDoor, {
        position: { x: 2, y: 1, z: 3 },
        yaw: 90,
        props: { slide, travel: 2, seconds: 0 },
      });
      openDoor(ctx, door);
    },
  });
  env.run();
  const leaf = door.component('leaf');
  expect(T.x[leaf]).toBeCloseTo(2);
  expect(T.y[leaf]).toBeCloseTo(slide === 'up' ? 3 : 1);
  expect(T.z[leaf]).toBeCloseTo(slide === 'left' ? 5 : slide === 'right' ? 1 : 3);
});

it('splits two half-width panels with opposing default travel and moving collision', () => {
  let door!: ActorHandle<SlidingDoorProps>;
  const env = boot({
    init(ctx) {
      door = spawnActor(ctx, SlidingDoor, { position: origin, props: { panels: 2, seconds: 0 } });
      openDoor(ctx, door);
    },
  });
  expect(T.x[door.component('leaf')]).toBeCloseTo(-0.25);
  expect(T.x[door.component('second')]).toBeCloseTo(0.25);
  expect(RigidBody.handle[door.component('second')]).toBeGreaterThan(0);
  const out = env.run();
  expect(T.x[door.component('leaf')]).toBeCloseTo(-0.75);
  expect(T.x[door.component('second')]).toBeCloseTo(0.75);
  expect(out.commandTags.flat()).toContain('set-body-transform');
});

it('preserves a tilted spawn quaternion while rotating the hinge locally', () => {
  let door!: ActorHandle<HingedDoorProps>;
  const env = boot({
    init(ctx) {
      door = spawnActor(ctx, HingedDoor, {
        position: origin,
        rotation: { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 },
        props: { swingDegrees: 90, swingAway: false, seconds: 0 },
      });
      openDoor(ctx, door);
    },
  });
  env.run();
  const leaf = door.component('leaf');
  expect(T.qx[leaf]).toBeCloseTo(0.5);
  expect(T.qy[leaf]).toBeCloseTo(0.5);
  expect(T.qz[leaf]).toBeCloseTo(0.5);
  expect(T.qw[leaf]).toBeCloseTo(0.5);
  expect(T.y[leaf]).toBeCloseTo(0.5);
});

it('uses a wide tall closed doorway for its hinge and crossing bounds', () => {
  const passed: number[] = [];
  let door!: ActorHandle<HingedDoorProps>;
  const cls = defineActor('KitSizedHinge', {
    ...HingedDoor.spec,
    onPassed(_self, who) {
      passed.push(who);
    },
  });
  const env = boot({
    init(ctx) {
      T.x[ctx.player] = 1.2;
      T.y[ctx.player] = 1.5;
      T.z[ctx.player] = 0.2;
      door = spawnActor(ctx, cls, {
        position: origin,
        props: {
          width: 3,
          height: 4,
          thickness: 0.2,
          startOpen: true,
          swingDegrees: 90,
          swingAway: false,
        },
      });
    },
  });
  const leaf = door.component('leaf'),
    edge = -1.5;
  expect(T.x[leaf] + edge * (1 - 2 * T.qy[leaf] ** 2)).toBeCloseTo(-1.5);
  expect(T.z[leaf] - edge * 2 * T.qw[leaf] * T.qy[leaf]).toBeCloseTo(0);
  expect(door.position).toEqual(origin);
  simulate(env.guest, {
    frames: 1,
    onOutput(_frame, out) {
      const bodies = out.commands.flatMap((c) => (c.tag === 'add-body' ? [c.val] : []));
      const body = bodies.find((b) => b.entity === leaf);
      expect(body?.shape.halfExtents).toMatchObject({ x: 1.5, y: 2 });
      expect(body?.shape.halfExtents.z).toBeCloseTo(0.1);
      const paint = bodies.find((b) => b.entity === door.component('leafPaint'));
      expect(paint?.shape.halfExtents).toMatchObject({ x: 1.5, y: 2 });
      expect(paint?.shape.halfExtents.z).toBeCloseTo(0.102);
    },
  });
  T.z[env.ctx.player] = -0.2;
  env.run();
  expect(passed).toEqual([env.ctx.player]);
  // Crossings outside either closed dimension remain excluded after the leaf swings away.
  T.x[env.ctx.player] = 1.6;
  env.run();
  T.z[env.ctx.player] = 0.2;
  env.run();
  T.x[env.ctx.player] = 1.2;
  T.y[env.ctx.player] = 2.1;
  env.run();
  T.z[env.ctx.player] = -0.2;
  env.run();
  expect(passed).toHaveLength(1);
});

it.each([1, 2] as const)(
  'sizes %i sliding panels and their default travel from doorway width',
  (panels) => {
    let door!: ActorHandle<SlidingDoorProps>;
    const env = boot({
      init(ctx) {
        door = spawnActor(ctx, SlidingDoor, {
          position: origin,
          props: { width: 3, height: 4, thickness: 0.2, panels, seconds: 0 },
        });
        openDoor(ctx, door);
      },
    });
    expect(T.x[door.component('leaf')]).toBeCloseTo(panels === 2 ? -0.75 : 0);
    simulate(env.guest, {
      frames: 1,
      onOutput(_frame, out) {
        const bodies = out.commands.flatMap((c) => (c.tag === 'add-body' ? [c.val] : []));
        const body = bodies.find((b) => b.entity === door.component('leaf'));
        expect(body?.shape.halfExtents).toMatchObject({ x: panels === 2 ? 0.75 : 1.5, y: 2 });
        expect(body?.shape.halfExtents.z).toBeCloseTo(0.1);
        if (panels === 2) {
          const second = bodies.find((b) => b.entity === door.component('second'));
          expect(second?.shape.halfExtents).toMatchObject({ x: 0.75, y: 2 });
          expect(second?.shape.halfExtents.z).toBeCloseTo(0.1);
        }
      },
    });
    expect(T.x[door.component('leaf')]).toBeCloseTo(panels === 2 ? -2.25 : 3);
    if (panels === 2) expect(T.x[door.component('second')]).toBeCloseTo(2.25);
  },
);
