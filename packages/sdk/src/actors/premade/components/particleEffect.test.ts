import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { defineActor } from '../../registry';
import { scene } from '../../components';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { actors } from '../../query';
import { runWorld } from '../world/testHelpers';
import { ParticleEffect } from '../scene/ParticleEffect';
import {
  activateEffect,
  deactivateEffect,
  particleEffect,
  spawnEmitterAtLocation,
} from './particleEffect';
import type { ActorHandle } from '../../types';
import type { Command } from '../../../types';

const position = { x: 2, y: 3, z: 4 };

it('starts on the first step attached to the component, and deactivation/destroy release exactly once', () => {
  const Torch = defineActor('ParticleEffectTestTorch', {
    components: { root: scene(), flame: particleEffect('fire', { offset: [0, 1, 0] }) },
  });
  let torch: ActorHandle;
  let flameEntity = 0;
  let rootEntity = 0;
  const run = runWorld(
    {
      features: { vfx: true },
      init(ctx) {
        torch = spawnActor(ctx, Torch, { position });
        flameEntity = torch.component('flame');
        rootEntity = torch.entity;
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 1) {
            deactivateEffect(ctx, torch);
            deactivateEffect(ctx, torch);
          }
          if (ctx.frame === 2) {
            activateEffect(ctx, torch);
            activateEffect(ctx, torch);
          }
          if (ctx.frame === 3) {
            destroyActor(ctx, torch);
            destroyActor(ctx, torch);
          }
        },
      ],
    },
    1,
  );
  const first = run.commands.filter((c) => c.tag === 'effect');
  expect(first).toHaveLength(1);
  expect(first[0].val).toMatchObject({
    action: 'play',
    entity: flameEntity,
    preset: 'fire',
    scale: 1,
  });
  expect(flameEntity).not.toBe(rootEntity);
  const commands: Command[] = [];
  for (let frame = 1; frame <= 4; frame++)
    commands.push(...structuredClone(run.guest.tick(createFrameInput({ frame })).commands));
  const effects = commands.filter((c) => c.tag === 'effect');
  expect(effects.map((c) => c.val.action)).toEqual(['stop', 'play', 'stop']);
  expect(effects[0].val.effect).toBe(first[0].val.effect);
  expect(effects[2].val.effect).toBe(effects[1].val.effect);
  expect(run.host.log_).toEqual([]);
});

it('bursts at a world position without a persistent handle and honors ParticleEffect props', () => {
  const run = runWorld(
    {
      features: { vfx: true },
      init(ctx) {
        spawnEmitterAtLocation(ctx, 'explosion', position, { tint: [2, 1, 0], intensity: 3 });
        spawnActor(ctx, ParticleEffect, {
          position,
          props: { preset: 'smoke', scale: 4, tint: [0.2, 0.4, 0.6] },
        });
        spawnActor(ctx, ParticleEffect, { position, props: { autoActivate: false } });
      },
    },
    1,
  );
  const effects = run.commands.filter((c) => c.tag === 'effect');
  expect(effects).toHaveLength(2);
  expect(effects[0].val).toMatchObject({
    effect: 0,
    preset: 'explosion',
    position,
    intensity: 3,
    tint: { x: 2, y: 1, z: 0 },
  });
  expect(effects[1].val).toMatchObject({
    preset: 'smoke',
    scale: 4,
    tint: { x: Math.fround(0.2), y: Math.fround(0.4), z: Math.fround(0.6) },
  });
});

it('restores emitter handles into a fresh guest without restarting; destruction stops the saved handle', () => {
  const make = () =>
    runWorld(
      {
        features: { vfx: true },
        init(ctx) {
          spawnActor(ctx, ParticleEffect, { position });
        },
        systems: [
          (ctx) => {
            if (ctx.frame === 2) destroyActor(ctx, actors.ofClass(ParticleEffect)[0]);
          },
        ],
      },
      1,
    );
  const first = make();
  const saved = first.guest.snapshot();
  const expected = [1, 2, 3].map((frame) =>
    structuredClone(first.guest.tick(createFrameInput({ frame }))),
  );
  const second = make();
  second.guest.restore(saved);
  const actual = [1, 2, 3].map((frame) =>
    structuredClone(second.guest.tick(createFrameInput({ frame }))),
  );
  expect(actual).toEqual(expected);
  expect(actual[0].commands.filter((c) => c.tag === 'effect')).toEqual([]);
  expect(second.host.log_).toEqual([]);
});

it('keeps component stepping and cleanup when derived actor hooks replace the base hooks', () => {
  const Derived = defineActor('DerivedParticleEffectTest', {
    ...ParticleEffect.spec,
    tick() {},
    endPlay() {},
  });
  const run = runWorld(
    {
      features: { vfx: true },
      init(ctx) {
        spawnActor(ctx, Derived, { position });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 1) destroyActor(ctx, actors.ofClass(Derived)[0]);
        },
      ],
    },
    1,
  );
  const play = run.commands.find((c) => c.tag === 'effect');
  expect(play?.val).toMatchObject({ action: 'play' });
  const effects = run.guest
    .tick(createFrameInput({ frame: 1 }))
    .commands.filter((c) => c.tag === 'effect');
  expect(effects).toHaveLength(1);
  expect(effects[0].val).toMatchObject({
    action: 'stop',
    effect: play?.tag === 'effect' ? play.val.effect : -1,
  });
});
