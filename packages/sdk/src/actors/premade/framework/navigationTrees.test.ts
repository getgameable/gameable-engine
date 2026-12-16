import { afterEach, expect, it, vi } from 'vitest';
import {
  createFrameInput,
  createGameConfig,
  createMockHost,
  simulate,
} from '@gameable/test-harness';
import { createGuest } from '../../../runtime';
import { defineGame, type GameContext } from '../../../defineGame';
import { bt, BtStatus, createBehaviorTree } from '../../../ai/behaviorTree';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { actors } from '../../query';
import { possess, unPossess } from '../../framework/possession';
import type { ActorHandle } from '../../types';
import { runWorld } from '../world/testHelpers';
import { AIController, moveTo } from './AIController';
import { runBehaviorTree, stopBehaviorTree } from './navigation';

const origin = { x: 0, y: 0, z: 0 };
const Pawn = defineActor('NavigationTreeTestPawn', { components: { root: scene() } });
afterEach(() => vi.restoreAllMocks());

it('ticks trees with the pawn after movement, and resets exactly on stop, replacement and destroy', () => {
  const ticks: number[] = [];
  const tree = createBehaviorTree<GameContext>(
    bt.action((ctx, entity) => {
      expect(ctx.dt).toBeGreaterThan(0);
      expect(actors.of(entity)?.position.x).toBeGreaterThan(0);
      ticks.push(entity);
      return BtStatus.Running;
    }),
  );
  const reset = vi.spyOn(tree, 'reset');
  let ai: ActorHandle, pawn: ActorHandle;
  runWorld(
    {
      init(ctx) {
        pawn = spawnActor(ctx, Pawn, { position: origin });
        ai = spawnActor(ctx, AIController, { position: origin });
        possess(ctx, ai, pawn);
        moveTo(ctx, ai, { x: 5, y: 0, z: 0 });
        runBehaviorTree(ctx, ai, tree);
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 1) {
            stopBehaviorTree(ai);
            stopBehaviorTree(ai);
            expect(reset).toHaveBeenCalledExactlyOnceWith(pawn.entity);
          }
          if (ctx.frame === 3) {
            expect(ticks).toHaveLength(2);
            runBehaviorTree(ctx, ai, tree);
            runBehaviorTree(ctx, ai, tree);
          }
          if (ctx.frame === 5) {
            destroyActor(ctx, ai);
            destroyActor(ctx, ai);
          }
        },
      ],
    },
    10,
  );
  expect(ticks).toHaveLength(4);
  expect(ticks.every((e) => e === pawn.entity)).toBe(true);
  expect(reset).toHaveBeenCalledTimes(3);
});

it('resets the old pawn on possession changes and skips ticks while unpossessed', () => {
  const entities: number[] = [];
  const tree = createBehaviorTree<GameContext>(
    bt.action((_ctx, entity) => {
      entities.push(entity);
      return BtStatus.Running;
    }),
  );
  const reset = vi.spyOn(tree, 'reset');
  let ai: ActorHandle, a: ActorHandle, b: ActorHandle;
  runWorld({
    init(ctx) {
      a = spawnActor(ctx, Pawn, { position: origin });
      b = spawnActor(ctx, Pawn, { position: origin });
      ai = spawnActor(ctx, AIController, { position: origin });
      possess(ctx, ai, a);
      runBehaviorTree(ctx, ai, tree);
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) possess(ctx, ai, b);
        if (ctx.frame === 1) {
          expect(entities).toEqual([a.entity, b.entity]);
          expect(reset).toHaveBeenCalledExactlyOnceWith(a.entity);
          unPossess(ctx, ai);
        }
        if (ctx.frame === 2) {
          expect(entities).toHaveLength(2);
          expect(reset).toHaveBeenLastCalledWith(b.entity);
        }
      },
    ],
  });
});

it('runs only on authority or solo, including calls made from init', () => {
  for (const role of ['authority', 'client'] as const) {
    const tick = vi.fn(() => BtStatus.Running);
    const tree = createBehaviorTree<GameContext>(bt.action(tick));
    const host = createMockHost();
    const guest = createGuest(
      host,
      defineGame({
        world: { maxEntities: 64 },
        init(ctx) {
          const pawn = spawnActor(ctx, Pawn, { position: origin });
          const ai = spawnActor(ctx, AIController, { position: origin });
          possess(ctx, ai, pawn);
          runBehaviorTree(ctx, ai, tree);
        },
      }),
    );
    guest.init(createGameConfig({ options: JSON.stringify({ net: { role } }) }));
    simulate(guest, { frames: 3 });
    expect(tick).toHaveBeenCalledTimes(role === 'client' ? 0 : 3);
  }
});

it('stops and resets on restore until the game runs the tree again', () => {
  let ticks = 0;
  let pawnEntity = 0;
  const tree = createBehaviorTree<GameContext>(
    bt.action((_ctx, entity) => {
      expect(entity).toBe(pawnEntity);
      ticks++;
      return BtStatus.Running;
    }),
  );
  const reset = vi.spyOn(tree, 'reset');
  const run = runWorld(
    {
      init(ctx) {
        const pawn = spawnActor(ctx, Pawn, { position: origin });
        const ai = spawnActor(ctx, AIController, { position: origin, name: 'restored-tree-ai' });
        pawnEntity = pawn.entity;
        possess(ctx, ai, pawn);
        runBehaviorTree(ctx, ai, tree);
      },
      systems: [
        (ctx) => {
          if (ctx.frame !== 1) return;
          expect(ticks).toBe(1);
          const ai = actors.named('restored-tree-ai');
          if (!ai) throw new Error('Missing restored AI');
          runBehaviorTree(ctx, ai, tree);
        },
      ],
    },
    1,
  );
  const snapshot = run.guest.snapshot();
  run.guest.restore(snapshot);
  expect(reset).toHaveBeenCalledExactlyOnceWith(pawnEntity);
  run.guest.tick(createFrameInput({ frame: 1 }));
  expect(ticks).toBe(1);
  run.guest.tick(createFrameInput({ frame: 2 }));
  expect(ticks).toBe(2);
  expect(run.host.log_).toEqual([]);
});
