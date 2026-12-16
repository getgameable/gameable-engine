import { expect, it } from 'vitest';
import { createFrameInput, hashFrameOutput } from '@gameable/test-harness';
import { prefab } from '../../../prefab';
import { Health } from '../../../ecs';
import { spawnActor } from '../../spawn';
import { applyDamage } from '../../lifecycle';
import { pawnOf, seatOf, controllerOf } from '../../framework/possession';
import { GameMode } from './GameMode';
import { gameState, matchState, playerControllerOf, playerStateOf } from './data';
import { addScore } from './match';
import { matchSummary } from './hud';
import { bootFramework, origin } from './testHelpers';

it('SNAPSHOT: a mid-match solo snapshot reproduces clocks, scores, deaths, respawn and frame hashes', () => {
  function boot() {
    return bootFramework({
      player: { prefab: prefab({ health: 10 }) },
      init(ctx) {
        spawnActor(ctx, GameMode, {
          position: origin,
          props: { matchTime: 1, respawnDelay: 3 / 60, restartAfter: 2 / 60 },
        });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 2) addScore(ctx, 0, 7);
          if (ctx.frame === 3) applyDamage(ctx, ctx.player, 10);
          expect(pawnOf(playerControllerOf(0)!)).toBe(ctx.player);
          expect(seatOf(playerControllerOf(0)!)).toBe(0);
          if (ctx.frame >= 4 && ctx.frame < 60) expect(playerStateOf(0)?.props.score).toBe(7);
        },
      ],
    });
  }
  const first = boot();
  for (let frame = 0; frame < 4; frame++) first.guest.tick(createFrameInput({ frame }));
  const saved = first.guest.snapshot();
  const expected: number[] = [];
  for (let frame = 4; frame < 68; frame++)
    expected.push(hashFrameOutput(first.guest.tick(createFrameInput({ frame }))));
  const second = boot();
  second.guest.restore(saved);
  const actual: number[] = [];
  for (let frame = 4; frame < 68; frame++)
    actual.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
  expect(actual).toEqual(expected);
  expect(
    first.host.log_.filter((line) => !line.msg.startsWith('GAMEABLE_NO_PLAYER_START:')),
  ).toEqual([]);
  expect(
    first.host.log_.filter((line) => line.msg.startsWith('GAMEABLE_NO_PLAYER_START:')),
  ).toHaveLength(1);
  expect(
    second.host.log_.filter((line) => !line.msg.startsWith('GAMEABLE_NO_PLAYER_START:')),
  ).toEqual([]);
  expect(
    second.host.log_.filter((line) => line.msg.startsWith('GAMEABLE_NO_PLAYER_START:')),
  ).toHaveLength(1);
});

it('SNAPSHOT: restores room possession and attribution before a lethal hit has been counted', () => {
  const observations: unknown[] = [];
  function boot() {
    return bootFramework(
      {
        player: { prefab: prefab({ health: 10 }) },
        init(ctx) {
          spawnActor(ctx, GameMode, { position: origin, props: { respawnDelay: -1 } });
        },
        systems: [
          (ctx) => {
            if (ctx.frame === 1)
              applyDamage(ctx, ctx.players.get(2)!.entity, 10, {
                instigator: playerControllerOf(1)!,
              });
            if (ctx.frame === 2) {
              const controller = playerControllerOf(1)!;
              expect(controllerOf(ctx.players.get(1)!.entity)).toBe(controller);
              expect(pawnOf(controller)).toBe(ctx.players.get(1)!.entity);
              observations.push({
                summary: JSON.parse(JSON.stringify(matchSummary())) as unknown,
                state: matchState(),
                elapsed: gameState()?.props.elapsed,
                killer: { ...playerStateOf(1)!.props },
                victim: { ...playerStateOf(2)!.props },
                health: Health.current[ctx.players.get(2)!.entity],
              });
            }
          },
        ],
      },
      'authority',
    );
  }
  const first = boot();
  first.guest.tick(
    createFrameInput({
      frame: 0,
      events: [
        { tag: 'player-joined', val: { player: 1, name: 'one', data: '{}' } },
        { tag: 'player-joined', val: { player: 2, name: 'two', data: '{}' } },
      ],
    }),
  );
  first.guest.tick(createFrameInput({ frame: 1 }));
  const saved = first.guest.snapshot();
  first.guest.tick(createFrameInput({ frame: 2 }));
  const second = boot();
  second.guest.restore(saved);
  second.guest.tick(createFrameInput({ frame: 2 }));
  expect(observations).toHaveLength(2);
  expect(observations[1]).toEqual(observations[0]);
  expect(observations[0]).toMatchObject({
    killer: { kills: 1, score: 1 },
    victim: { deaths: 1 },
    health: 0,
    summary: { players: [{ kills: 1, score: 1 }, { deaths: 1 }] },
  });
  expect(first.host.log_).toEqual([]);
  expect(second.host.log_).toEqual([]);
});
