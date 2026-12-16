import { expect, it } from 'vitest';
import { prefab } from '../../../prefab';
import { createGuest } from '../../../runtime';
import { defineGame } from '../../../defineGame';
import { createMockHost, createGameConfig, simulate } from '@gameable/test-harness';
import { Velocity, Player, hasComponent, Transform as T } from '../../../ecs';
import { spawnActor } from '../../spawn';
import { PlayerStart } from './PlayerStart';
import { choosePlayerStart, respawnPlayer, setRespawnPoint } from './respawnPlayer';
import { runWorld } from './testHelpers';
it('PlayerStart placed in init supplies solo position and yaw', () => {
  const run = runWorld({
    player: { prefab: prefab({}), spawn: 'playerStart' },
    init(ctx) {
      expect(ctx.player).toBe(0);
      spawnActor(ctx, PlayerStart, { position: { x: 3, y: 2, z: 4 }, yaw: 90 });
    },
    systems: [
      (ctx) => {
        expect(T.x[ctx.player]).toBe(3);
        expect(T.y[ctx.player]).toBe(2);
        expect(T.qy[ctx.player]).toBeCloseTo(Math.SQRT1_2);
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});
it('prefers matching tags, explicit seats, then seat modulo candidates', () => {
  const run = runWorld({
    init(ctx) {
      const a = spawnActor(ctx, PlayerStart, {
        position: { x: 0, y: 0, z: 0 },
        props: { tag: 'red' },
      });
      const b = spawnActor(ctx, PlayerStart, {
        position: { x: 4, y: 0, z: 0 },
        props: { tag: 'blue', seat: 2 },
      });
      expect(choosePlayerStart(ctx, 2)).toBe(b);
      expect(choosePlayerStart(ctx, 1, 'red')).toBe(a);
      expect(choosePlayerStart(ctx, 1, 'missing')).toBe(b);
    },
  });
  expect(run.host.log_).toEqual([]);
});
it('skips another player, falls back when full, honours checkpoints and explicit tags', () => {
  const hero = prefab({});
  const run = runWorld({
    player: { prefab: hero, spawn: { playerStart: 'red' } },
    init(ctx) {
      spawnActor(ctx, PlayerStart, { position: { x: 0, y: 0, z: 0 }, props: { tag: 'red' } });
      spawnActor(ctx, PlayerStart, {
        position: { x: 5, y: 0, z: 0 },
        props: { tag: 'red' },
        yaw: 180,
      });
    },
    systems: [
      (ctx) => {
        if (ctx.frame !== 0) return;
        expect(choosePlayerStart(ctx, 0)?.position.x).toBe(5);
        setRespawnPoint(ctx.player, { x: 8, y: 2, z: 9 }, Math.PI / 2);
        respawnPlayer(ctx, ctx.player);
        expect(T.x[ctx.player]).toBe(8);
        expect(T.qy[ctx.player]).toBeCloseTo(Math.SQRT1_2);
        respawnPlayer(ctx, ctx.player, { tag: 'red' });
        expect(T.x[ctx.player]).toBe(0);
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});
it('falls back to origin when no PlayerStarts exist and keeps legacy spawn available during init', () => {
  const run = runWorld({
    player: { prefab: prefab({}), spawn: 'playerStart' },
    systems: [
      (ctx) => {
        expect(T.x[ctx.player]).toBe(0);
      },
    ],
  });
  expect(run.host.log_).toHaveLength(1);
  expect(run.host.log_[0].level).toBe('warn');
  expect(run.host.log_[0].msg).toContain('GAMEABLE_NO_PLAYER_START');
  runWorld({
    player: { prefab: prefab({}), spawn: [2, 0, 0] },
    init(ctx) {
      expect(T.x[ctx.player]).toBe(2);
    },
  });
});
it('same-frame room joins avoid occupied starts and keep each seat facing', () => {
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 64 },
      player: { prefab: prefab({}), spawn: 'playerStart' },
      init(ctx) {
        spawnActor(ctx, PlayerStart, { position: { x: 0, y: 0, z: 0 }, yaw: 90 });
        spawnActor(ctx, PlayerStart, { position: { x: 5, y: 0, z: 0 }, yaw: 180 });
      },
      systems: [
        (ctx) => {
          if (ctx.frame !== 0) return;
          const first = ctx.players.get(1)!;
          const second = ctx.players.get(2)!;
          expect(T.x[first.entity]).toBe(5);
          expect(T.x[second.entity]).toBe(0);
          expect(first.camera.look.yaw).toBeCloseTo(Math.PI);
          expect(second.camera.look.yaw).toBeCloseTo(Math.PI / 2);
          // Every start is occupied: deterministic fallback is still available.
          expect(choosePlayerStart(ctx, 0)?.position.x).toBe(0);
          respawnPlayer(ctx, first.entity);
          expect(T.x[first.entity]).toBe(5);
          expect(first.spawn).toBe(2);
        },
      ],
    }),
  );
  guest.init(
    createGameConfig({ options: JSON.stringify({ net: { role: 'authority', maxPlayers: 2 } }) }),
  );
  simulate(guest, {
    frames: 2,
    script: (frame) =>
      frame === 0
        ? {
            events: [
              { tag: 'player-joined', val: { player: 1, name: 'one', data: '{}' } },
              { tag: 'player-joined', val: { player: 2, name: 'two', data: '{}' } },
            ],
          }
        : {},
  });
  expect(host.log_).toEqual([]);
});
it('body respawns clear velocity and send the selected yaw to the host', () => {
  const run = runWorld({
    player: { prefab: prefab({ body: { kind: 'character', shape: 'capsule' } }) },
    init(ctx) {
      spawnActor(ctx, PlayerStart, { position: { x: 4, y: 2, z: 0 }, yaw: 90 });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) {
          Velocity.y[ctx.player] = -12;
          respawnPlayer(ctx, ctx.player);
          expect(Velocity.y[ctx.player]).toBe(0);
        }
      },
    ],
  });
  const teleport = run.commands.find((c) => c.tag === 'set-body-transform');
  expect(teleport?.val).toMatchObject({ position: { x: 4, y: 2, z: 0 }, teleport: true });
  if (teleport?.tag === 'set-body-transform')
    expect(teleport.val.rotation.y).toBeCloseTo(Math.SQRT1_2);
  expect(run.host.log_).toEqual([]);
});

it('adds Player only for marker spawns and preserves ordinary prefab membership', () => {
  for (const spawn of [undefined, [1, 2, 3], 'playerStart'] as const) {
    const run = runWorld({
      player: { prefab: prefab({}), spawn },
      systems: [
        (ctx) => {
          expect(hasComponent(ctx.world, ctx.player, Player)).toBe(spawn === 'playerStart');
        },
      ],
    });
    expect(run.host.log_).toHaveLength(spawn === 'playerStart' ? 1 : 0);
  }
});
