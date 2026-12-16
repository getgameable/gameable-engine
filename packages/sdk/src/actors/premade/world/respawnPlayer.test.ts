import { expect, it } from 'vitest';
import { createGameConfig, createFrameInput, createMockHost } from '@gameable/test-harness';
import { createGuest } from '../../../runtime';
import { defineGame } from '../../../defineGame';
import { prefab } from '../../../prefab';
import { Transform as T } from '../../../ecs';
import { respawnPlayer } from './respawnPlayer';
import type { Vec3 } from '../../../types';

it.each(['skip', 'nudge', 'blocked'])('handles a start inside geometry: %s', (mode) => {
  const host = createMockHost();
  host.overlapShape = (_shape, p) =>
    mode === 'blocked' || (p.x === 0 && p.y < 1)
      ? [{ body: 1, entity: 99, point: { x: 0, y: 0, z: 0 }, depth: 0.2 }]
      : [];
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 64 },
      player: {
        prefab: prefab({ body: { kind: 'character', shape: 'capsule', dims: [0.3, 0.7] } }),
        spawn: 'playerStart',
      },
      level: {
        format: 1,
        actors: [
          { class: 'PlayerStart', name: 'wall', position: [0, 0, 0] },
          ...(mode === 'skip'
            ? [{ class: 'PlayerStart', position: [5, 0, 0] as [number, number, number] }]
            : []),
        ],
      },
      systems: [
        (ctx) => {
          expect(T.x[ctx.player]).toBe(mode === 'skip' ? 5 : 0);
          expect(T.y[ctx.player]).toBe(mode === 'nudge' ? 1 : 0);
          respawnPlayer(ctx, ctx.player);
        },
      ],
    }),
  );
  guest.init(createGameConfig());
  guest.tick(createFrameInput());
  if (mode === 'blocked')
    expect(host.log_[0].msg).toContain('GAMEABLE_SPAWN_BLOCKED: PlayerStart "wall"');
  else expect(host.log_).toEqual([]);
});

it('no PlayerStart puts the player on the ground under the origin and logs once', () => {
  const host = createMockHost();
  host.raycast = (origin: Vec3) => {
    expect(origin).toEqual({ x: 0, y: 50, z: 0 });
    return {
      body: 1,
      entity: 99,
      point: { x: 0, y: -3, z: 0 },
      normal: { x: 0, y: 1, z: 0 },
      distance: 53,
    };
  };
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 64 },
      player: {
        prefab: prefab({ body: { kind: 'character', shape: 'capsule', dims: [0.3, 0.7] } }),
        spawn: 'playerStart',
      },
      systems: [
        (ctx) => {
          expect(T.y[ctx.player]).toBeCloseTo(-2);
          respawnPlayer(ctx, ctx.player);
        },
      ],
    }),
  );
  guest.init(createGameConfig());
  guest.tick(createFrameInput());
  guest.tick(createFrameInput({ frame: 1 }));
  expect(host.log_).toEqual([
    {
      level: 'warn',
      msg: 'GAMEABLE_NO_PLAYER_START: the level has no PlayerStart; the player starts above the origin',
    },
  ]);
});

it('keeps the missing-start warning once-only across init and gameplay', () => {
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 64 },
      player: { prefab: prefab({}), spawn: [0, 0, 0] },
      init(ctx) {
        respawnPlayer(ctx, ctx.player);
      },
      systems: [
        (ctx) => {
          respawnPlayer(ctx, ctx.player);
        },
      ],
    }),
  );
  guest.init(createGameConfig());
  guest.tick(createFrameInput());
  expect(host.log_).toHaveLength(1);
  expect(host.log_[0].msg).toContain('GAMEABLE_NO_PLAYER_START');
});
