import { afterEach, expect, it, vi } from 'vitest';
import { characterBody, scene } from '../../components';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { actors } from '../../query';
import { possess, pawnOf, seatOf, NO_SEAT } from '../../framework/possession';
import type { ActorHandle } from '../../types';
import { Transform as T } from '../../../ecs';
import { runWorld } from '../world/testHelpers';
import { FlyingPawn } from './FlyingPawn';
import {
  AIController,
  defineAIController,
  moveTo,
  stopMovement,
  moveStatus,
  setFocus,
} from './AIController';

afterEach(() => vi.restoreAllMocks());

const origin = { x: 0, y: 0, z: 0 };
const Plain = defineActor('AIPlainTestPawn', { components: { root: scene() } });
const Character = defineActor('AICharacterTestPawn', { components: { root: characterBody() } });

it.each([Plain, FlyingPawn])(
  'moves a $name to a point and completes once, independently of derived hooks',
  (Pawn) => {
    const completed: string[] = [];
    const Brain = defineAIController(`AIReach${Pawn.name}`, {
      ...AIController.spec,
      tick() {},
      beginPlay() {},
      onMoveCompleted(_self, result) {
        completed.push(result);
      },
    });
    let ai: ActorHandle;
    let pawn: ActorHandle;
    const run = runWorld(
      {
        init(ctx) {
          pawn = spawnActor(ctx, Pawn, { position: origin });
          ai = spawnActor(ctx, Brain, { position: origin });
          expect(seatOf(ai)).toBe(NO_SEAT);
          possess(ctx, ai, pawn);
          moveTo(ctx, ai, { x: 3, y: 0, z: 0 });
        },
        systems: [
          (ctx) => {
            if (ctx.frame === 179) {
              expect(Math.abs(pawn.position.x - 3)).toBeLessThanOrEqual(0.500001);
              expect(moveStatus(ai)).toBe('idle');
            }
          },
        ],
      },
      180,
    );
    expect(completed).toEqual(['success']);
    expect(run.host.log_).toEqual([]);
  },
);

it('tracks a moving actor position and keeps plain movement on XZ', () => {
  let pawn: ActorHandle;
  runWorld(
    {
      init(ctx) {
        pawn = spawnActor(ctx, Plain, { position: origin });
        const target = spawnActor(ctx, Plain, {
          position: { x: 20, y: 9, z: 0 },
          name: 'moving-target',
        });
        const ai = spawnActor(ctx, AIController, { position: origin });
        possess(ctx, ai, pawn);
        moveTo(ctx, ai, target);
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 20)
            actors.named('moving-target')!.setPosition(ctx, { x: 0, y: 9, z: 3 });
          if (ctx.frame === 149) {
            expect(pawn.position.y).toBe(0);
            expect(Math.hypot(pawn.position.x, pawn.position.z - 3)).toBeLessThanOrEqual(0.500001);
          }
        },
      ],
    },
    150,
  );
});

it('aborts old requests before replacements, stops once, and stops a character body', () => {
  const completed: string[] = [];
  const Brain = defineAIController('AIAbortTest', {
    components: { root: scene() },
    onMoveCompleted(_self, result) {
      completed.push(result);
    },
  });
  const calls = vi.fn();
  runWorld(
    {
      init(ctx) {
        const pawn = spawnActor(ctx, Character, { position: origin });
        const ai = spawnActor(ctx, Brain, { position: origin, name: 'abort-ai' });
        vi.spyOn(ctx.physics, 'moveCharacter').mockImplementation(calls);
        possess(ctx, ai, pawn);
        moveTo(ctx, ai, { x: 5, y: 10, z: 0 });
      },
      systems: [
        (ctx) => {
          const ai = actors.named('abort-ai')!;
          if (ctx.frame === 0) {
            expect(calls).toHaveBeenCalledWith(pawnOf(ai), 4, 0, 0);
            moveTo(ctx, ai, { x: 8, y: 0, z: 0 });
            expect(completed).toEqual(['aborted']);
            stopMovement(ctx, ai);
            stopMovement(ctx, ai);
            expect(moveStatus(ai)).toBe('idle');
            expect(calls).toHaveBeenLastCalledWith(pawnOf(ai), 0, 0, 0);
          }
        },
      ],
    },
    3,
  );
  expect(completed).toEqual(['aborted', 'aborted']);
});

it('possesses by name on the first component step and turns focus at the authored rate', () => {
  let pawn: ActorHandle;
  runWorld(
    {
      init(ctx) {
        pawn = spawnActor(ctx, Plain, { position: origin, name: 'focus-pawn' });
        const ai = spawnActor(ctx, AIController, {
          position: origin,
          name: 'focus-ai',
          props: { possessOnSpawn: 'focus-pawn', turnRate: 90 },
        });
        setFocus(ctx, ai, { x: 10, y: 0, z: 0 });
      },
      systems: [
        (ctx) => {
          const yaw = 2 * Math.atan2(T.qy[pawn.entity], T.qw[pawn.entity]);
          if (ctx.frame === 0) {
            expect(pawnOf(actors.named('focus-ai')!)).toBe(pawn.entity);
            expect(yaw).toBeCloseTo(Math.PI / 120);
            setFocus(ctx, actors.named('focus-ai')!, null);
          } else expect(yaw).toBeCloseTo(Math.PI / 120);
        },
      ],
    },
    4,
  );
});

it('focus follows an actor at its current position', () => {
  let pawn: ActorHandle;
  runWorld(
    {
      init(ctx) {
        pawn = spawnActor(ctx, Plain, { position: origin });
        const target = spawnActor(ctx, Plain, {
          position: { x: 10, y: 0, z: 0 },
          name: 'focus-target',
        });
        const ai = spawnActor(ctx, AIController, { position: origin, props: { turnRate: 10800 } });
        possess(ctx, ai, pawn);
        setFocus(ctx, ai, target);
      },
      systems: [
        (ctx) => {
          const yaw = 2 * Math.atan2(T.qy[pawn.entity], T.qw[pawn.entity]);
          if (ctx.frame === 0) {
            expect(yaw).toBeCloseTo(Math.PI / 2);
            actors.named('focus-target')!.setPosition(ctx, { x: 0, y: 0, z: -10 });
          } else expect(Math.abs(yaw)).toBeCloseTo(Math.PI);
        },
      ],
    },
    3,
  );
});
