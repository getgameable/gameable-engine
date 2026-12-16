import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { prefab } from '../../../prefab';
import { spawnActor } from '../../spawn';
import { GameMode, defineGameMode } from './GameMode';
import { definePlayerController, PlayerController } from './PlayerController';
import { addScore, endMatch } from './match';
import { playerStateOf } from './data';
import { matchSummary, type MatchSummary } from './hud';
import { bootFramework, origin } from './testHelpers';

it('refreshes one borrowed summary after actor hooks and lets the game compose its HUD', () => {
  let summary: Readonly<MatchSummary>;
  let row: Readonly<MatchSummary['players'][number]>;
  let lastTeam = -1;
  const Mode = defineGameMode('HudFrameworkTest', {
    ...GameMode.spec,
    props: { ...GameMode.spec.props!, minPlayers: 2 },
    tick(_self, ctx) {
      if (ctx.frame === 0) {
        addScore(ctx, 0, 1);
        addScore(ctx, 0, 2);
      }
      if (ctx.frame === 2) playerStateOf(0)!.props.team = 4;
    },
  });
  const { guest, host } = bootFramework({
    player: { prefab: prefab({}) },
    init(ctx) {
      spawnActor(ctx, Mode, { position: origin });
    },
    systems: [
      (ctx) => {
        if (ctx.frame === 0) {
          summary = matchSummary();
          row = summary.players[0];
        } else {
          expect(matchSummary()).toBe(summary);
          expect(matchSummary().players[0]).toBe(row);
        }
        // HUD arrays compare by identity; invalidate when a borrowed row changes.
        if (row.team !== lastTeam) {
          lastTeam = row.team;
          ctx.hud.invalidate();
        }
        ctx.hud.set({ other: { text: 'keep' }, match: matchSummary() });
      },
    ],
  });
  const first = guest.tick(createFrameInput({ frame: 0 }));
  expect(JSON.parse(first.hud!)).toEqual({
    other: { text: 'keep' },
    match: {
      state: 'waitingToStart',
      elapsed: 0,
      remaining: 0,
      winners: [],
      players: [{ seat: 0, name: '', score: 3, kills: 0, deaths: 0, team: 0 }],
    },
  });
  guest.tick(createFrameInput({ frame: 1 }));
  const third = guest.tick(createFrameInput({ frame: 2 }));
  expect(JSON.parse(third.hud!)).toMatchObject({
    other: { text: 'keep' },
    match: { players: [{ team: 4 }] },
  });
  expect(host.log_).toEqual([]);
});

it('tracks room joins, departures and winners without publishing a HUD', () => {
  let summary: Readonly<MatchSummary>;
  let players: MatchSummary['players'];
  let winners: MatchSummary['winners'];
  const { guest, host } = bootFramework(
    {
      player: { prefab: prefab({}) },
      init(ctx) {
        spawnActor(ctx, GameMode, { position: origin });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) {
            addScore(ctx, 2, 3);
            endMatch(ctx, [2]);
            summary = matchSummary();
            players = summary.players;
            winners = summary.winners;
          } else {
            expect(matchSummary()).toBe(summary);
          }
        },
      ],
    },
    'authority',
  );
  const first = guest.tick(
    createFrameInput({
      frame: 0,
      events: [
        { tag: 'player-joined', val: { player: 1, name: 'one', data: '{}' } },
        { tag: 'player-joined', val: { player: 2, name: 'two', data: '{}' } },
      ],
    }),
  );
  expect(summary!.players).toMatchObject([
    { seat: 1, name: 'one' },
    { seat: 2, name: 'two' },
  ]);
  expect(first.hud).toBeUndefined();
  const next = guest.tick(
    createFrameInput({
      frame: 1,
      events: [{ tag: 'player-left', val: { player: 1, reason: '' } }],
    }),
  );
  expect(summary!.players).toBe(players!);
  expect(summary!.winners).toBe(winners!);
  expect(summary!).toMatchObject({
    state: 'waitingPostMatch',
    winners: [2],
    players: [{ seat: 2, score: 3 }],
  });
  expect(summary!.players).toHaveLength(1);
  expect(next.hud).toBeUndefined();
  expect(host.log_).toEqual([]);
});

it('leaves the game HUD unchanged and returns an empty summary without a mode', () => {
  const { guest, host } = bootFramework({
    systems: [
      (ctx) => {
        ctx.hud.set({ own: 7 });
        expect(matchSummary()).toEqual({
          state: 'waitingToStart',
          elapsed: 0,
          remaining: 0,
          winners: [],
          players: [],
        });
      },
    ],
  });
  expect(JSON.parse(guest.tick(createFrameInput({ frame: 0 })).hud!)).toEqual({ own: 7 });
  expect(host.log_).toEqual([]);
});

it('runs derived solo playerTick with solo input and suppresses all authority logic on clients', () => {
  let ticks = 0,
    logins = 0;
  const Controller = definePlayerController('SoloInputFrameworkTest', {
    ...PlayerController.spec,
    tick() {},
    beginPlay() {},
    playerTick(_self, input, ctx) {
      ticks++;
      expect(input).toBe(ctx.input);
    },
  });
  const Mode = defineGameMode('ClientFrameworkTest', {
    ...GameMode.spec,
    props: { ...GameMode.spec.props!, playerControllerClass: Controller.name },
    onPostLogin() {
      logins++;
    },
  });
  const spec = {
    player: { prefab: prefab({}) },
    init(ctx: Parameters<typeof spawnActor>[0]) {
      spawnActor(ctx, Mode, { position: origin });
    },
  };
  const solo = bootFramework(spec);
  for (let frame = 0; frame < 3; frame++) solo.guest.tick(createFrameInput({ frame }));
  expect(logins).toBe(1);
  expect(ticks).toBe(2);
  const client = bootFramework(spec, 'client');
  for (let frame = 0; frame < 3; frame++) client.guest.tick(createFrameInput({ frame }));
  expect(logins).toBe(1);
  expect(ticks).toBe(2);
  expect(solo.host.log_).toEqual([]);
  expect(client.host.log_).toEqual([]);
});
