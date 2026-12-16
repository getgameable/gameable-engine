import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { Health } from '../../../ecs';
import { prefab } from '../../../prefab';
import { spawnActor } from '../../spawn';
import { applyDamage } from '../../lifecycle';
import { GameMode, defineGameMode } from './GameMode';
import { gameState } from './data';
import { endPhase, endRound } from './rules';
import { origin } from './testHelpers';
import { bootRules, observedState } from './rulesTestHelpers';

it('runs three timed rounds and emits phase, round and match events in order', () => {
  const events: string[] = [];
  const Mode = defineGameMode('RulesThreeRounds', {
    ...GameMode.spec,
    props: {
      ...GameMode.spec.props!,
      rounds: 3,
      phases: [
        { name: 'warmup', duration: 1 / 60 },
        { name: 'round', duration: 2 / 60 },
      ],
    },
    onRoundStarted(_self, e) {
      events.push(`round:${String(e.round)}`);
    },
    onPhaseStarted(_self, e) {
      events.push(`start:${e.phase}`);
    },
    onPhaseEnded(_self, e) {
      events.push(`end:${e.phase}`);
    },
    onRoundEnded(_self, e) {
      events.push(`winner:${String(e.winner)}`);
    },
    onMatchEnded(_self, e) {
      events.push(`match:${String(e.winner)}`);
    },
  });
  const { guest, host } = bootRules({
    player: { prefab: prefab({}) },
    init(ctx) {
      spawnActor(ctx, Mode, { position: origin });
    },
  });
  for (let frame = 0; frame < 10; frame++) guest.tick(createFrameInput({ frame }));
  expect(events).toEqual([
    'round:1',
    'start:warmup',
    'end:warmup',
    'start:round',
    'end:round',
    'winner:0',
    'round:2',
    'start:warmup',
    'end:warmup',
    'start:round',
    'end:round',
    'winner:0',
    'round:3',
    'start:warmup',
    'end:warmup',
    'start:round',
    'end:round',
    'winner:0',
    'match:0',
  ]);
  expect(observedState.round).toBe(3);
  expect(observedState.phaseTimeRemaining).toBe(0);
  expect(observedState.winners).toEqual([0]);
  expect(host.log_).toEqual([]);
});

it('supports manual indefinite phases and ends early by round victories', () => {
  const { guest } = bootRules({
    player: { prefab: prefab({}) },
    init(ctx) {
      spawnActor(ctx, GameMode, {
        position: origin,
        props: {
          rounds: 3,
          roundsToWin: 2,
          phases: [{ name: 'round', duration: null }],
        },
      });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) {
          expect(gameState()?.props.phase).toBe('round');
          endPhase(ctx);
        }
        if (ctx.frame === 1) endRound(ctx, 0);
      },
    ],
  });
  for (let frame = 0; frame < 3; frame++) guest.tick(createFrameInput({ frame }));
  expect(observedState.round).toBe(2);
  expect(observedState.matchState).toBe('waitingPostMatch');
});

it('resumes the existing death respawn policy when a phase enables respawning', () => {
  const { guest, host } = bootRules({
    player: { prefab: prefab({ health: 10 }) },
    init(ctx) {
      spawnActor(ctx, GameMode, {
        position: origin,
        props: {
          respawnDelay: 0,
          phases: [
            { name: 'fight', duration: 2 / 60, respawn: false },
            { name: 'recover', duration: null, respawn: true },
          ],
        },
      });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) applyDamage(ctx, ctx.player, 10);
        if (ctx.frame === 1) expect(Health.current[ctx.player]).toBe(0);
        if (ctx.frame === 2) expect(Health.current[ctx.player]).toBe(10);
      },
    ],
  });
  for (let frame = 0; frame < 3; frame++) guest.tick(createFrameInput({ frame }));
  expect(observedState.phase).toBe('recover');
  expect(host.log_.filter((line) => line.msg.startsWith('GAMEABLE_NO_PLAYER_START:'))).toHaveLength(
    1,
  );
});
