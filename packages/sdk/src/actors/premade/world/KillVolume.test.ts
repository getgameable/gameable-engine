import { expect, it } from 'vitest';
import { prefab } from '../../../prefab';
import { createFrameInput } from '@gameable/test-harness';
import { Transform as T, hasComponent } from '../../../ecs';
import { defineActor } from '../../registry';
import { scene } from '../../components';
import { spawnActor } from '../../spawn';
import { LevelSettings } from './LevelSettings';
import { TargetPoint } from './TargetPoint';
import { PlayerStart } from './PlayerStart';
import { KillVolume } from './KillVolume';
import { setRespawnPoint } from './respawnPlayer';
import { runWorld } from './testHelpers';
it('KillVolume destroys actors with killHeight and respawns a player at its checkpoint', () => {
  const reasons: string[] = [];
  const victim = defineActor('KillVictim', {
    components: { root: scene() },
    overlaps: true,
    endPlay(_a, _c, reason) {
      reasons.push(reason);
    },
  });
  const run = runWorld({
    player: { prefab: prefab({}), spawn: [0, 0, 0] },
    init(ctx) {
      spawnActor(ctx, KillVolume, { position: { x: 0, y: 0, z: 0 } });
      spawnActor(ctx, victim, { position: { x: 0, y: 0, z: 0 } });
      setRespawnPoint(ctx.player, { x: 10, y: 2, z: 0 }, 0);
    },
    systems: [
      (ctx) => {
        expect(T.x[ctx.player]).toBe(10);
      },
    ],
  });
  expect(reasons).toEqual(['killZ']);
  expect(run.host.log_).toEqual([]);
});
it('LevelSettings.killHeight handles actors without overlap opt-in every step', () => {
  const reasons: string[] = [];
  const victim = defineActor('PlaneVictim', {
    components: { root: scene() },
    endPlay(_a, _c, reason) {
      reasons.push(reason);
    },
  });
  const run = runWorld({
    level: {
      format: 1,
      actors: [{ class: 'LevelSettings', position: [0, 0, 0], props: { killHeight: -5 } }],
    },
    player: { prefab: prefab({}), spawn: 'playerStart' },
    init(ctx) {
      spawnActor(ctx, PlayerStart, { position: { x: 10, y: 2, z: 0 } });
      spawnActor(ctx, victim, { position: { x: 0, y: -6, z: 0 } });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) T.y[ctx.player] = -10;
        if (ctx.frame === 1) expect(T.y[ctx.player]).toBe(2);
      },
    ],
  });
  expect(reasons).toEqual(['killZ']);
  expect(run.host.log_).toHaveLength(1);
  expect(run.host.log_[0].msg).toContain('GAMEABLE_FELL_OUT_OF_WORLD');
});

it.each([null, false] as const)(
  'auto plane recovers falling players unless disabled (%s)',
  (killHeight) => {
    const run = runWorld({
      player: { prefab: prefab({}), spawn: 'playerStart' },
      init(ctx) {
        spawnActor(ctx, LevelSettings, { position: { x: 0, y: 0, z: 0 }, props: { killHeight } });
        spawnActor(ctx, PlayerStart, { position: { x: 0, y: 3, z: 0 } });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) T.y[ctx.player] = -101;
          else expect(T.y[ctx.player]).toBe(killHeight === false ? -101 : 3);
        },
      ],
    });
    expect(run.host.log_).toHaveLength(killHeight === false ? 0 : 1);
  },
);

it('auto plane is 50 m below the lowest placed actor and never kills a player above it', () => {
  runWorld({
    player: { prefab: prefab({}), spawn: 'playerStart' },
    init(ctx) {
      spawnActor(ctx, PlayerStart, { position: { x: 0, y: -200, z: 0 } });
      spawnActor(ctx, TargetPoint, { position: { x: 1, y: -300, z: 0 } });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) T.y[ctx.player] = -299;
        if (ctx.frame === 1) {
          expect(T.y[ctx.player]).toBe(-299);
          T.y[ctx.player] = -350;
        }
        if (ctx.frame === 2) {
          expect(T.y[ctx.player]).toBe(-350);
          T.y[ctx.player] = -351;
        }
        if (ctx.frame === 3) expect(T.y[ctx.player]).toBe(-200);
      },
    ],
  });
});

it('a NaN position respawns the player even with killHeight false and logs once', () => {
  const run = runWorld({
    player: { prefab: prefab({}), spawn: 'playerStart' },
    init(ctx) {
      spawnActor(ctx, LevelSettings, {
        position: { x: 0, y: 0, z: 0 },
        props: { killHeight: false },
      });
      spawnActor(ctx, PlayerStart, { position: { x: 4, y: 2, z: 0 } });
    },
    systems: [
      (ctx) => {
        if (ctx.frame > 0) expect(T.x[ctx.player]).toBe(4);
        T.x[ctx.player] = NaN;
      },
    ],
  });
  expect(run.host.log_).toHaveLength(1);
  expect(run.host.log_[0].msg).toContain('GAMEABLE_NONFINITE_TRANSFORM');
});

it('recomputes the auto plane and fall diagnostic when a level loads', () => {
  const run = runWorld({
    player: { prefab: prefab({}), spawn: [0, 0, 0] },
    levels: {
      high: { format: 1, actors: [{ class: 'PlayerStart', position: [0, 0, 0] }] },
      deep: { format: 1, actors: [{ class: 'PlayerStart', position: [0, -200, 0] }] },
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) T.y[ctx.player] = -60;
        if (ctx.frame === 1) {
          expect(T.y[ctx.player]).toBe(0);
          ctx.levels.load(ctx, 'deep');
          T.y[ctx.player] = -240;
        }
        if (ctx.frame === 2) {
          expect(T.y[ctx.player]).toBe(-240);
          T.y[ctx.player] = -251;
        }
        if (ctx.frame === 3) expect(T.y[ctx.player]).toBe(-200);
      },
    ],
  });
  expect(run.host.log_).toHaveLength(2);
});

it('keeps the auto plane off when nothing is placed (code-only worlds)', () => {
  const run = runWorld({
    player: { prefab: prefab({}), spawn: [0, 0, 0] },
    init(ctx) {
      setRespawnPoint(ctx.player, { x: 0, y: 1, z: 0 }, 0);
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) T.y[ctx.player] = -1000;
        if (ctx.frame > 0) expect(T.y[ctx.player]).toBe(-1000);
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});

it.each([NaN, Infinity, -Infinity])(
  'removes non-finite actors and bare entities with the plane disabled (%s)',
  (value) => {
    let actorEntity = 0;
    let bare = 0;
    const run = runWorld({
      init(ctx) {
        spawnActor(ctx, LevelSettings, {
          position: { x: 0, y: 0, z: 0 },
          props: { killHeight: false },
        });
        actorEntity = spawnActor(ctx, TargetPoint, { position: { x: 0, y: 0, z: 0 } }).entity;
        bare = ctx.spawn(prefab({}), { x: 0, y: 0, z: 0 });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) {
            T.y[actorEntity] = value;
            T.z[bare] = value;
          } else {
            expect(hasComponent(ctx.world, actorEntity, T)).toBe(false);
            expect(hasComponent(ctx.world, bare, T)).toBe(false);
          }
        },
      ],
    });
    expect(run.host.log_).toHaveLength(2);
    for (const log of run.host.log_)
      expect(log.msg).toMatch(/GAMEABLE_NONFINITE_TRANSFORM: .* was removed$/);
  },
);

it('restores the cached auto plane after visiting another level', () => {
  const run = runWorld(
    {
      player: { prefab: prefab({}), spawn: [0, 0, 0] },
      levels: {
        high: { format: 1, actors: [{ class: 'PlayerStart', position: [0, 0, 0] }] },
        deep: { format: 1, actors: [{ class: 'PlayerStart', position: [0, -200, 0] }] },
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) ctx.levels.load(ctx, 'deep');
          if (ctx.frame === 1) T.y[ctx.player] = -60;
        },
      ],
    },
    0,
  );
  const saved = run.guest.snapshot();
  run.guest.tick(createFrameInput({ frame: 0 }));
  run.guest.restore(saved);
  run.guest.tick(createFrameInput({ frame: 1 }));
  expect(run.host.log_).toHaveLength(1);
  expect(run.host.log_[0].msg).toContain('fell below -50 m');
});
