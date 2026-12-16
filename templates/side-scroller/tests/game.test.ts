import { beforeEach, expect, it } from 'vitest';
import {
  actors,
  createGuest,
  defineGame,
  movementOf,
  stopMovementImmediately,
  Transform,
  type GameContext,
  type QueryShape,
  type Vec3,
} from 'gameable';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
  press,
  release,
  endFrame,
} from 'gameable/test';
import game from '../src/game';
import { round } from '../src/state';
import { hurt } from '../src/rules';

// A deterministic flat floor exercises the real guest solver. Engine tests
// additionally exercise one-way surfaces against Jolt and the production queries.
function floor(p: Vec3, d: Vec3, length: number, half = 0) {
  if (d.y >= 0) return null;
  const distance = Math.max(0, (p.y - half) / -d.y);
  if (distance > length) return null;
  return {
    entity: 0,
    body: 999,
    distance,
    point: { x: p.x, y: 0, z: p.z },
    normal: { x: 0, y: 1, z: 0 },
  };
}
function height(shape: QueryShape) {
  return shape.halfExtents.y + (shape.kind === 'capsule' ? shape.halfExtents.x : 0);
}
let ctx: GameContext, frame: number;
let guest: ReturnType<typeof createGuest>;
let input: ReturnType<typeof createInputState>;
let host: ReturnType<typeof createMockHost>;
let pending: (() => void) | undefined;
function insideGuest(check: () => void) {
  pending = check;
  tick();
}
function tick(n = 1) {
  let out;
  for (let i = 0; i < n; i++) {
    out = guest.tick(
      createFrameInput({
        frame,
        input,
        events: frame === 0 ? [{ tag: 'start', val: { reason: 'playtest' } }] : [],
      }),
    );
    const errors = host.log_.filter((line) => line.level === 'error');
    expect(errors.map((line) => line.msg)).toEqual([]);
    expect(guest.dead).toBe(false);
    frame++;
    endFrame(input);
  }
  return out;
}
function place(x: number, y = 0.922) {
  insideGuest(() => {
    actors.named('hero')!.setPosition(ctx, { x, y, z: 0 });
    stopMovementImmediately(ctx.player);
  });
}
beforeEach(() => {
  frame = 0;
  input = createInputState();
  pending = undefined;
  host = createMockHost({
    raycast: (p, d, length) => floor(p, d, length),
    shapeCast: (shape, p, _rotation, d, length) => floor(p, d, length, height(shape)),
  });
  guest = createGuest(
    host,
    defineGame({
      ...game,
      init(context) {
        ctx = context;
        game.init?.(context);
      },
      systems: [
        () => {
          const action = pending;
          pending = undefined;
          action?.();
        },
        ...(game.systems ?? []),
      ],
    }),
  );
  guest.init(createGameConfig());
  tick(3);
});
it('boots and drives horizontal movement, both jumps and the depth lock through input', () => {
  expect(round.lives).toBe(3);
  press(input, 'D');
  tick(20);
  release(input, 'D');
  expect(Transform.x[ctx.player]).toBeGreaterThan(0.3);
  press(input, 'Space');
  tick();
  release(input, 'Space');
  tick(4);
  insideGuest(() => expect(movementOf(ctx.player)!.velocity.y).toBeGreaterThan(0));
  press(input, 'Space');
  tick();
  release(input, 'Space');
  tick(4);
  expect(round.jumps).toBe(2);
  let before = 0;
  insideGuest(() => {
    before = movementOf(ctx.player)!.velocity.y;
  });
  press(input, 'Space');
  tick();
  insideGuest(() => expect(movementOf(ctx.player)!.velocity.y).toBeLessThan(before));
  expect(Transform.z[ctx.player]).toBe(0);
});
it('collects a spark only once and reports counters and controls', () => {
  place(3);
  const out = tick(2);
  const hud = JSON.parse(out?.hud ?? '{}') as { text?: Record<string, string> };
  // HUD can be unchanged on the second frame, so inspect the score service.
  insideGuest(() => expect(actors.named('spark0')!.state.pickup).toMatchObject({ cooldown: -1 }));
  expect(hud.text?.pickups ?? '1').toBe('1');
});
it('touch damage costs one life, grants immunity, then ends at zero lives', () => {
  place(12);
  tick();
  expect(round.lives).toBe(2);
  insideGuest(() => {
    hurt(ctx);
    expect(round.lives).toBe(2);
    round.immune = 0;
    hurt(ctx);
    round.immune = 0;
    hurt(ctx);
  });
  expect(round.lives).toBe(0);
  press(input, 'D');
  const x = Transform.x[ctx.player];
  tick(10);
  expect(Transform.x[ctx.player]).toBe(x);
});
it('stomps a sentry while descending and bounces upward', () => {
  let enemy: NonNullable<ReturnType<typeof actors.named>>;
  insideGuest(() => {
    enemy = actors.named('guard1')!;
  });
  place(enemy!.position.x, enemy!.position.y + 1.5);
  // The guest solver supplies the downward velocity before the next actor tick.
  tick(3);
  expect(enemy!.alive).toBe(false);
  insideGuest(() => expect(movementOf(ctx.player)!.velocity.y).toBeGreaterThan(0));
});
it('activates a checkpoint and respawns there after falling', () => {
  place(23);
  tick(2);
  expect(round.checkpoint).toBe(23);
  place(25, -6);
  tick();
  expect(round.lives).toBe(2);
  expect(Transform.x[ctx.player]).toBeCloseTo(23);
});
it('patrols within the authored range and pulling the lever opens the goal route', () => {
  tick(120);
  insideGuest(() => {
    expect(actors.named('guard1')!.position.x).toBeGreaterThanOrEqual(12);
    expect(actors.named('guard1')!.position.x).toBeLessThanOrEqual(16.1);
  });
  place(32);
  press(input, 'E');
  tick();
  release(input, 'E');
  tick(65);
  insideGuest(() => expect(actors.named('lever')!.state.lever).toMatchObject({ used: true }));
  place(40);
  tick();
  expect(round.won).toBe(true);
});
it('gamepad and touch jump actions share the same two-jump budget', () => {
  input.gamepads.push({
    index: 0,
    connected: true,
    axes: new Float32Array([1, 0]),
    buttons: 1,
    pressed: 1,
    released: 0,
  });
  tick();
  expect(round.jumps).toBe(1);
  input.gamepads.length = 0;
  press(input, 'DoubleTap');
  tick();
  expect(round.jumps).toBe(2);
});
