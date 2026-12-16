import { afterEach, beforeEach, expect, it } from 'vitest';
import { createGameConfig, createFrameInput } from '@gameable/test-harness';
import { spawnTileColliders } from '../../../collision/tileColliders';
import { characterTestHost } from '../../../movement/characterTestHost';
import { defineGame, type GameContext, type GameSpec } from '../../../defineGame';
import { createGuest } from '../../../runtime';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { box } from '../../components';
import type { ActorHandle } from '../../types';
import { characterMovement } from './characterMovement';
import {
  addMovementInput,
  jump,
  launchCharacter,
  movementOf,
  stopMovementImmediately,
} from './characterMovementInput';

let bridge: Awaited<ReturnType<typeof characterTestHost>>;
let serial = 0;
beforeEach(async () => {
  bridge = await characterTestHost();
});
afterEach(() => {
  bridge.world.dispose();
});
const right = { x: 1, y: 0, z: 0 },
  left = { x: -1, y: 0, z: 0 };
function boot(spec: GameSpec) {
  const guest = createGuest(bridge.host, defineGame({ ...spec, world: { maxEntities: 64 } }));
  guest.init(createGameConfig());
  let frame = 0;
  return (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      const out = guest.tick(createFrameInput({ frame: frame++ }));
      expect(
        out.commands.filter((c) => c.tag === 'set-body-transform').every((c) => !c.val.teleport),
      ).toBe(true);
      bridge.apply(out);
    }
  };
}
function setup(ctx: GameContext, positions = [0], z = 0) {
  const Floor = defineActor(`CMFloor${String(serial++)}`, {
    components: { root: box([50, 0.5, 50], { collision: 'BlockAll' }) },
  });
  spawnActor(ctx, Floor, { position: { x: 0, y: -0.5, z: 0 } });
  const Pawn = defineActor(`CMPawn${String(serial++)}`, {
    components: { root: characterMovement({ maxWalkSpeed: 6 }) },
  });
  return positions.map((x) => spawnActor(ctx, Pawn, { position: { x, y: 0.922, z } }));
}
it('walks into a real Jolt wall at 6 m/s for 2 s without penetrating over 0.02 m', () => {
  let pawn: ActorHandle;
  const tick = boot({
    init(ctx) {
      [pawn] = setup(ctx);
      const Wall = defineActor(`CMWall${String(serial++)}`, {
        components: { root: box([0.5, 3, 3], { collision: 'BlockAll' }) },
      });
      spawnActor(ctx, Wall, { position: { x: 3, y: 2, z: 0 } });
    },
    systems: [
      () => {
        addMovementInput(pawn.entity, right);
      },
    ],
  });
  for (let i = 0; i < 120; i += 1) {
    tick();
    expect(pawn!.position.x + 0.35 - 2.5).toBeLessThanOrEqual(0.02);
  }
  expect(pawn!.position.x).toBeGreaterThan(2);
  expect(pawn!.position.x).toBeLessThanOrEqual(2.151);
});
it('keeps two head-on kinematic pawns from passing through each other', () => {
  let pawns: ActorHandle[];
  const tick = boot({
    init(ctx) {
      pawns = setup(ctx, [-2, 2]);
    },
    systems: [
      () => {
        addMovementInput(pawns[0].entity, right);
        addMovementInput(pawns[1].entity, left);
      },
    ],
  });
  tick(150);
  expect(pawns![0].position.x).toBeLessThan(pawns![1].position.x);
  expect(pawns![1].position.x - pawns![0].position.x).toBeGreaterThan(0.6);
});
it('consumes input once and clamps accumulated strength to one', () => {
  let pawn: ActorHandle, current: ReturnType<typeof movementOf>;
  const tick = boot({
    init(ctx) {
      [pawn] = setup(ctx);
    },
    systems: [
      (ctx) => {
        current = movementOf(pawn.entity);
        if (ctx.frame === 20) {
          addMovementInput(pawn.entity, right, 10);
          addMovementInput(pawn.entity, right, 10);
        }
      },
    ],
  });
  tick(22);
  expect(current!.velocity.x).toBeCloseTo(20.48 / 60, 4);
  tick(30);
  expect(current!.velocity.x).toBe(0);
});
it('jumps, falls and lands on the Jolt floor', () => {
  let pawn: ActorHandle;
  const modes: string[] = [],
    heights: number[] = [];
  const tick = boot({
    init(ctx) {
      [pawn] = setup(ctx);
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 20) jump(pawn.entity);
        modes.push(movementOf(pawn.entity)!.mode);
        heights.push(pawn.position.y);
      },
    ],
  });
  tick(140);
  expect(modes.slice(0, 20)).toContain('walking');
  expect(modes).toContain('falling');
  expect(modes.at(-1)).toBe('walking');
  expect(Math.max(...heights)).toBeGreaterThan(1.6);
  expect(heights.at(-1)).toBeCloseTo(0.9215, 2);
});
it('recovers from an overlapping wall start without a runaway displacement', () => {
  let pawn: ActorHandle;
  const tick = boot({
    init(ctx) {
      [pawn] = setup(ctx);
      const Wall = defineActor(`CMOverlap${String(serial++)}`, {
        components: { root: box([0.5, 3, 3], { collision: 'BlockAll' }) },
      });
      spawnActor(ctx, Wall, { position: { x: 0.75, y: 2, z: 0 } });
    },
  });
  tick(60);
  expect(pawn!.position.x).toBeLessThan(-0.099);
  expect(pawn!.position.x).toBeGreaterThan(-0.2);
  expect(pawn!.position.y).toBeGreaterThan(0.9);
});
it('launches with override names mapped to Y-up, then stops immediately', () => {
  let pawn: ActorHandle, current: ReturnType<typeof movementOf>;
  const tick = boot({
    init(ctx) {
      [pawn] = setup(ctx);
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 2) {
          launchCharacter(pawn.entity, { x: 2, y: 6, z: 3 }, true, true);
          launchCharacter(pawn.entity, { x: 1, y: 2, z: 1 }, false, false);
          current = movementOf(pawn.entity);
          expect(current!.velocity).toMatchObject({ x: 3, y: 8, z: 4 });
          expect(current!.isFalling).toBe(true);
          stopMovementImmediately(pawn.entity);
          expect(current!.velocity).toMatchObject({ x: 0, y: 0, z: 0 });
        }
      },
    ],
  });
  tick(4);
});
it('escapes a 0.15 m penetration into a 10 m wall along its normal within three ticks', () => {
  let pawn: ActorHandle;
  const tick = boot({
    init(ctx) {
      [pawn] = setup(ctx, [0], 3);
      const Wall = defineActor(`CMLongWall${String(serial++)}`, {
        components: { root: box([0.5, 3, 5], { collision: 'BlockAll' }) },
      });
      spawnActor(ctx, Wall, { position: { x: 0.7, y: 2, z: 0 } });
    },
  });
  tick(3);
  expect(pawn!.position.x).toBeLessThanOrEqual(-0.15);
  expect(pawn!.position.x).toBeGreaterThan(-0.2);
  expect(pawn!.position.z).toBeCloseTo(3, 5);
  expect(pawn!.position.y).toBeGreaterThan(0.9);
});

it('stops at a real spawnTileColliders wall row', () => {
  let pawn: ActorHandle;
  const tick = boot({
    init(ctx) {
      [pawn] = setup(ctx);
      spawnTileColliders(
        ctx,
        [-1, 0, 1].map((z) => ({ x: 3, z, height: 2 })),
        {
          collision: 'BlockAll',
        },
      );
    },
    systems: [
      () => {
        addMovementInput(pawn.entity, right);
      },
    ],
  });
  tick(120);
  expect(pawn!.position.x).toBeGreaterThan(2.5);
  expect(pawn!.position.x).toBeLessThanOrEqual(2.651);
});
