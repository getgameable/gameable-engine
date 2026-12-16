import { expect, it, vi } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { prefab } from '../../../prefab';
import { scene, box } from '../../components';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { possess } from '../../framework/possession';
import type { ActorHandle } from '../../types';
import { runWorld } from '../world/testHelpers';
import { bootFramework } from '../framework/testHelpers';
import { senses, canSee } from './senses';

const origin = { x: 0, y: 0, z: 0 };
const Pawn = defineActor('SensingTestPawn', { components: { root: scene() } });

it('sees the front pawn, rejects radius/angle/behind/walls, and excludes owned component bodies', () => {
  const Guard = defineActor('SensingGeometryGuard', {
    components: { root: scene(), eyes: senses() },
  });
  const Wall = defineActor('SensingGeometryWall', {
    components: { root: box([1, 1, 0.2]) },
  });
  runWorld({
    init(ctx) {
      const guard = spawnActor(ctx, Guard, { position: origin });
      const pawn = spawnActor(ctx, Pawn, { position: { x: 0, y: 0, z: 10 } });
      expect(canSee(ctx, guard, pawn.entity)).toBe(true);
      for (const position of [
        { x: 0, y: 0, z: -1 },
        { x: 10, y: 0, z: 1 },
        { x: 0, y: 0, z: 16 },
      ]) {
        pawn.setPosition(ctx, position);
        expect(canSee(ctx, guard, pawn.entity)).toBe(false);
      }
      pawn.setPosition(ctx, { x: 0, y: 0, z: 10 });
      const wall = spawnActor(ctx, Wall, { position: { x: 0, y: 0, z: 5 } });
      const hit = {
        body: 99,
        entity: wall.entity,
        distance: 5,
        point: { x: 0, y: 0, z: 5 },
        normal: { x: 0, y: 0, z: -1 },
      };
      const ray = vi.spyOn(ctx.physics, 'raycast').mockReturnValue(hit);
      expect(canSee(ctx, guard, pawn.entity)).toBe(false);
      expect(ray).toHaveBeenLastCalledWith(
        origin,
        { x: 0, y: 0, z: 1 },
        10,
        undefined,
        guard.entity,
      );
      ray
        .mockReturnValueOnce({ ...hit, entity: guard.component('eyes'), distance: 1 })
        .mockReturnValueOnce(null);
      expect(canSee(ctx, guard, pawn.entity)).toBe(true);
      expect(ray.mock.calls.at(-1)?.[4]).toBe(guard.component('eyes'));
      const MovingBody = defineActor('SensingMovingBody', {
        components: { root: box([1, 1, 0.2], { body: 'kinematic' }) },
      });
      const moving = spawnActor(ctx, MovingBody, { position: { x: 0, y: 0, z: 3 } });
      ray
        .mockReturnValueOnce({ ...hit, entity: moving.entity, distance: 3 })
        .mockReturnValueOnce(null);
      expect(canSee(ctx, guard, pawn.entity)).toBe(true);
      ray.mockReturnValueOnce({ ...hit, entity: pawn.entity });
      expect(canSee(ctx, guard, pawn.entity)).toBe(true);
      expect(canSee(ctx, guard, guard.entity)).toBe(false);
      expect(canSee(ctx, guard, 0)).toBe(false);
      destroyActor(ctx, pawn);
      expect(canSee(ctx, guard, pawn.entity)).toBe(false);
    },
  });
});

it('uses the attached sensor origin and full orientation', () => {
  const Guard = defineActor('SensingOffsetGuard', {
    components: {
      root: scene(),
      eyes: senses({
        offset: [0, 2, 0],
        rotation: { x: 0, y: 1, z: 0, w: 0 },
        peripheralAngle: 5,
      }),
    },
  });
  runWorld({
    init(ctx) {
      const guard = spawnActor(ctx, Guard, { position: origin });
      const pawn = spawnActor(ctx, Pawn, { position: { x: 0, y: 2, z: -5 } });
      expect(canSee(ctx, guard, pawn.entity, 'eyes')).toBe(true);
      pawn.setPosition(ctx, { x: 0, y: 0, z: 5 });
      expect(canSee(ctx, guard, pawn.entity, 'eyes')).toBe(false);
    },
  });
});

it('throttles to one callback per interval, keeps sensing with replaced actor hooks, and stops on destroy', () => {
  const frames: number[] = [];
  let guard: ActorHandle;
  const Base = defineActor('SensingIntervalBase', {
    components: {
      root: scene(),
      eyes: senses({
        interval: 0.1,
        onSeePawn(self, pawn, ctx) {
          expect(self).toBe(guard);
          expect(pawn).toBe(ctx.player);
          frames.push(ctx.frame);
        },
      }),
    },
  });
  const Derived = defineActor('SensingIntervalDerived', {
    ...Base.spec,
    beginPlay() {},
    tick() {},
  });
  runWorld(
    {
      player: { prefab: prefab({}), spawn: [0, 0, 5] },
      init(ctx) {
        guard = spawnActor(ctx, Derived, { position: origin });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 13) destroyActor(ctx, guard);
        },
      ],
    },
    25,
  );
  expect(frames).toEqual([0, 6, 12]);
});

it('staggering is deterministic in spawn order', () => {
  const seen: [number, number][] = [];
  const Guard = defineActor('SensingStaggerGuard', {
    components: {
      root: scene(),
      eyes: senses({
        interval: 0.1,
        onSeePawn(self, _pawn, ctx) {
          seen.push([self.entity, ctx.frame]);
        },
      }),
    },
  });
  let a = 0,
    b = 0;
  runWorld(
    {
      player: { prefab: prefab({}), spawn: [0, 0, 5] },
      init(ctx) {
        a = spawnActor(ctx, Guard, { position: origin }).entity;
        b = spawnActor(ctx, Guard, { position: origin }).entity;
      },
    },
    9,
  );
  expect(seen).toEqual([
    [a, 0],
    [b, 1],
    [a, 6],
    [b, 7],
  ]);
});

it('senses room players once each and adds only possessed nonplayers when opted in', () => {
  for (const onlySensePlayers of [true, false]) {
    const seen: number[] = [];
    const Guard = defineActor(`SensingCandidates${String(onlySensePlayers)}`, {
      components: {
        root: scene(),
        eyes: senses({
          interval: 0,
          onlySensePlayers,
          onSeePawn(_self, pawn) {
            seen.push(pawn);
          },
        }),
      },
    });
    let aiPawn = 0,
      idlePawn = 0;
    const run = bootFramework(
      {
        player: { prefab: prefab({}), spawn: [0, 0, 5] },
        init(ctx) {
          spawnActor(ctx, Guard, { position: origin });
          aiPawn = spawnActor(ctx, Pawn, { position: { x: 0, y: 0, z: 3 } }).entity;
          idlePawn = spawnActor(ctx, Pawn, { position: { x: 0, y: 0, z: 4 } }).entity;
          possess(ctx, spawnActor(ctx, Pawn, { position: origin }), aiPawn);
        },
      },
      'authority',
    );
    run.guest.tick(
      createFrameInput({
        frame: 0,
        events: [
          { tag: 'player-joined', val: { player: 1, name: 'one', data: '{}' } },
          { tag: 'player-joined', val: { player: 2, name: 'two', data: '{}' } },
        ],
      }),
    );
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toHaveLength(onlySensePlayers ? 2 : 3);
    expect(seen.includes(aiPawn)).toBe(!onlySensePlayers);
    expect(seen).not.toContain(idlePawn);
  }
});

it('does not run sensing hooks on a client', () => {
  const onSeePawn = vi.fn();
  const Guard = defineActor('SensingClientGuard', {
    components: { root: scene(), eyes: senses({ interval: 0, onSeePawn }) },
  });
  const run = bootFramework(
    {
      player: { prefab: prefab({}), spawn: [0, 0, 5] },
      init(ctx) {
        spawnActor(ctx, Guard, { position: origin });
      },
    },
    'client',
  );
  run.guest.tick(createFrameInput({ frame: 0 }));
  expect(onSeePawn).not.toHaveBeenCalled();
});

it('validates finite nonnegative tuning and a half-angle no larger than 180', () => {
  for (const opts of [
    { interval: -1 },
    { sightRadius: Infinity },
    { hearingThreshold: NaN },
    { losHearingThreshold: -1 },
    { peripheralAngle: 181 },
  ])
    expect(() => senses(opts)).toThrow();
});

it('rounds non-integral intervals upward so updates are never closer than interval', () => {
  const frames: number[] = [];
  const Guard = defineActor('SensingFractionalGuard', {
    components: {
      root: scene(),
      eyes: senses({
        interval: 0.025,
        onSeePawn(_self, _pawn, ctx) {
          frames.push(ctx.frame);
        },
      }),
    },
  });
  runWorld(
    {
      player: { prefab: prefab({}), spawn: [0, 0, 5] },
      init(ctx) {
        spawnActor(ctx, Guard, { position: origin });
      },
    },
    10,
  );
  expect(frames).toEqual([0, 2, 4, 6, 8]);
});
