import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { prefab } from '../../../prefab';
import { Health, Transform } from '../../../ecs';
import { spawnActor } from '../../spawn';
import { applyDamage } from '../../lifecycle';
import { defineActor } from '../../registry';
import { scene } from '../../components';
import type { ActorHandle } from '../../types';
import { possess } from '../../framework/possession';
import { GameMode, defineGameMode } from './GameMode';
import { gameState, matchState, playerControllerOf, playerStateOf } from './data';
import { addScore, restartPlayer, startMatch } from './match';
import { PlayerStart } from '../world/PlayerStart';
import { runWorld } from '../world/testHelpers';
import { bootFramework, origin } from './testHelpers';

it('counts each body death once, attributes controller kills, ends on score and shares ties', () => {
  let deaths = 0;
  const Mode = defineGameMode('KillFrameworkTest', {
    ...GameMode.spec,
    props: { ...GameMode.spec.props!, killScore: 4, scoreToWin: 4, respawnDelay: -1 },
    onPlayerDied(_self, victim, killer) {
      deaths++;
      expect(victim).toBe(playerControllerOf(2));
      expect(killer).toBe(playerControllerOf(1));
    },
  });
  const { guest, host } = bootFramework(
    {
      player: { prefab: prefab({ health: 10 }) },
      init(ctx) {
        spawnActor(ctx, Mode, { position: origin });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) {
            addScore(ctx, 2, 4);
            applyDamage(ctx, ctx.players.get(2)!.entity, 10, {
              instigator: playerControllerOf(1)!,
            });
          } else {
            expect(matchState()).toBe('waitingPostMatch');
            expect(playerStateOf(1)?.props).toMatchObject({ kills: 1, score: 4, deaths: 0 });
            expect(playerStateOf(2)?.props).toMatchObject({ kills: 0, score: 4, deaths: 1 });
            expect(gameState()?.props.winners).toEqual([1, 2]);
          }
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
  for (let frame = 1; frame < 5; frame++) guest.tick(createFrameInput({ frame }));
  expect(deaths).toBe(1);
  expect(host.log_).toEqual([]);
});

it('resolves an instigator pawn to its seated controller', () => {
  const Pawn = defineActor('FrameworkAttackerPawn', { components: { root: scene() }, health: 10 });
  let attacker: ActorHandle;
  let credited = false;
  const Mode = defineGameMode('PawnKillerFrameworkTest', {
    ...GameMode.spec,
    onPlayerDied(_self, _victim, killer) {
      credited = killer === playerControllerOf(1);
    },
  });
  const { guest, host } = bootFramework(
    {
      player: { prefab: prefab({ health: 10 }) },
      init(ctx) {
        attacker = spawnActor(ctx, Pawn, { position: origin });
        spawnActor(ctx, Mode, { position: origin });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) {
            possess(ctx, playerControllerOf(1)!, attacker);
            applyDamage(ctx, ctx.players.get(2)!.entity, 10, { instigator: attacker });
          }
          if (ctx.frame === 1) expect(playerStateOf(1)?.props.kills).toBe(1);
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
  expect(credited).toBe(true);
  expect(host.log_).toEqual([]);
});

it('respawns at the selected start after the delay, restores health and counts later deaths again', () => {
  let deaths = 0;
  const Mode = defineGameMode('RespawnFrameworkTest', {
    ...GameMode.spec,
    props: { ...GameMode.spec.props!, respawnDelay: 2 / 60 },
    onPlayerDied(_self, _victim, killer) {
      deaths++;
      expect(killer).toBeNull();
    },
  });
  const run = runWorld(
    {
      player: { prefab: prefab({ health: 20 }), spawn: [9, 0, 0] },
      init(ctx) {
        spawnActor(ctx, PlayerStart, { position: { x: 3, y: 0, z: 0 } });
        spawnActor(ctx, Mode, { position: origin });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0 || ctx.frame === 3)
            applyDamage(ctx, ctx.player, 20, { instigator: playerControllerOf(0)! });
          if (ctx.frame === 2) expect(Health.current[ctx.player]).toBe(0);
          if (ctx.frame === 3) {
            expect(Transform.x[ctx.player]).toBe(3);
            expect(playerStateOf(0)?.props).toMatchObject({ deaths: 1, kills: 0, score: 0 });
          }
          if (ctx.frame === 6) {
            expect(Health.current[ctx.player]).toBe(20);
            expect(playerStateOf(0)?.props.deaths).toBe(2);
          }
        },
      ],
    },
    7,
  );
  expect(deaths).toBe(2);
  expect(run.host.log_).toEqual([]);
});

it('ignores deaths while waiting, supports immediate or disabled respawn and manual restart', () => {
  for (const delay of [-1, 0]) {
    const run = runWorld({
      player: { prefab: prefab({ health: 10 }) },
      init(ctx) {
        spawnActor(ctx, GameMode, {
          position: origin,
          props: { minPlayers: 2, respawnDelay: delay },
        });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) applyDamage(ctx, ctx.player, 10);
          if (ctx.frame === 1) {
            expect(playerStateOf(0)?.props.deaths).toBe(0);
            startMatch(ctx);
          }
          if (ctx.frame === 2) {
            expect(playerStateOf(0)?.props.deaths).toBe(1);
            expect(Health.current[ctx.player]).toBe(delay < 0 ? 0 : 10);
            restartPlayer(ctx, 0);
            expect(Health.current[ctx.player]).toBe(10);
          }
        },
      ],
    });
    expect(
      run.host.log_.filter((line) => !line.msg.startsWith('GAMEABLE_NO_PLAYER_START:')),
    ).toEqual([]);
    expect(
      run.host.log_.filter((line) => line.msg.startsWith('GAMEABLE_NO_PLAYER_START:')),
    ).toHaveLength(1);
  }
});
