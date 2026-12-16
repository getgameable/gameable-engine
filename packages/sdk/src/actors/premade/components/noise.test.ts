import { expect, it, vi } from 'vitest';
import { createFrameInput, hashFrameOutput } from '@gameable/test-harness';
import type { GameContext } from '../../../defineGame';
import { prefab } from '../../../prefab';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { actors } from '../../query';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import type { ActorHandle } from '../../types';
import { runWorld } from '../world/testHelpers';
import { bootFramework } from '../framework/testHelpers';
import { senses } from './senses';
import { reportNoise, type NoiseInbox } from './noise';

const origin = { x: 0, y: 0, z: 0 };

it('hears through walls inside the short threshold and requires LOS inside the long threshold', () => {
  const heard: { self: ActorHandle; instigator: number; location: unknown; loudness: number }[] =
    [];
  const Guard = defineActor('NoiseThresholdGuard', {
    components: {
      root: scene(),
      ears: senses({
        interval: 0,
        onHearNoise(self, instigator, location, loudness) {
          heard.push({ self, instigator, location: { ...location }, loudness });
        },
      }),
    },
  });
  let guard: ActorHandle;
  runWorld(
    {
      init(ctx) {
        guard = spawnActor(ctx, Guard, { position: origin });
        vi.spyOn(ctx.physics, 'raycast').mockReturnValue({
          body: 99,
          entity: 999,
          distance: 1,
          point: { x: 0, y: 0, z: 1 },
          normal: { x: 0, y: 0, z: -1 },
        });
        reportNoise(ctx, { x: 0, y: 0, z: 10 }, 1, 7);
        reportNoise(ctx, { x: 0, y: 0, z: 20 }, 1, 8);
        reportNoise(ctx, { x: 0, y: 0, z: 30 }, 1, 9);
      },
      systems: [
        (ctx) => {
          if (ctx.frame !== 0) return;
          expect(heard).toEqual([
            { self: guard, instigator: 7, location: { x: 0, y: 0, z: 10 }, loudness: 1 },
          ]);
          vi.mocked(ctx.physics.raycast).mockReturnValue(null);
          reportNoise(ctx, { x: 0, y: 0, z: 20 }, 1, 8);
          reportNoise(ctx, { x: 0, y: 0, z: 30 }, 1, 9);
          reportNoise(ctx, { x: 0, y: 0, z: 40 }, 2, 10);
        },
      ],
    },
    4,
  );
  expect(heard.map((event) => event.instigator)).toEqual([7, 8, 10]);
});

it('copies locations, defaults instigator to zero, expires old events and processes each only once', () => {
  const heard: unknown[] = [];
  const Guard = defineActor('NoiseExpiryGuard', {
    components: {
      root: scene(),
      ears: senses({
        interval: 0.1,
        onHearNoise(_self, instigator, location, loudness, ctx) {
          heard.push([ctx.frame, instigator, { ...location }, loudness]);
        },
      }),
    },
  });
  runWorld(
    {
      init(ctx) {
        spawnActor(ctx, Guard, { position: origin });
        const position = { x: 0, y: 0, z: 1 };
        reportNoise(ctx, position, 1);
        position.z = 99;
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 1) reportNoise(ctx, { x: 0, y: 0, z: 2 }, 1, 2);
          if (ctx.frame === 5) reportNoise(ctx, { x: 0, y: 0, z: 3 }, 1, 3);
        },
      ],
    },
    15,
  );
  expect(heard).toEqual([
    [0, 0, { x: 0, y: 0, z: 1 }, 1],
    [6, 3, { x: 0, y: 0, z: 3 }, 1],
  ]);
});

it('reuses inbox records and allows a callback to report the next event without losing it', () => {
  const heard: number[] = [];
  let inbox: NoiseInbox;
  let firstSlot: unknown;
  const Guard = defineActor('NoiseReuseGuard', {
    components: {
      root: scene(),
      ears: senses({
        interval: 0,
        onHearNoise(_self, instigator, _location, _loudness, ctx) {
          heard.push(instigator);
          if (instigator === 1) reportNoise(ctx, origin, 1, 2);
        },
      }),
    },
  });
  runWorld(
    {
      init(ctx) {
        const guard = spawnActor(ctx, Guard, { position: origin });
        reportNoise(ctx, origin, 1, 1);
        inbox = guard.state.ears as NoiseInbox;
        firstSlot = inbox.noises[0];
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 2) {
            expect(inbox.noises).toHaveLength(1);
            expect(inbox.noises[0]).toBe(firstSlot);
          }
        },
      ],
    },
    4,
  );
  expect(heard).toEqual([1, 2]);
});

it('delivers one event to each sensor, stops on destruction, and creates no external handles', () => {
  const heard = vi.fn();
  const Guard = defineActor('NoiseDestroyGuard', {
    components: {
      root: scene(),
      a: senses({ interval: 0, onHearNoise: heard }),
      b: senses({ interval: 0, onHearNoise: heard }),
    },
  });
  let guard: ActorHandle;
  const run = runWorld(
    {
      init(ctx) {
        guard = spawnActor(ctx, Guard, { position: origin });
        reportNoise(ctx, origin, 1);
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) {
            destroyActor(ctx, guard);
            reportNoise(ctx, origin, 1);
          }
        },
      ],
    },
    3,
  );
  expect(heard).toHaveBeenCalledTimes(2);
  expect(
    run.commands.every((command) => !new Set(['play-sound', 'add-joint']).has(command.tag)),
  ).toBe(true);
});

it('ignores client reports and rejects invalid authority noise', () => {
  const heard = vi.fn();
  const Guard = defineActor('NoiseClientGuard', {
    components: { root: scene(), ears: senses({ onHearNoise: heard }) },
  });
  const run = bootFramework(
    {
      init(ctx) {
        spawnActor(ctx, Guard, { position: origin });
        reportNoise(ctx, origin, 1);
      },
    },
    'client',
  );
  run.guest.tick(createFrameInput({ frame: 0 }));
  expect(heard).not.toHaveBeenCalled();
  runWorld({
    init(ctx) {
      expect(() => {
        reportNoise(ctx, origin, -1);
      }).toThrow();
      expect(() => {
        reportNoise(ctx, { x: NaN, y: 0, z: 0 }, 1);
      }).toThrow();
    },
  });
});

it('SNAPSHOT: restores sensing phase and pending noise and reproduces callbacks and frame hashes', () => {
  const observations: unknown[] = [];
  const Guard = defineActor('NoiseReplayGuard', {
    components: {
      root: scene(),
      ears: senses({
        interval: 0.1,
        onSeePawn(self, _pawn, ctx) {
          self.state.lastSeen = ctx.frame;
        },
        onHearNoise(self, instigator, location, loudness, ctx) {
          self.state.lastHeard = [
            ctx.frame,
            instigator,
            location.x,
            location.y,
            location.z,
            loudness,
          ];
        },
      }),
    },
  });
  function boot() {
    return runWorld(
      {
        player: { prefab: prefab({}), spawn: [0, 0, 5] },
        init(ctx) {
          spawnActor(ctx, Guard, { position: origin, name: 'noise-replay' });
        },
        systems: [
          (ctx: GameContext) => {
            if (ctx.frame === 5) reportNoise(ctx, { x: 1, y: 2, z: 3 }, 2, 77);
            if (ctx.frame === 14)
              observations.push(JSON.stringify(actors.named('noise-replay')!.state));
          },
        ],
      },
      0,
    );
  }
  const first = boot();
  for (let frame = 0; frame < 6; frame++) first.guest.tick(createFrameInput({ frame }));
  const saved = first.guest.snapshot();
  const expected: number[] = [];
  for (let frame = 6; frame < 15; frame++)
    expected.push(hashFrameOutput(first.guest.tick(createFrameInput({ frame }))));
  const firstState = JSON.parse(observations[0] as string) as Record<string, unknown>;
  expect(firstState.lastHeard).toEqual([6, 77, 1, 2, 3, 2]);
  expect(firstState.lastSeen).toBe(12);
  const second = boot();
  second.guest.restore(saved);
  const actual: number[] = [];
  for (let frame = 6; frame < 15; frame++)
    actual.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
  expect(actual).toEqual(expected);
  expect(observations[1]).toBe(observations[0]);
});
