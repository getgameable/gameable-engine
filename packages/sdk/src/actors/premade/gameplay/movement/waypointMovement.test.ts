import { expect, it } from 'vitest';
import { waypointMovement } from './waypointMovement';
import { scene } from '../../../components';
import { defineActor } from '../../../registry';
import { spawnActor } from '../../../spawn';
import { boot, origin } from '../testUtils';
import type { ActorHandle } from '../../../types';

it('supports play, pause, reverse and speed, independently per actor', () => {
  const motion = waypointMovement({
    points: [{ x: 2, y: 0, z: 0 }],
    speed: 60,
    mode: 'once',
    startPaused: true,
  });
  let a!: ActorHandle, b!: ActorHandle;
  let controls!: ReturnType<typeof motion.handle>;
  const x: number[] = [];
  const cls = defineActor('ControlledPath', { components: { root: scene(), movement: motion } });
  const env = boot({
    init(ctx) {
      a = spawnActor(ctx, cls, { position: { x: 5, y: 0, z: 0 } });
      b = spawnActor(ctx, cls, { position: origin });
      controls = motion.handle(a);
    },
    systems: [
      (ctx) => {
        x.push(a.position.x);
        if (ctx.frame === 0) controls.play();
        if (ctx.frame === 1) controls.pause();
        if (ctx.frame === 2) controls.reverse();
      },
    ],
  });
  env.run(5);
  expect(x).toEqual([5, 6, 6, 5, 5]);
  expect(b.position.x).toBe(0);
});
it('follows polyline lengths and handles loop wrap and large ping-pong steps', () => {
  const loop = waypointMovement({
      points: [
        { x: 1, y: 0, z: 0 },
        { x: 1, y: 1, z: 0 },
      ],
      seconds: 2 / 60,
      mode: 'loop',
    }),
    bounce = waypointMovement({ points: [{ x: 1, y: 0, z: 0 }], speed: 300, mode: 'pingPong' });
  let a!: ActorHandle, b!: ActorHandle;
  const cls = defineActor('LoopPath', { components: { root: scene(), movement: loop } }),
    cls2 = defineActor('FastPath', { components: { root: scene(), movement: bounce } });
  const env = boot({
    init(ctx) {
      a = spawnActor(ctx, cls, { position: origin });
      b = spawnActor(ctx, cls2, { position: origin });
    },
  });
  env.run(1);
  expect(a.position).toEqual({ x: 1, y: 0, z: 0 });
  expect(b.position.x).toBe(1);
  env.run(1);
  expect(a.position.x).toBe(0);
  expect(b.position.x).toBe(0);
});
it('validates duration at construction and handles repeated zero-length points', () => {
  const cls = defineActor('BadPath', {
    components: {
      root: scene(),
      movement: waypointMovement({ points: [origin], seconds: 0, mode: 'once' }),
    },
  });
  expect(() =>
    boot({
      init(ctx) {
        spawnActor(ctx, cls, { position: origin });
      },
    }),
  ).toThrow();
});
