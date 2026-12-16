import { afterEach, expect, it, vi } from 'vitest';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { applyDamage } from '../../lifecycle';
import { possess, setSeat, unPossess } from '../../framework/possession';
import type { ActorHandle } from '../../types';
import { runWorld } from '../world/testHelpers';
import { FlyingPawn } from './FlyingPawn';
import { Spectator } from './Spectator';
import { pawnVelocity, flyingMovement, setMovementWish } from '../components/flyingMovement';

afterEach(() => vi.restoreAllMocks());

const origin = { x: 0, y: 0, z: 0 };
const Controller = defineActor('FlyingTestController', { components: { root: scene() } });

it.each([
  { keys: { x: 0, y: 0 }, stick: { x: 0.3, y: 0.4 }, x: 1.8, z: 2.4 },
  { keys: { x: 1, y: 0 }, stick: { x: 0, y: 1 }, x: 6 / Math.SQRT2, z: 6 / Math.SQRT2 },
  { keys: { x: 1, y: 0 }, stick: { x: -1, y: 0 }, x: 0, z: 0 },
])(
  'combines keys $keys and the left touch stick $stick with a unit clamp',
  ({ keys, stick, x, z }) => {
    let pawn: ActorHandle;
    runWorld(
      {
        init(ctx) {
          pawn = spawnActor(ctx, FlyingPawn, { position: origin, props: { maxSpeed: 6 } });
          const brain = spawnActor(ctx, Controller, { position: origin });
          setSeat(brain, 0);
          possess(ctx, brain, pawn);
          vi.spyOn(ctx.input, 'axis2').mockImplementation((negX, posX, negY, posY, side) => {
            expect([negX, posX, negY, posY, side]).toEqual(['A', 'D', 'S', 'W', 'none']);
            return keys;
          });
          vi.spyOn(ctx.input.touch, 'stick').mockImplementation((side) => {
            expect(side).toBe('left');
            return stick;
          });
          vi.spyOn(ctx.camera, 'look', 'get').mockReturnValue({ ...ctx.camera.look, yaw: 0 });
        },
        systems: [
          (ctx) => {
            if (ctx.frame === 19) {
              const velocity = pawnVelocity(pawn);
              expect(velocity.x).toBeCloseTo(x);
              expect(velocity.y).toBe(0);
              expect(velocity.z).toBeCloseTo(z);
            }
          },
        ],
      },
      20,
    );
  },
);

it('accelerates solo movement relative to look yaw, clamps speed and brakes to rest', () => {
  let pawn: ActorHandle;
  const move = { x: 0, y: 1 };
  const run = runWorld(
    {
      init(ctx) {
        pawn = spawnActor(ctx, FlyingPawn, { position: origin, props: { maxSpeed: 3 } });
        const brain = spawnActor(ctx, Controller, { position: origin });
        setSeat(brain, 0);
        possess(ctx, brain, pawn);
        vi.spyOn(ctx.input, 'axis2').mockReturnValue(move);
        vi.spyOn(ctx.camera, 'look', 'get').mockReturnValue({
          ...ctx.camera.look,
          yaw: Math.PI / 2,
        });
      },
      systems: [
        (ctx) => {
          const v = pawnVelocity(pawn);
          expect(Math.hypot(v.x, v.y, v.z)).toBeLessThanOrEqual(3 + 1e-8);
          expect(Math.abs(pawn.position.z)).toBeLessThan(1e-6);
          if (ctx.frame === 0) {
            expect(v.x).toBeGreaterThan(0);
            expect(v.x).toBeLessThan(3);
          }
          if (ctx.frame === 20) move.y = 0;
          if (ctx.frame === 40) expect(v.x).toBe(0);
          if (ctx.frame === 44) expect(pawn.position.x).toBeGreaterThan(0);
        },
      ],
    },
    45,
  );
  expect(run.host.log_).toEqual([]);
});

it('ignores player input while unpossessed and keeps component movement with replaced hooks', () => {
  const Derived = defineActor('FlyingDerivedTest', {
    ...FlyingPawn.spec,
    tick() {},
    beginPlay() {},
  });
  let pawn: ActorHandle;
  let brain: ActorHandle;
  runWorld(
    {
      init(ctx) {
        pawn = spawnActor(ctx, Derived, { position: origin });
        vi.spyOn(ctx.input, 'axis2').mockReturnValue({ x: 1, y: 0 });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 1) {
            expect(pawn.position.x).toBe(0);
            brain = spawnActor(ctx, Controller, { position: origin });
            setSeat(brain, 0);
            possess(ctx, brain, pawn);
          }
          if (ctx.frame === 3) {
            expect(pawn.position.x).toBeGreaterThan(0);
            unPossess(ctx, brain);
          }
          if (ctx.frame === 4) expect(pawnVelocity(pawn).x).toBe(0);
        },
      ],
    },
    5,
  );
});

it('spectators fly vertically on Space/Control and ignore damage without a collision body', () => {
  let pawn: ActorHandle;
  let up = true;
  runWorld(
    {
      init(ctx) {
        pawn = spawnActor(ctx, Spectator, { position: origin });
        const brain = spawnActor(ctx, Controller, { position: origin });
        setSeat(brain, 0);
        possess(ctx, brain, pawn);
        vi.spyOn(ctx.input, 'axis2').mockReturnValue({ x: 0, y: 0 });
        vi.spyOn(ctx.input, 'isDown').mockImplementation(
          (key) => key === (up ? 'Space' : 'Control'),
        );
        const before = JSON.stringify(pawn.state);
        applyDamage(ctx, pawn, 999);
        expect(JSON.stringify(pawn.state)).toBe(before);
        expect(pawn.alive).toBe(true);
        expect(Spectator.prefabs.root.body).toBeUndefined();
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 5) {
            expect(pawn.position.y).toBeGreaterThan(0);
            up = false;
          }
          if (ctx.frame === 30) expect(pawnVelocity(pawn).y).toBeLessThan(0);
        },
      ],
    },
    32,
  );
});

it('uses the default sphere and permits collision to be disabled per spawn', () => {
  expect(FlyingPawn.prefabs.root.body).toMatchObject({
    shape: 'sphere',
    dims: [0.35],
    kind: 'kinematic',
  });
  expect(
    FlyingPawn.spec.configureComponents?.({ collision: false, maxSpeed: 12 }).root.body,
  ).toBeUndefined();
});

it('clamps diagonal world wishes and validates component tuning', () => {
  expect(() => flyingMovement({ acceleration: -1 })).toThrow();
  const Flyer = defineActor('WishTestFlyer', {
    components: { root: scene(), movement: flyingMovement({ maxSpeed: 2 }) },
  });
  let pawn: ActorHandle;
  runWorld(
    {
      init(ctx) {
        pawn = spawnActor(ctx, Flyer, { position: origin });
        possess(ctx, spawnActor(ctx, Controller, { position: origin }), pawn);
        setMovementWish(pawn, 1, 1, 1);
      },
      systems: [
        () => {
          expect(
            Math.hypot(pawnVelocity(pawn).x, pawnVelocity(pawn).y, pawnVelocity(pawn).z),
          ).toBeLessThanOrEqual(2 + 1e-8);
        },
      ],
    },
    10,
  );
});
