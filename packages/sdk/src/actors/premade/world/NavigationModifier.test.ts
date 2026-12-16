import { afterEach, expect, it, vi } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { spawnActor } from '../../spawn';
import { actors } from '../../query';
import { destroyActor } from '../../lifecycle';
import type { ActorHandle } from '../../types';
import { runWorld } from './testHelpers';
import { NavigationBounds } from './NavigationBounds';
import { NavigationModifier } from './NavigationModifier';
import { navigationOf, invalidateNavigation, stepNavigation } from '../framework/navigation';

afterEach(() => vi.restoreAllMocks());
const origin = { x: 0, y: 0, z: 0 };

it('blocks a corridor even when spawned before bounds, and releases obstacle zero once', () => {
  let modifier: ActorHandle;
  let calls = () => 0;
  const run = runWorld({
    init(ctx) {
      modifier = spawnActor(ctx, NavigationModifier, {
        position: origin,
        props: { halfExtents: [0.5, 1, 2] },
      });
      spawnActor(ctx, NavigationBounds, {
        position: origin,
        props: { halfExtents: [5, 2, 1], build: 'flat', agentRadius: 0.1 },
      });
    },
    systems: [
      (ctx) => {
        const grid = navigationOf()!;
        if (ctx.frame === 0) {
          expect(grid.hasPath(-4, 0, 4, 0)).toBe(false);
          const remove = vi.spyOn(grid, 'removeObstacle');
          calls = () => remove.mock.calls.length;
          destroyActor(ctx, modifier);
          destroyActor(ctx, modifier);
          expect(remove).toHaveBeenCalledExactlyOnceWith(0);
          expect(grid.hasPath(-4, 0, 4, 0)).toBe(true);
        }
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
  expect(calls()).toBe(1);
});

it('restores a blocked corridor and can release the restored obstacle', () => {
  let releases = 0;
  const run = runWorld(
    {
      init(ctx) {
        spawnActor(ctx, NavigationBounds, {
          position: origin,
          props: { halfExtents: [5, 2, 1], build: 'flat', agentRadius: 0.1 },
        });
        spawnActor(ctx, NavigationModifier, {
          position: origin,
          name: 'saved-modifier',
          props: { halfExtents: [0.5, 1, 2] },
        });
      },
      systems: [
        (ctx) => {
          const grid = navigationOf()!;
          expect(grid.hasPath(-4, 0, 4, 0)).toBe(false);
          if (ctx.frame === 1) {
            const remove = vi.spyOn(grid, 'removeObstacle');
            const modifier = actors.named('saved-modifier');
            if (!modifier) throw new Error('Missing restored modifier');
            destroyActor(ctx, modifier);
            destroyActor(ctx, modifier);
            expect(remove).toHaveBeenCalledExactlyOnceWith(0);
            releases = remove.mock.calls.length;
            expect(grid.hasPath(-4, 0, 4, 0)).toBe(true);
          }
        },
      ],
    },
    1,
  );
  const snapshot = run.guest.snapshot();
  run.guest.restore(snapshot);
  run.guest.tick(createFrameInput({ frame: 1 }));
  expect(run.host.log_).toEqual([]);
  expect(releases).toBe(1);
});

it('registers costly areas, re-registers after rebuild/restore and releases on destroy', () => {
  const run = runWorld(
    {
      init(ctx) {
        spawnActor(ctx, NavigationModifier, {
          position: origin,
          name: 'mud',
          props: { areaClass: 'costly', cost: 4, halfExtents: [1, 1, 1] },
        });
        spawnActor(ctx, NavigationBounds, {
          position: origin,
          props: { halfExtents: [5, 2, 1], build: 'flat', agentRadius: 0.1 },
        });
      },
      systems: [
        (ctx) => {
          const grid = navigationOf()!,
            field = grid.createFlowField();
          field.setGoal(4, 0);
          expect(grid.isWalkable(0, 0)).toBe(true);
          const costly = field.distance(-4, 0);
          expect(costly).toBeGreaterThan(8);
          if (ctx.frame === 0) {
            invalidateNavigation();
            stepNavigation(ctx);
            const rebuilt = navigationOf()!.createFlowField();
            rebuilt.setGoal(4, 0);
            expect(rebuilt.distance(-4, 0)).toBe(costly);
          }
          if (ctx.frame === 1) {
            const remove = vi.spyOn(grid, 'removeCostArea');
            destroyActor(ctx, actors.named('mud')!);
            expect(remove).toHaveBeenCalledExactlyOnceWith(0);
            expect(field.distance(-4, 0)).toBe(8);
          }
        },
      ],
    },
    1,
  );
  const snapshot = run.guest.snapshot();
  run.guest.restore(snapshot);
  run.guest.tick(createFrameInput({ frame: 1 }));
  expect(run.host.log_).toEqual([]);
});
