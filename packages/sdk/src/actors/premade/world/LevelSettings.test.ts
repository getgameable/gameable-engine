import { expect, it } from 'vitest';
import { createGameConfig, createFrameInput, createMockHost } from '@gameable/test-harness';
import { createGuest } from '../../../runtime';
import { defineGame } from '../../../defineGame';
import { Transform } from '../../../ecs';
import { spawnActor } from '../../spawn';
import { actors } from '../../query';
import { LevelSettings } from './LevelSettings';
import { TargetPoint } from './TargetPoint';
import { validateLevel } from '../../validateLevel';
import { runWorld } from './testHelpers';

it.each([false, true])(
  'keeps placed actors above the auto plane with no settings or default null (placed: %s)',
  (placed) => {
    runWorld({
      init(ctx) {
        if (placed) spawnActor(ctx, LevelSettings, { position: { x: 0, y: 0, z: 0 } });
        spawnActor(ctx, TargetPoint, { name: 'below', position: { x: 0, y: -1000, z: 0 } });
      },
      systems: [
        (ctx) => {
          if (ctx.frame > 0) expect(actors.named('below')?.alive).toBe(true);
        },
      ],
    });
  },
);

it('rejects a second LevelSettings placed in a level', () => {
  const guest = createGuest(
    createMockHost(),
    defineGame({
      level: {
        format: 1,
        actors: [
          { class: 'LevelSettings', position: [0, 0, 0] },
          { class: 'LevelSettings', position: [0, 0, 0] },
        ],
      },
    }),
  );
  expect(() => {
    guest.init(createGameConfig());
  }).toThrow('Only one LevelSettings actor is allowed per level');
});

it('restores the kill height from actor state and reads prop changes each step', () => {
  const guest = createGuest(
    createMockHost(),
    defineGame({
      init(ctx) {
        spawnActor(ctx, LevelSettings, {
          position: { x: 0, y: 0, z: 0 },
          props: { killHeight: -5 },
        });
        spawnActor(ctx, TargetPoint, { name: 'below', position: { x: 0, y: -6, z: 0 } });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) actors.ofClass(LevelSettings)[0].props.killHeight = false;
          else if (ctx.frame === 1) expect(Transform.y[actors.named('below')!.entity]).toBe(-6);
          else expect(actors.named('below')).toBeNull();
        },
      ],
    }),
  );
  guest.init(createGameConfig());
  const saved = guest.snapshot();
  guest.tick(createFrameInput({ frame: 0 }));
  guest.tick(createFrameInput({ frame: 1 }));
  guest.restore(saved);
  // Saved actor props restore -5; skip the disabling frame to exercise the plane.
  guest.tick(createFrameInput({ frame: 1 }));
  guest.tick(createFrameInput({ frame: 2 }));
});

it('accepts false through level validation and rejects true', () => {
  expect(() =>
    validateLevel({
      format: 1,
      actors: [{ class: 'LevelSettings', position: [0, 0, 0], props: { killHeight: false } }],
    }),
  ).not.toThrow();
  expect(() =>
    validateLevel({
      format: 1,
      actors: [{ class: 'LevelSettings', position: [0, 0, 0], props: { killHeight: true } }],
    }),
  ).toThrow('killHeight');
});
