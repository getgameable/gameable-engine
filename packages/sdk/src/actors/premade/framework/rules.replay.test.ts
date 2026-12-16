import { expect, it } from 'vitest';
import { createFrameInput, hashFrameOutput } from '@gameable/test-harness';
import { prefab } from '../../../prefab';
import { spawnActor } from '../../spawn';
import { GameMode, defineGameMode } from './GameMode';
import { gameMode, gameState, modeData, playerStateOf } from './data';
import { addScore } from './match';
import { endPhase, endRound, setTeam, teamScore } from './rules';
import { bootFramework, origin } from './testHelpers';
import { bootRules, observedState, observedData } from './rulesTestHelpers';

it('restores mid-round phase timers, scores, round wins and replay output hashes', () => {
  function boot() {
    return bootRules({
      player: { prefab: prefab({}) },
      init(ctx) {
        spawnActor(ctx, GameMode, {
          position: origin,
          props: {
            rounds: 3,
            phases: [{ name: 'round', duration: 4 / 60 }],
            teams: [
              { name: 'blue', maxSize: 3 },
              { name: 'red', maxSize: 3 },
            ],
          },
        });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 2) addScore(ctx, 'red', 5);
        },
      ],
    });
  }
  const first = boot();
  for (let frame = 0; frame < 3; frame++) first.guest.tick(createFrameInput({ frame }));
  const saved = first.guest.snapshot();
  const expected: unknown[] = [];
  for (let frame = 3; frame < 14; frame++) {
    const hash = hashFrameOutput(first.guest.tick(createFrameInput({ frame })));
    expected.push([hash, JSON.stringify(observedState), JSON.stringify(observedData)]);
  }
  const second = boot();
  second.guest.restore(saved);
  const actual: unknown[] = [];
  for (let frame = 3; frame < 14; frame++) {
    const hash = hashFrameOutput(second.guest.tick(createFrameInput({ frame })));
    actual.push([hash, JSON.stringify(observedState), JSON.stringify(observedData)]);
  }
  expect(actual).toEqual(expected);
});

for (const allowLateJoin of [false, true]) {
  it(`handles late joins with allowLateJoin=${String(allowLateJoin)} and still removes disconnects`, () => {
    let joined = 0;
    const Mode = defineGameMode(`RulesLateJoin${String(allowLateJoin)}`, {
      ...GameMode.spec,
      props: {
        ...GameMode.spec.props!,
        allowLateJoin,
        autoAssign: 'balanced',
        teams: [
          { name: 'blue', maxSize: 2 },
          { name: 'red', maxSize: 2 },
        ],
      },
      onPostLogin(_self, controller) {
        joined++;
        expect(
          playerStateOf(
            modeData(gameMode()!).seats.find((r) => r.controller === controller.entity)!.seat,
          )?.props.team,
        ).toBeGreaterThan(0);
      },
    });
    const { guest } = bootRules(
      {
        player: { prefab: prefab({}) },
        init(ctx) {
          spawnActor(ctx, Mode, { position: origin });
        },
        systems: [
          (ctx) => {
            if (ctx.frame === 1) expect(playerStateOf(2) !== null).toBe(allowLateJoin);
            if (ctx.frame === 2) expect(playerStateOf(1)).toBeNull();
          },
        ],
      },
      'authority',
    );
    guest.tick(
      createFrameInput({
        frame: 0,
        events: [{ tag: 'player-joined', val: { player: 1, name: 'one', data: '{}' } }],
      }),
    );
    guest.tick(
      createFrameInput({
        frame: 1,
        events: [{ tag: 'player-joined', val: { player: 2, name: 'two', data: '{}' } }],
      }),
    );
    guest.tick(
      createFrameInput({
        frame: 2,
        events: [{ tag: 'player-left', val: { player: 1, reason: '' } }],
      }),
    );
    expect(joined).toBe(allowLateJoin ? 2 : 1);
  });
}

it('does not run rules, score changes or team changes on clients', () => {
  const { guest, host } = bootFramework(
    {
      player: { prefab: prefab({}) },
      init(ctx) {
        spawnActor(ctx, GameMode, {
          position: origin,
          props: {
            phases: [{ name: 'round', duration: 1 / 60 }],
            autoAssign: 'balanced',
            teams: [{ name: 'blue', maxSize: 2 }],
          },
        });
      },
      systems: [
        (ctx) => {
          addScore(ctx, 'blue', 100);
          endPhase(ctx);
          endRound(ctx, 1);
          expect(setTeam(ctx, 0, 1)).toBe(false);
          expect(gameState()).toBeNull();
          expect(teamScore('blue')).toBe(0);
        },
      ],
    },
    'client',
  );
  for (let frame = 0; frame < 3; frame++) guest.tick(createFrameInput({ frame }));
  expect(host.log_).toEqual([]);
});
