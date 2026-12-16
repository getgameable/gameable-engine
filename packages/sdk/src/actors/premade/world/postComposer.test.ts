import { expect, it } from 'vitest';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import { createGuest } from '../../../runtime';
import { defineGame } from '../../../defineGame';
import { prefab } from '../../../prefab';
import { Transform as T } from '../../../ecs';
import type { Command } from '../../../types';
import { defineActor } from '../../registry';
import { scene } from '../../components';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { actors } from '../../query';
import { validateLevel } from '../../validateLevel';
import { runWorld } from './testHelpers';
import { PostProcessVolume } from './PostProcessVolume';
import { HeightFog } from './HeightFog';

const position = { x: 0, y: 0, z: 0 };
const posts = (commands: readonly Command[]) => commands.filter((c) => c.tag === 'set-post');

it('validates nullable setting defaults without exposing a reset prop', () => {
  const props = PostProcessVolume.spec.props;
  expect(props).not.toHaveProperty('reset');
  expect(
    validateLevel({
      format: 1,
      actors: [
        { class: 'PostProcessVolume', position: [0, 0, 0], props },
        {
          class: 'PostProcessVolume',
          position: [0, 0, 0],
          props: { tint: [0.5, 1, 2], fogColor: [1, 0, 0] },
        },
      ],
    }),
  ).toBeDefined();
});

it('sends once when entering, no command without change, and neutral reset on leaving', () => {
  const run = runWorld(
    {
      features: { vfx: true },
      player: { prefab: prefab({}), spawn: [5, 0, 0] },
      init(ctx) {
        spawnActor(ctx, PostProcessVolume, { position, props: { bloom: 0.7, contrast: 1.5 } });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) T.x[ctx.player] = 0;
          if (ctx.frame === 2) T.x[ctx.player] = 5;
        },
      ],
    },
    1,
  );
  expect(posts(run.commands)).toEqual([]);
  const entered = posts(run.guest.tick(createFrameInput({ frame: 1 })).commands);
  expect(entered).toHaveLength(1);
  expect(entered[0].val).toMatchObject({ reset: true, bloom: Math.fround(0.7), contrast: 1.5 });
  expect(posts(run.guest.tick(createFrameInput({ frame: 2 })).commands)).toEqual([]);
  const left = posts(run.guest.tick(createFrameInput({ frame: 3 })).commands);
  expect(left).toHaveLength(1);
  expect(left[0].val).toMatchObject({
    reset: true,
    bloom: 0,
    exposure: 1,
    contrast: 1,
    fogDensity: 0,
  });
  expect(posts(run.guest.tick(createFrameInput({ frame: 4 })).commands)).toEqual([]);
  expect(run.host.log_).toEqual([]);
});

it('composes partial settings in priority order, ties by spawn order, and unbound volumes everywhere', () => {
  const run = runWorld(
    {
      features: { vfx: true },
      player: { prefab: prefab({}), spawn: [50, 0, 0] },
      init(ctx) {
        spawnActor(ctx, PostProcessVolume, {
          position,
          props: { unbound: true, priority: 10, bloom: 0.8 },
        });
        spawnActor(ctx, PostProcessVolume, {
          position,
          props: {
            unbound: true,
            priority: -1,
            bloom: 0.1,
            exposure: 2,
            toneMapping: 'aces',
            tint: [0.5, 1, 2],
          },
        });
        spawnActor(ctx, PostProcessVolume, {
          position,
          props: {
            unbound: true,
            priority: 10,
            contrast: 1.2,
            bloom: null,
            toneMapping: null,
            tint: null,
          },
        });
        spawnActor(ctx, PostProcessVolume, { position, props: { bloom: 9 } });
      },
    },
    1,
  );
  expect(posts(run.commands)).toHaveLength(1);
  expect(posts(run.commands)[0].val).toMatchObject({
    reset: true,
    bloom: Math.fround(0.8),
    exposure: 2,
    contrast: Math.fround(1.2),
    toneMapping: 'aces',
    tint: { x: 0.5, y: 1, z: 2 },
  });
  expect(posts(run.guest.tick(createFrameInput({ frame: 1 })).commands)).toEqual([]);
});

it('fog alone sends fog, volumes override fog fields, and final actor destruction resets post', () => {
  const run = runWorld(
    {
      features: { vfx: true },
      init(ctx) {
        spawnActor(ctx, HeightFog, { position });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 1)
            spawnActor(ctx, PostProcessVolume, {
              position,
              props: { unbound: true, fogDensity: 0.1, fogColor: { x: 1, y: 0, z: 0 } },
            });
          if (ctx.frame === 3) {
            destroyActor(ctx, actors.ofClass(PostProcessVolume)[0]);
            destroyActor(ctx, actors.ofClass(HeightFog)[0]);
          }
        },
      ],
    },
    1,
  );
  expect(posts(run.commands)[0].val).toMatchObject({
    fogDensity: Math.fround(0.02),
    fogColor: { x: 0.5, y: Math.fround(0.55), z: Math.fround(0.6) },
  });
  expect(posts(run.guest.tick(createFrameInput({ frame: 1 })).commands)).toEqual([]);
  expect(posts(run.guest.tick(createFrameInput({ frame: 2 })).commands)[0].val).toMatchObject({
    fogDensity: Math.fround(0.1),
    fogColor: { x: 1, y: 0, z: 0 },
  });
  const removed = posts(run.guest.tick(createFrameInput({ frame: 3 })).commands);
  expect(removed.at(-1)?.val).toMatchObject({ reset: true, fogDensity: 0 });
  expect(posts(run.guest.tick(createFrameInput({ frame: 4 })).commands)).toEqual([]);
});

it('does not write post without fog or volumes, preserving game ownership', () => {
  const Marker = defineActor('PostTestMarker', { components: { root: scene() } });
  const run = runWorld(
    {
      features: { vfx: true },
      init(ctx) {
        spawnActor(ctx, Marker, { position });
        ctx.vfx.post({ bloom: 0.2 });
      },
    },
    1,
  );
  expect(posts(run.commands)).toHaveLength(1);
  expect(posts(run.commands)[0].val).toMatchObject({ reset: false, bloom: Math.fround(0.2) });
  expect(posts(run.guest.tick(createFrameInput({ frame: 1 })).commands)).toEqual([]);
});

it('skips room authorities, which have no single local view', () => {
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      features: { vfx: true, multiplayer: true },
      world: { maxEntities: 64 },
      init(ctx) {
        spawnActor(ctx, PostProcessVolume, { position, props: { unbound: true, bloom: 1 } });
        spawnActor(ctx, HeightFog, { position });
      },
    }),
  );
  guest.init(createGameConfig({ options: JSON.stringify({ net: { role: 'authority' } }) }));
  expect(posts(guest.tick(createFrameInput({ frame: 0 })).commands)).toEqual([]);
  expect(host.log_).toEqual([]);
});

it('restores the last composed state into a fresh guest and replays without redundant commands', () => {
  const make = () =>
    runWorld(
      {
        features: { vfx: true },
        player: { prefab: prefab({}) },
        init(ctx) {
          spawnActor(ctx, HeightFog, { position });
          spawnActor(ctx, PostProcessVolume, { position, props: { saturation: 0.3 } });
        },
        systems: [
          (ctx) => {
            if (ctx.frame === 2) T.x[ctx.player] = 10;
          },
        ],
      },
      1,
    );
  const first = make();
  const saved = first.guest.snapshot();
  const expected = [1, 2, 3, 4].map((frame) =>
    structuredClone(first.guest.tick(createFrameInput({ frame }))),
  );
  const second = make();
  second.guest.restore(saved);
  const actual = [1, 2, 3, 4].map((frame) =>
    structuredClone(second.guest.tick(createFrameInput({ frame }))),
  );
  expect(actual).toEqual(expected);
  expect(posts(actual[0].commands)).toEqual([]);
  expect(second.host.log_).toEqual([]);
});

it('tests bounded volume containment in local space after rotation', () => {
  const run = runWorld(
    {
      features: { vfx: true },
      player: { prefab: prefab({}), spawn: [0, 0, 2] },
      init(ctx) {
        spawnActor(ctx, PostProcessVolume, {
          position,
          yaw: 90,
          props: { halfExtents: [3, 1, 0.5], bloom: 1 },
        });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) T.x[ctx.player] = 2;
        },
      ],
    },
    1,
  );
  expect(posts(run.commands)[0].val).toMatchObject({ bloom: 1 });
  expect(posts(run.guest.tick(createFrameInput({ frame: 1 })).commands)[0].val).toMatchObject({
    reset: true,
    bloom: 0,
  });
});
