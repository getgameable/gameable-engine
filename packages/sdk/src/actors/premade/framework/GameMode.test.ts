import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { prefab } from '../../../prefab';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { actors } from '../../query';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { pawnOf, seatOf } from '../../framework/possession';
import { runWorld } from '../world/testHelpers';
import { GameMode, defineGameMode } from './GameMode';
import { GameState } from './GameState';
import { PlayerState } from './PlayerState';
import { PlayerController, definePlayerController } from './PlayerController';
import { gameMode, gameState, matchState, playerControllerOf, playerStateOf } from './data';
import { addScore, endMatch, startMatch } from './match';
import { bootFramework, origin } from './testHelpers';

it('owns one GameState immediately, rejects another mode and cleans up on destruction', () => {
  const run = runWorld(
    {
      player: { prefab: prefab({}) },
      init(ctx) {
        expect(gameMode()).toBeNull();
        expect(matchState()).toBe('waitingToStart');
        const mode = spawnActor(ctx, GameMode, { position: origin });
        expect(gameMode()).toBe(mode);
        expect(gameState()?.class).toBe(GameState);
        expect(() => spawnActor(ctx, GameMode, { position: origin })).toThrow(/one live GameMode/);
        expect(actors.ofClass(GameMode)).toHaveLength(1);
        expect(actors.ofClass(GameState)).toHaveLength(1);
        expect(playerControllerOf(0)).toBeNull();
      },
      systems: [
        (ctx) => {
          if (ctx.frame !== 0) return;
          const controller = playerControllerOf(0)!;
          expect(controller.class).toBe(PlayerController);
          expect(seatOf(controller)).toBe(0);
          expect(pawnOf(controller)).toBe(ctx.player);
          expect(playerStateOf(0)?.class).toBe(PlayerState);
          expect(playerStateOf(0)?.props.seat).toBe(0);
          destroyActor(ctx, gameMode()!);
          expect(gameMode()).toBeNull();
          expect(actors.ofClass(GameState)).toHaveLength(0);
          expect(actors.ofClass(PlayerState)).toHaveLength(0);
          expect(actors.ofClass(PlayerController)).toHaveLength(0);
        },
      ],
    },
    1,
  );
  expect(run.host.log_).toEqual([]);
});

it('requires readiness continuously, applies the clock limit and restarts with reset scores', () => {
  const transitions: string[] = [];
  const Mode = defineGameMode('TimedFrameworkTest', {
    ...GameMode.spec,
    props: { ...GameMode.spec.props!, startDelay: 2 / 60, matchTime: 2 / 60, restartAfter: 2 / 60 },
    readyToStartMatch(_self, ctx) {
      return ctx.frame !== 1;
    },
    onMatchStateChanged(_self, state) {
      transitions.push(state);
    },
    tick() {},
    beginPlay() {},
  });
  const states: string[] = [];
  const run = runWorld(
    {
      player: { prefab: prefab({}) },
      init(ctx) {
        spawnActor(ctx, Mode, { position: origin });
      },
      systems: [
        (ctx) => {
          states.push(matchState());
          if (ctx.frame === 3) addScore(ctx, 0, 9);
          if (ctx.frame === 5) expect(gameState()?.props.winners).toEqual([0]);
          if (ctx.frame === 7) {
            expect(playerStateOf(0)?.props).toMatchObject({ score: 0, kills: 0, deaths: 0 });
            expect(gameState()?.props.elapsed).toBe(0);
          }
        },
      ],
    },
    8,
  );
  expect(states).toEqual([
    'waitingToStart',
    'waitingToStart',
    'waitingToStart',
    'inProgress',
    'inProgress',
    'waitingPostMatch',
    'waitingPostMatch',
    'waitingToStart',
  ]);
  expect(transitions).toEqual(['inProgress', 'waitingPostMatch', 'waitingToStart']);
  expect(run.host.log_.filter((line) => !line.msg.startsWith('GAMEABLE_NO_PLAYER_START:'))).toEqual(
    [],
  );
  expect(
    run.host.log_.filter((line) => line.msg.startsWith('GAMEABLE_NO_PLAYER_START:')),
  ).toHaveLength(1);
});

it('derived readiness replaces only named defaults and explicit transitions are idempotent', () => {
  let transitions = 0;
  const Mode = defineGameMode('ManualFrameworkTest', {
    ...GameMode.spec,
    props: { ...GameMode.spec.props!, minPlayers: 100, matchTime: 1 / 60, scoreToWin: 1 },
    readyToStartMatch() {
      return true;
    },
    readyToEndMatch() {
      return false;
    },
    onMatchStateChanged() {
      transitions++;
    },
    tick(_self, ctx) {
      if (ctx.frame === 2) addScore(ctx, 0, 3);
    },
  });
  const run = runWorld({
    player: { prefab: prefab({}) },
    init(ctx) {
      spawnActor(ctx, Mode, { position: origin });
    },
    systems: [
      (ctx) => {
        expect(matchState()).toBe('inProgress');
        if (ctx.frame === 3) {
          expect(gameState()?.props.elapsed).toBeCloseTo(3 / 60);
          expect(playerStateOf(0)?.props.score).toBe(3);
          endMatch(ctx, [42]);
          endMatch(ctx);
          startMatch(ctx);
          expect(matchState()).toBe('waitingPostMatch');
          expect(gameState()?.props.winners).toEqual([42]);
        }
      },
    ],
  });
  expect(transitions).toBe(2);
  expect(run.host.log_).toEqual([]);
});

it('logs room joins and leaves using configured classes and player names', () => {
  const state = defineActor('RoomFrameworkState', { ...PlayerState.spec });
  const mirror = defineActor('RoomFrameworkMirror', { ...GameState.spec });
  let ticks = 0,
    logins = 0,
    logouts = 0;
  const Controller = definePlayerController('RoomFrameworkController', {
    components: { root: scene() },
    tick() {},
    beginPlay() {},
    playerTick(self, input, ctx) {
      expect(input).toBe(ctx.players.get(seatOf(self))?.input);
      ticks++;
    },
  });
  const Mode = defineGameMode('RoomFrameworkMode', {
    ...GameMode.spec,
    props: {
      ...GameMode.spec.props!,
      playerControllerClass: Controller.name,
      playerStateClass: state.name,
      gameStateClass: mirror.name,
    },
    onPostLogin(_self, controller, ctx) {
      logins++;
      expect(pawnOf(controller)).toBe(ctx.players.get(seatOf(controller))?.entity);
    },
    onLogout(_self, controller) {
      logouts++;
      expect(controller.alive).toBe(true);
    },
  });
  const { guest, host } = bootFramework(
    {
      player: { prefab: prefab({}) },
      init(ctx) {
        spawnActor(ctx, Mode, { position: origin });
      },
      systems: [
        (ctx) => {
          expect(gameState()?.class).toBe(mirror);
          if (ctx.frame === 0) {
            expect(playerStateOf(1)?.props.playerName).toBe('one');
            expect(playerStateOf(2)?.props.playerName).toBe('two');
          } else {
            expect(playerStateOf(1)).toBeNull();
            expect(playerControllerOf(1)).toBeNull();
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
  guest.tick(
    createFrameInput({
      frame: 1,
      events: [{ tag: 'player-left', val: { player: 1, reason: '' } }],
    }),
  );
  expect(logins).toBe(2);
  expect(logouts).toBe(1);
  expect(ticks).toBe(1);
  expect(host.log_).toEqual([]);
});
