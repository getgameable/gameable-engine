import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { prefab } from '../../../prefab';
import { spawnActor } from '../../spawn';
import { GameMode } from './GameMode';
import { gameState, playerStateOf } from './data';
import { addScore } from './match';
import { endRound } from './rules';
import { origin } from './testHelpers';
import { bootRules, observedState, observedData } from './rulesTestHelpers';

for (const tieBreak of ['draw', 'suddenDeath'] as const) {
  it(`handles time-up ties with ${tieBreak}`, () => {
    const { guest } = bootRules({
      player: { prefab: prefab({}) },
      init(ctx) {
        spawnActor(ctx, GameMode, {
          position: origin,
          props: {
            tieBreak,
            autoAssign: 'balanced',
            teams: [
              { name: 'blue', maxSize: 2 },
              { name: 'red', maxSize: 2 },
            ],
            phases: [{ name: 'round', duration: 1 / 60 }],
          },
        });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 2) addScore(ctx, 'red', 1);
        },
      ],
    });
    guest.tick(createFrameInput({ frame: 0 }));
    guest.tick(createFrameInput({ frame: 1 }));
    if (tieBreak === 'draw') {
      expect(observedState.matchState).toBe('waitingPostMatch');
      expect(observedState.winners).toEqual([]);
    } else {
      expect(observedState.matchState).toBe('inProgress');
      expect(observedData.suddenDeath).toBe(true);
      guest.tick(createFrameInput({ frame: 2 }));
      guest.tick(createFrameInput({ frame: 3 }));
      expect(observedState.winners).toEqual([2]);
    }
  });
}

it('awards the round to the highest team score on time-up', () => {
  const { guest } = bootRules({
    player: { prefab: prefab({}) },
    init(ctx) {
      spawnActor(ctx, GameMode, {
        position: origin,
        props: {
          teams: [
            { name: 'blue', maxSize: 2 },
            { name: 'red', maxSize: 2 },
          ],
          phases: [{ name: 'round', duration: 2 / 60 }],
        },
      });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) addScore(ctx, 'red', 5);
      },
    ],
  });
  for (let frame = 0; frame < 3; frame++) guest.tick(createFrameInput({ frame }));
  expect(observedState.winners).toEqual([2]);
});

it('uses points gained this round for score limits while preserving cumulative player points', () => {
  const { guest } = bootRules({
    player: { prefab: prefab({}) },
    init(ctx) {
      spawnActor(ctx, GameMode, {
        position: origin,
        props: {
          rounds: 3,
          scoreToWin: 5,
          phases: [{ name: 'round', duration: 0 }],
        },
      });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0 || ctx.frame === 2 || ctx.frame === 4) addScore(ctx, 0, 5);
        if (ctx.frame === 2) expect(gameState()?.props.round).toBe(2);
        if (ctx.frame === 5) expect(playerStateOf(0)?.props.score).toBe(15);
      },
    ],
  });
  for (let frame = 0; frame < 6; frame++) guest.tick(createFrameInput({ frame }));
  expect(observedState.round).toBe(3);
  expect(observedState.winners).toEqual([0]);
});

it('keeps matchTime as a whole-match limit with multiple rounds configured', () => {
  const { guest } = bootRules({
    player: { prefab: prefab({}) },
    init(ctx) {
      spawnActor(ctx, GameMode, {
        position: origin,
        props: {
          rounds: 3,
          matchTime: 2 / 60,
          phases: [{ name: 'round', duration: 0 }],
        },
      });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) addScore(ctx, 0, 5);
      },
    ],
  });
  for (let frame = 0; frame < 3; frame++) guest.tick(createFrameInput({ frame }));
  expect(observedState.round).toBe(1);
  expect(observedState.matchState).toBe('waitingPostMatch');
  expect(observedState.winners).toEqual([0]);
});

it('adds a deciding round when the scheduled rounds finish tied in sudden death', () => {
  const { guest } = bootRules({
    player: { prefab: prefab({}) },
    init(ctx) {
      spawnActor(ctx, GameMode, {
        position: origin,
        props: {
          rounds: 2,
          tieBreak: 'suddenDeath',
          teams: [
            { name: 'blue', maxSize: 2 },
            { name: 'red', maxSize: 2 },
          ],
          phases: [{ name: 'round', duration: 0 }],
        },
      });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) endRound(ctx, 1);
        if (ctx.frame === 1) endRound(ctx, 2);
        if (ctx.frame === 2) endRound(ctx, 2);
      },
    ],
  });
  for (let frame = 0; frame < 3; frame++) guest.tick(createFrameInput({ frame }));
  expect(observedState.round).toBe(3);
  expect(observedState.winners).toEqual([2]);
});
