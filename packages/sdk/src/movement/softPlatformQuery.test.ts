import { afterEach, beforeEach, expect, it } from 'vitest';
import { createFrameInput, createGameConfig } from '@gameable/test-harness';
import { characterTestHost } from './characterTestHost';
import { createGuest } from '../runtime';
import { defineGame, type GameContext } from '../defineGame';
import { defineActor } from '../actors/registry';
import { spawnActor } from '../actors/spawn';
import { characterMovement } from '../actors/premade/components/characterMovement';
import { movementOf, launchCharacter } from '../actors/premade/components/characterMovementInput';
import { SoftPlatform, dropThroughPlatform } from '../actors/premade/gameplay/softPlatform';
import { JumpPad } from '../actors/premade/gameplay/jumpPad';
import type { ActorHandle } from '../actors/types';

let bridge: Awaited<ReturnType<typeof characterTestHost>>;
beforeEach(async () => {
  bridge = await characterTestHost();
});
afterEach(() => {
  bridge.world.dispose();
});
const Pawn = defineActor('SoftTestPawn', {
  components: { root: characterMovement({ planeZ: 0 }) },
});
function boot(
  y: number,
  system?: (ctx: GameContext, pawn: ActorHandle) => void,
  withNeighbour = false,
) {
  let pawn: ActorHandle;
  let grounded = false;
  let neighbour: ActorHandle | undefined;
  let neighbourGrounded = false;
  const guest = createGuest(
    bridge.host,
    defineGame({
      world: { maxEntities: 64 },
      init(ctx) {
        spawnActor(ctx, SoftPlatform, { position: { x: 0, y: 2, z: 0 } });
        pawn = spawnActor(ctx, Pawn, { position: { x: 0, y, z: 0 } });
        if (withNeighbour) neighbour = spawnActor(ctx, Pawn, { position: { x: 1, y, z: 0 } });
      },
      systems: [
        (ctx) => {
          system?.(ctx, pawn);
          grounded = movementOf(pawn.entity)?.isMovingOnGround ?? false;
          neighbourGrounded = neighbour
            ? (movementOf(neighbour.entity)?.isMovingOnGround ?? false)
            : false;
        },
      ],
    }),
  );
  guest.init(createGameConfig());
  let frame = 0;
  return {
    pawn: () => pawn,
    grounded: () => grounded,
    neighbour: () => neighbour,
    neighbourGrounded: () => neighbourGrounded,
    tick(n = 1) {
      for (let i = 0; i < n; i++) bridge.apply(guest.tick(createFrameInput({ frame: frame++ })));
      expect(bridge.host.log_.filter((line) => line.level === 'error')).toEqual([]);
      expect(guest.dead).toBe(false);
    },
  };
}
it('lands from above and locks launches to the depth plane', () => {
  const env = boot(5, (_ctx, pawn) => {
    if (pawn.position.y > 4.99) launchCharacter(pawn.entity, { x: 0, y: -1, z: 4 }, true, true);
  });
  env.tick(100);
  expect(env.pawn().position.y).toBeCloseTo(3.072, 1);
  expect(env.pawn().position.z).toBe(0);
  expect(env.grounded()).toBe(true);
});
it('passes up through the underside, then lands on top', () => {
  const env = boot(0.9, (ctx, pawn) => {
    if (ctx.frame === 0) launchCharacter(pawn.entity, { x: 0, y: 10, z: 0 }, true, true);
  });
  env.tick(40);
  expect(env.pawn().position.y).toBeGreaterThan(4);
  env.tick(120);
  expect(env.pawn().position.y).toBeCloseTo(3.072, 1);
});
it('drops only the requesting character and does not re-land during the ignore interval', () => {
  let requested = false;
  const env = boot(
    3.1,
    (ctx, pawn) => {
      if (ctx.frame === 30) requested = dropThroughPlatform(pawn.entity);
      if (ctx.frame > 30 && ctx.frame < 48)
        expect(movementOf(pawn.entity)?.isMovingOnGround).toBe(false);
    },
    true,
  );
  env.tick(30);
  expect(env.grounded()).toBe(true);
  env.tick(20);
  expect(requested).toBe(true);
  expect(env.neighbourGrounded()).toBe(true);
  expect(env.neighbour()!.position.y).toBeCloseTo(3.072, 1);
  expect(env.pawn().position.y).toBeLessThan(2.5);
});
it('jump pads launch the guest solver instead of only writing host velocity', () => {
  let launched = false;
  const env = boot(3.1, (ctx, pawn) => {
    if (ctx.frame === 0)
      JumpPad.spec.onBeginOverlap!(
        spawnActor(ctx, JumpPad, { position: { x: 8, y: 0, z: 0 } }),
        pawn,
        ctx,
      );
    launched ||= (movementOf(pawn.entity)?.velocity.y ?? 0) > 9;
  });
  env.tick(5);
  expect(launched).toBe(true);
  expect(env.pawn().position.y).toBeGreaterThan(3.5);
});
