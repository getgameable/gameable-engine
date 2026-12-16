import { afterEach, expect, it, vi } from 'vitest';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import type { ActorHandle } from '../../types';
import { runWorld } from './testHelpers';
import { NavigationBounds } from './NavigationBounds';
import { navigationOf, navigationReady } from '../framework/navigation';

afterEach(() => vi.restoreAllMocks());
const origin = { x: 0, y: 0, z: 0 };

it('builds the union on the first step with the first volume tuning and isolates games', () => {
  runWorld({
    init(ctx) {
      expect(navigationOf()).toBeNull();
      expect(navigationReady()).toBe(false);
      spawnActor(ctx, NavigationBounds, {
        position: origin,
        props: { halfExtents: [2, 3, 2], cellSize: 0.5, build: 'flat' },
      });
      spawnActor(ctx, NavigationBounds, {
        position: { x: 4, y: 0, z: 0 },
        props: { halfExtents: [2, 3, 2], cellSize: 1, build: 'physics' },
      });
      expect(navigationOf()).toBeNull();
    },
    systems: [
      (ctx) => {
        expect(navigationReady()).toBe(true);
        expect(navigationOf()?.cols).toBe(16);
        expect(navigationOf()?.rows).toBe(8);
        expect(navigationOf()?.isWalkable(5, 0)).toBe(true);
        expect(ctx.frame).toBeGreaterThanOrEqual(0);
      },
    ],
  });
  runWorld({
    init() {
      expect(navigationOf()).toBeNull();
    },
  });
});

it('retries empty physics at most once per second across multiple volumes, then logs once', () => {
  let calls = () => 0;
  const run = runWorld(
    {
      init(ctx) {
        for (let i = 0; i < 2; i++)
          spawnActor(ctx, NavigationBounds, {
            position: origin,
            props: { halfExtents: [1, 2, 1] },
          });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) {
            expect(navigationReady()).toBe(false);
            const bake = vi.spyOn(navigationOf()!, 'buildFromPhysics');
            calls = () => bake.mock.calls.length;
          }
          if (ctx.frame === 659) {
            expect(navigationReady()).toBe(true);
            expect(calls()).toBeLessThanOrEqual(10);
            expect(calls()).toBeGreaterThanOrEqual(9);
          }
        },
      ],
    },
    660,
  );
  expect(run.host.log_).toHaveLength(1);
  expect(JSON.stringify(run.host.log_)).toContain('using flat ground');
});

it('accepts a successful later physics bake without falling back', () => {
  runWorld(
    {
      init(ctx) {
        spawnActor(ctx, NavigationBounds, { position: origin });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0)
            vi.spyOn(navigationOf()!, 'buildFromPhysics').mockImplementation(() => {
              navigationOf()!.buildFlat();
              return 1;
            });
          if (ctx.frame === 65) expect(navigationReady()).toBe(true);
        },
      ],
    },
    66,
  );
});

it('rebuilds the union when a bound is destroyed', () => {
  let removed: ActorHandle;
  runWorld({
    init(ctx) {
      spawnActor(ctx, NavigationBounds, {
        position: origin,
        props: { halfExtents: [2, 3, 2], build: 'flat' },
      });
      removed = spawnActor(ctx, NavigationBounds, {
        position: { x: 4, y: 0, z: 0 },
        props: { halfExtents: [2, 3, 2], build: 'flat' },
      });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) destroyActor(ctx, removed);
        if (ctx.frame === 1) expect(navigationOf()?.cols).toBe(8);
      },
    ],
  });
});
