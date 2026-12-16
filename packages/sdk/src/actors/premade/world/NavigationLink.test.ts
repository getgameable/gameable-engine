import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { actors } from '../../query';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { possess } from '../../framework/possession';
import type { ActorHandle } from '../../types';
import { runWorld } from './testHelpers';
import { NavigationBounds } from './NavigationBounds';
import { NavigationModifier } from './NavigationModifier';
import { NavigationLink } from './NavigationLink';
import { navigationOf, invalidateNavigation, stepNavigation } from '../framework/navigation';
import { FlyingPawn } from '../framework/FlyingPawn';
import { defineAIController, moveTo, moveStatus } from '../framework/AIController';

const origin = { x: 0, y: 0, z: 0 };

it('registers before bounds, survives rebuild and restore, and removes link zero on destruction', () => {
  const run = runWorld(
    {
      init(ctx) {
        spawnActor(ctx, NavigationLink, {
          position: { x: -2, y: 0, z: 0 },
          name: 'bridge',
          props: { end: [4, 0, 0] },
        });
        spawnActor(ctx, NavigationModifier, {
          position: origin,
          props: { halfExtents: [0.5, 1, 4] },
        });
        spawnActor(ctx, NavigationBounds, {
          position: origin,
          props: { halfExtents: [5, 2, 2], agentRadius: 0.1, build: 'flat' },
        });
      },
      systems: [
        (ctx) => {
          expect(navigationOf()!.hasPath(-4, 0, 4, 0)).toBe(true);
          if (ctx.frame === 0) {
            const old = navigationOf();
            invalidateNavigation();
            stepNavigation(ctx);
            expect(navigationOf()).not.toBe(old);
            expect(navigationOf()!.hasPath(-4, 0, 4, 0)).toBe(true);
          }
          if (ctx.frame === 1) {
            destroyActor(ctx, actors.named('bridge')!);
            expect(navigationOf()!.hasPath(-4, 0, 4, 0)).toBe(false);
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

const Pawn = defineActor('NavigationLinkTestPawn', { components: { root: scene() } });
it.each([Pawn, FlyingPawn])(
  'walks $name to an exact link start, teleports, fires one event, and continues',
  (PawnClass) => {
    let pawn: ActorHandle, ai: ActorHandle;
    let reached = 0;
    const Brain = defineAIController(`NavigationLinkTestBrain${PawnClass.name}`, {
      onNavigationLinkReached(_self, event) {
        reached++;
        expect(event.from.x).toBeCloseTo(-2.1);
        expect(event.to.x).toBeCloseTo(2.1);
        expect(event.to.y).toBeCloseTo(1.25);
        expect(pawn.position.y).toBeCloseTo(1.25);
        expect(pawn.position.x).toBeCloseTo(2.1);
      },
    });
    const run = runWorld(
      {
        init(ctx) {
          spawnActor(ctx, NavigationBounds, {
            position: origin,
            props: { halfExtents: [5, 2, 2], agentRadius: 0.1, build: 'flat' },
          });
          spawnActor(ctx, NavigationModifier, {
            position: origin,
            props: { halfExtents: [0.5, 1, 4] },
          });
          spawnActor(ctx, NavigationLink, {
            position: { x: -2.1, y: 0, z: 0 },
            props: { end: [4.2, 1.25, 0], bidirectional: false },
          });
          pawn = spawnActor(ctx, PawnClass, { position: { x: -4, y: 0, z: 0 } });
          ai = spawnActor(ctx, Brain, { position: origin });
          possess(ctx, ai, pawn);
          moveTo(ctx, ai, { x: 4, y: 0, z: 0 });
        },
        systems: [
          (ctx) => {
            expect(Math.abs(pawn.position.x)).toBeGreaterThan(0.5);
            if (ctx.frame === 179) {
              expect(moveStatus(ai)).toBe('idle');
              expect(pawn.position.x).toBeGreaterThanOrEqual(3.49);
            }
          },
        ],
      },
      180,
    );
    expect(run.host.log_).toEqual([]);
    expect(reached).toBe(1);
  },
);

it('restores mid-route without losing flags or traversing twice', () => {
  const Brain = defineAIController('RestoredNavigationLinkBrain', {
    onNavigationLinkReached(self) {
      self.state.linksReached = ((self.state.linksReached as number | undefined) ?? 0) + 1;
    },
  });
  const run = runWorld(
    {
      init(ctx) {
        spawnActor(ctx, NavigationBounds, {
          position: origin,
          props: { halfExtents: [5, 2, 2], agentRadius: 0.1, build: 'flat' },
        });
        spawnActor(ctx, NavigationModifier, {
          position: origin,
          props: { halfExtents: [0.5, 1, 4] },
        });
        spawnActor(ctx, NavigationLink, {
          position: { x: -2, y: 0, z: 0 },
          props: { end: [4, 0, 0] },
        });
        const pawn = spawnActor(ctx, Pawn, { position: { x: -4, y: 0, z: 0 } });
        const ai = spawnActor(ctx, Brain, { position: origin, name: 'restore-link-ai' });
        possess(ctx, ai, pawn);
        moveTo(ctx, ai, { x: 4, y: 0, z: 0 });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 149) {
            const ai = actors.named('restore-link-ai')!;
            expect(ai.state.linksReached).toBe(1);
            expect(moveStatus(ai)).toBe('idle');
          }
        },
      ],
    },
    20,
  );
  const snapshot = run.guest.snapshot();
  const expected: ReturnType<typeof run.guest.tick>[] = [];
  for (let frame = 20; frame < 150; frame++)
    expected.push(structuredClone(run.guest.tick(createFrameInput({ frame }))));
  run.guest.restore(snapshot);
  for (let frame = 20; frame < 150; frame++)
    expect(run.guest.tick(createFrameInput({ frame }))).toEqual(expected[frame - 20]);
});
