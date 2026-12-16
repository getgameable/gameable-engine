import { afterEach, beforeEach, expect, it } from 'vitest';
import { createGameConfig, createFrameInput } from '@gameable/test-harness';
import { characterTestHost } from '../../movement/characterTestHost';
import { defineGame, type GameSpec } from '../../defineGame';
import { createGuest } from '../../runtime';
import { defineActor } from '../../actors/registry';
import { spawnActor } from '../../actors/spawn';
import { actors } from '../../actors/query';
import { box } from '../../actors/components';
import { CharacterActor } from '../../actors/premade/scene/CharacterActor';
import { characterMovement } from '../../actors/premade/components/characterMovement';
import { characterMovementState } from '../../actors/premade/components/characterMovementState';
import { PlayerController } from '../../actors/premade/framework/PlayerController';
import { AIController } from '../../actors/premade/framework/AIController';
import { possess, pawnOf } from '../../actors/framework/possession';
import { NavigationModifier } from '../../actors/premade/world/NavigationModifier';
import { NavigationBounds } from '../../actors/premade/world/NavigationBounds';
import { simpleMoveTo, stopMove, moveState, stepMoves } from './moves';

let bridge: Awaited<ReturnType<typeof characterTestHost>>;
beforeEach(async () => {
  bridge = await characterTestHost();
});
afterEach(() => {
  bridge.world.dispose();
});
const Pawn = defineActor('CommandCharacter', {
  ...CharacterActor.spec,
  components: { root: characterMovement({ maxWalkSpeed: 4 }) },
});
const Floor = defineActor('CommandFloor', {
  components: { root: box([20, 0.5, 20], { collision: 'BlockAll' }) },
});
const Wall = defineActor('CommandWall', {
  components: { root: box([1, 2, 2], { collision: 'BlockAll' }) },
});
function boot(spec: GameSpec) {
  const guest = createGuest(bridge.host, defineGame({ ...spec, world: { maxEntities: 64 } }));
  guest.init(createGameConfig());
  let frame = 0;
  return {
    guest,
    tick(n: number) {
      for (let i = 0; i < n; i++) bridge.apply(guest.tick(createFrameInput({ frame: frame++ })));
    },
  };
}
it.each([PlayerController, AIController])(
  'moves a $name possessed character around a box and restores mid-order',
  (Controller) => {
    let entity = 0,
      controller = 0,
      maxZ = 0;
    let detail = '';
    let status = '',
      finalX = 0,
      possessed = 0;
    const run = boot({
      init(ctx) {
        spawnActor(ctx, Floor, { position: { x: 0, y: -0.5, z: 0 } });
        spawnActor(ctx, Wall, { position: { x: 0, y: 2, z: 0 } });
        spawnActor(ctx, NavigationBounds, {
          position: { x: 0, y: 0, z: 0 },
          props: { halfExtents: [9, 3, 9], build: 'flat', cellSize: 0.5, agentRadius: 0.4 },
        });
        spawnActor(ctx, NavigationModifier, {
          position: { x: 0, y: 0, z: 0 },
          props: { halfExtents: [1, 2, 2] },
        });
        const pawn = spawnActor(ctx, Pawn, { position: { x: -4, y: 0.922, z: 0 } });
        entity = pawn.entity;
        const c = spawnActor(ctx, Controller, { position: { x: 0, y: 0, z: 0 } });
        controller = c.entity;
        possess(ctx, c, pawn);
        simpleMoveTo(ctx, entity, { x: 4, y: 0, z: 0 });
      },
      systems: [
        (ctx) => {
          stepMoves(ctx);
          maxZ = Math.max(maxZ, Math.abs(actors.of(entity)!.position.z));
          detail = JSON.stringify({ position: actors.of(entity)!.position, frame: ctx.frame });
          status = moveState(entity);
          finalX = actors.of(entity)!.position.x;
          possessed = pawnOf(actors.of(controller)!);
        },
      ],
    });
    run.tick(40);
    const saved = run.guest.snapshot();
    run.tick(5);
    run.guest.restore(saved);
    run.tick(250);
    expect(status, detail).toBe('arrived');
    expect(finalX).toBeGreaterThan(3.85);
    expect(maxZ).toBeGreaterThan(2.3);
    expect(possessed).toBe(entity);
  },
);
it('stops immediately and replaces targets', () => {
  let entity = 0;
  let status = '',
    finalX = 0;
  const run = boot({
    init(ctx) {
      spawnActor(ctx, Floor, { position: { x: 0, y: -0.5, z: 0 } });
      entity = spawnActor(ctx, Pawn, { position: { x: 0, y: 0.922, z: 0 } }).entity;
      simpleMoveTo(ctx, entity, { x: 6, y: 0, z: 0 }, { speedScale: 0.5 });
    },
    systems: [
      (ctx) => {
        stepMoves(ctx);
        status = moveState(entity);
        finalX = actors.of(entity)!.position.x;
        if (ctx.frame === 20) stopMove(ctx, entity);
        if (ctx.frame === 40) {
          expect(moveState(entity)).toBe('idle');
          expect(characterMovementState(entity)!.cm.velocity.x).toBe(0);
          simpleMoveTo(ctx, entity, { x: -2, y: 0, z: 0 });
        }
      },
    ],
  });
  run.tick(150);
  expect(status).toBe('arrived');
  expect(finalX).toBeCloseTo(-1.9, 2);
});
