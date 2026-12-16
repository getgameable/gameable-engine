import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { prefab } from '../../../prefab';
import { spawnActor } from '../../spawn';
import { applyDamage } from '../../lifecycle';
import { GameMode } from './GameMode';
import { playerStateOf } from './data';
import { addScore } from './match';
import { sameTeam, setTeam, teamScore } from './rules';
import { origin } from './testHelpers';
import { bootRules, observedState } from './rulesTestHelpers';

it('scores players and teams and resolves score limits on the authority step', () => {
  const { guest } = bootRules({
    player: { prefab: prefab({}) },
    init(ctx) {
      spawnActor(ctx, GameMode, {
        position: origin,
        props: {
          scoreToWin: 10,
          teams: [
            { name: 'blue', maxSize: 3 },
            { name: 'red', maxSize: 3 },
          ],
          autoAssign: 'balanced',
        },
      });
    },
    systems: [
      (ctx) => {
        if (ctx.frame !== 0) return;
        addScore(ctx, 0, 4);
        addScore(ctx, 'blue', 6);
        expect(playerStateOf(0)?.props.score).toBe(4);
        expect(teamScore('blue')).toBe(10);
        expect(setTeam(ctx, 0, 'missing')).toBe(false);
      },
    ],
  });
  guest.tick(createFrameInput({ frame: 0 }));
  guest.tick(createFrameInput({ frame: 1 }));
  expect(observedState.winners).toEqual([1]);
  expect(observedState.teamScores).toEqual([0, 10, 0]);
});

it('detects last team standing and disables respawn in that phase', () => {
  const { guest } = bootRules(
    {
      player: { prefab: prefab({ health: 10 }) },
      init(ctx) {
        spawnActor(ctx, GameMode, {
          position: origin,
          props: {
            lastTeamStanding: true,
            respawnDelay: 0,
            autoAssign: 'balanced',
            teams: [
              { name: 'blue', maxSize: 3 },
              { name: 'red', maxSize: 3 },
            ],
            phases: [{ name: 'round', duration: 0, respawn: false }],
          },
        });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) applyDamage(ctx, ctx.players.get(2)!.entity, 10);
        },
      ],
    },
    'authority',
  );
  guest.tick(
    createFrameInput({
      frame: 0,
      events: [
        { tag: 'player-joined', val: { player: 1, name: 'one', data: '{}' } },
        { tag: 'player-joined', val: { player: 2, name: 'two', data: '{}' } },
      ],
    }),
  );
  guest.tick(createFrameInput({ frame: 1 }));
  expect(observedState.winners).toEqual([1]);
});

it('balances five joining players and respects team capacity and manual changes', () => {
  const { guest } = bootRules(
    {
      player: { prefab: prefab({}) },
      init(ctx) {
        spawnActor(ctx, GameMode, {
          position: origin,
          props: {
            autoAssign: 'balanced',
            teams: [
              { name: 'blue', maxSize: 3 },
              { name: 'red', maxSize: 2 },
            ],
          },
        });
      },
      systems: [
        (ctx) => {
          expect([1, 2, 3, 4, 5].map((id) => playerStateOf(id)?.props.team)).toEqual([
            1, 2, 1, 2, 1,
          ]);
          expect(sameTeam(1, 3)).toBe(true);
          expect(sameTeam(1, 2)).toBe(false);
          expect(setTeam(ctx, 1, 2)).toBe(false);
          expect(setTeam(ctx, 1, 0)).toBe(true);
          expect(sameTeam(1, 1)).toBe(false);
        },
      ],
    },
    'authority',
  );
  guest.tick(
    createFrameInput({
      frame: 0,
      events: [1, 2, 3, 4, 5].map((player) => ({
        tag: 'player-joined' as const,
        val: { player, name: String(player), data: '{}' },
      })),
    }),
  );
});

it('treats a disconnected final teammate as eliminated', () => {
  const { guest } = bootRules(
    {
      player: { prefab: prefab({ health: 10 }) },
      init(ctx) {
        spawnActor(ctx, GameMode, {
          position: origin,
          props: {
            lastTeamStanding: true,
            respawnDelay: -1,
            autoAssign: 'balanced',
            teams: [
              { name: 'blue', maxSize: 3 },
              { name: 'red', maxSize: 3 },
            ],
          },
        });
      },
    },
    'authority',
  );
  guest.tick(
    createFrameInput({
      frame: 0,
      events: [
        { tag: 'player-joined', val: { player: 1, name: 'one', data: '{}' } },
        { tag: 'player-joined', val: { player: 2, name: 'two', data: '{}' } },
      ],
    }),
  );
  guest.tick(
    createFrameInput({
      frame: 1,
      events: [{ tag: 'player-left', val: { player: 2, reason: '' } }],
    }),
  );
  expect(observedState.winners).toEqual([1]);
});
