import { expect, it } from 'vitest';
import { prefab } from '../../prefab';
import { scene } from '../components';
import { defineActor } from '../registry';
import { spawnActor } from '../spawn';
import { runWorld } from '../premade/world/testHelpers';
import { controllerOf, inputFor, NO_SEAT, pawnOf, possess, seatOf, setSeat, unPossess } from './possession';

it('a seated controller moves the solo player, calls both sides once, and lets go', () => {
  const calls: string[] = [];
  const Brain = defineActor('PossessionTestBrain', {
    components: { root: scene() },
    onPossess: (_self, pawn) => calls.push(`possess ${String(pawn)}`),
    onUnPossess: (_self, pawn) => calls.push(`unpossess ${String(pawn)}`),
  });
  const Body = defineActor('PossessionTestBody', {
    components: { root: scene() },
    possessedBy: (self) => calls.push(`possessedBy ${String(self.entity)}`),
    unPossessed: (self) => calls.push(`unPossessed ${String(self.entity)}`),
  });
  runWorld(
    {
      player: { prefab: prefab({}) },
      init(ctx) {
        const brain = spawnActor(ctx, Brain, { position: { x: 0, y: 0, z: 0 } });
        const body = spawnActor(ctx, Body, { position: { x: 1, y: 0, z: 0 } });
        expect(seatOf(brain)).toBe(NO_SEAT);
        possess(ctx, brain, body);
        expect(ctx.player).not.toBe(body.entity);
        expect(inputFor(ctx, body)).toBeNull();
        setSeat(brain, 0);
        unPossess(ctx, brain);
        possess(ctx, brain, body);
        expect(ctx.player).toBe(body.entity);
        expect(pawnOf(brain)).toBe(body.entity);
        expect(controllerOf(body)).toBe(brain);
        expect(inputFor(ctx, body)).toBe(ctx.input);
        possess(ctx, brain, body);
        unPossess(ctx, brain);
        expect(ctx.player).toBe(0);
        expect(controllerOf(body)).toBeNull();
        expect(calls).toEqual([
          `possess ${String(body.entity)}`,
          `possessedBy ${String(body.entity)}`,
          `unpossess ${String(body.entity)}`,
          `unPossessed ${String(body.entity)}`,
          `possess ${String(body.entity)}`,
          `possessedBy ${String(body.entity)}`,
          `unpossess ${String(body.entity)}`,
          `unPossessed ${String(body.entity)}`,
        ]);
      },
    },
    1,
  );
});

it('a second controller takes the pawn from the first', () => {
  const Brain = defineActor('PossessionTestBrain2', { components: { root: scene() } });
  runWorld(
    {
      init(ctx) {
        const a = spawnActor(ctx, Brain, { position: { x: 0, y: 0, z: 0 } });
        const b = spawnActor(ctx, Brain, { position: { x: 0, y: 0, z: 0 } });
        const pawn = spawnActor(ctx, Brain, { position: { x: 0, y: 0, z: 0 } });
        possess(ctx, a, pawn);
        possess(ctx, b, pawn);
        expect(pawnOf(a)).toBe(0);
        expect(controllerOf(pawn)).toBe(b);
      },
    },
    1,
  );
});
