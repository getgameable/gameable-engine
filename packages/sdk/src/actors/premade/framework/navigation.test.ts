import { afterEach, expect, it, vi } from 'vitest';
import { createFrameInput, hashFrameOutput } from '@gameable/test-harness';
import type { GameContext } from '../../../defineGame';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { actors } from '../../query';
import { possess } from '../../framework/possession';
import type { ActorHandle } from '../../types';
import { runWorld } from '../world/testHelpers';
import { NavigationBounds } from '../world/NavigationBounds';
import { NavigationModifier } from '../world/NavigationModifier';
import { FlyingPawn } from './FlyingPawn';
import { AIController, defineAIController, moveTo, moveStatus } from './AIController';
import { navigationOf } from './navigation';

const origin = { x: 0, y: 0, z: 0 };
const Pawn = defineActor('NavigationTestPawn', { components: { root: scene() } });
afterEach(() => vi.restoreAllMocks());

function bounds(ctx: GameContext) {
  spawnActor(ctx, NavigationBounds, {
    position: origin,
    props: { halfExtents: [8, 3, 5], build: 'flat', agentRadius: 0.4 },
  });
}

it.each([Pawn, FlyingPawn])(
  'routes $name around an obstacle box and completes once without entering it',
  (PawnClass) => {
    const results: string[] = [];
    const Brain = defineAIController(`NavigationObstacleBrain${PawnClass.name}`, {
      ...AIController.spec,
      tick() {},
      beginPlay() {},
      onMoveCompleted(_self, result) {
        results.push(result);
      },
    });
    let pawn: ActorHandle;
    runWorld(
      {
        init(ctx) {
          bounds(ctx);
          spawnActor(ctx, NavigationModifier, {
            position: origin,
            props: { halfExtents: [1, 2, 1.5] },
          });
          pawn = spawnActor(ctx, PawnClass, { position: { x: -5, y: 0, z: 0 } });
          const ai = spawnActor(ctx, Brain, { position: origin });
          possess(ctx, ai, pawn);
          moveTo(ctx, ai, { x: 5, y: 0, z: 0 });
        },
        systems: [
          (ctx) => {
            const p = pawn.position;
            expect(Math.abs(p.x) < 1 && Math.abs(p.z) < 1.5).toBe(false);
            if (ctx.frame === 299) expect(Math.hypot(p.x - 5, p.z)).toBeLessThanOrEqual(0.50001);
          },
        ],
      },
      300,
    );
    expect(results).toEqual(['success']);
  },
);

it('aborts an unreachable goal exactly once', () => {
  const results: string[] = [];
  const Brain = defineAIController('NavigationUnreachableBrain', {
    onMoveCompleted(_self, result) {
      results.push(result);
    },
  });
  runWorld(
    {
      init(ctx) {
        bounds(ctx);
        spawnActor(ctx, NavigationModifier, {
          position: origin,
          props: { halfExtents: [1, 2, 6] },
        });
        const pawn = spawnActor(ctx, Pawn, { position: { x: -5, y: 0, z: 0 } });
        const ai = spawnActor(ctx, Brain, { position: origin });
        possess(ctx, ai, pawn);
        moveTo(ctx, ai, { x: 5, y: 0, z: 0 });
      },
    },
    60,
  );
  expect(results).toEqual(['aborted']);
});

it('repaths a moving actor only after the cooldown and displacement threshold', () => {
  let ai: ActorHandle, pawn: ActorHandle, target: ActorHandle;
  let calls = () => 0;
  runWorld(
    {
      init(ctx) {
        bounds(ctx);
        pawn = spawnActor(ctx, Pawn, { position: { x: -5, y: 0, z: 0 } });
        target = spawnActor(ctx, Pawn, { position: { x: 5, y: 0, z: 0 } });
        ai = spawnActor(ctx, AIController, { position: origin });
        possess(ctx, ai, pawn);
        moveTo(ctx, ai, target);
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) {
            const spy = vi.spyOn(navigationOf()!, 'findPath');
            calls = () => spy.mock.calls.length;
          }
          if (ctx.frame === 5) target.setPosition(ctx, { x: 5, y: 0, z: 0.1 });
          if (ctx.frame === 35) {
            expect(calls()).toBe(0);
            target.setPosition(ctx, { x: 4, y: 0, z: 3 });
          }
          if (ctx.frame === 36) expect(calls()).toBe(1);
          if (ctx.frame === 299) {
            expect(moveStatus(ai)).toBe('idle');
            expect(Math.hypot(pawn.position.x - 4, pawn.position.z - 3)).toBeLessThanOrEqual(
              0.50001,
            );
          }
        },
      ],
    },
    300,
  );
});

function boot() {
  return runWorld(
    {
      init(ctx) {
        bounds(ctx);
        spawnActor(ctx, NavigationModifier, {
          position: origin,
          props: { halfExtents: [1, 2, 1.5] },
        });
        const pawn = spawnActor(ctx, Pawn, { position: { x: -5, y: 0, z: 0 } });
        const ai = spawnActor(ctx, AIController, { position: origin, name: 'navigation-replay' });
        possess(ctx, ai, pawn);
        moveTo(ctx, ai, { x: 5, y: 0, z: 0 });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 299)
            expect(moveStatus(actors.named('navigation-replay')!)).toBe('idle');
        },
      ],
    },
    0,
  );
}

it('restores mid-path with identical outputs and arrival', () => {
  const first = boot();
  for (let frame = 0; frame < 40; frame++) first.guest.tick(createFrameInput({ frame }));
  const snapshot = first.guest.snapshot();
  const expected: number[] = [];
  for (let frame = 40; frame < 300; frame++)
    expected.push(hashFrameOutput(first.guest.tick(createFrameInput({ frame }))));
  const second = boot();
  second.guest.restore(snapshot);
  const actual: number[] = [];
  for (let frame = 40; frame < 300; frame++)
    actual.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
  expect(actual).toEqual(expected);
});
