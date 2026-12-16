import { actors } from '../../query';
import type { ActorClass, ActorHandle } from '../../types';
import type { GameModeHooks, GameModeProps, MatchState, RuleEvent } from './types';
import type { GameStateProps } from './GameState';
import type { PlayerStateProps } from './PlayerState';

/**
 * Saved login and death bookkeeping.
 *
 * @example const rows: SeatRecord[] = [];
 */
export interface SeatRecord {
  seat: number;
  controller: number;
  playerState: number;
  pawn: number;
  dead: boolean;
  respawn: number;
  wins?: number;
  scoreStart?: number;
}
/**
 * JSON-safe mode state.
 *
 * @example const saved = modeData(self);
 */
export interface ModeData {
  phaseIndex: number;
  phaseSteps: number;
  phaseDt: number;
  round: number;
  suddenDeath: boolean;
  roundClosed: boolean;
  teamScores: number[];
  teamScoreStarts: number[];
  teamWins: number[];
  teamPresent: boolean[];
  event: RuleEvent;
  gameState: number;
  state: MatchState;
  elapsed: number;
  ready: number;
  post: number;
  winners: number[];
  seats: SeatRecord[];
}
/**
 * Class extension hooks, never serialized.
 *
 * @example hooksByClass.set(cls, hooks);
 */
export const hooksByClass = new WeakMap<ActorClass, GameModeHooks<GameModeProps>>();
/**
 * Borrow saved framework data.
 *
 * @param self
 * @example const seats = modeData(self).seats;
 */
export function modeData(self: ActorHandle): ModeData {
  return self.state.frameworkMode as ModeData;
}
/**
 * The live mode, including a derived class.
 *
 * @example const mode = gameMode();
 */
export function gameMode(): ActorHandle<GameModeProps> | null {
  const list = actors.all();
  for (let i = 0; i < list.length; i++)
    if (list[i].state.frameworkMode) return list[i] as ActorHandle<GameModeProps>;
  return null;
}
/**
 * Current match lifecycle, or waiting before a mode exists.
 *
 * @example const state = matchState();
 */
export function matchState(): MatchState {
  const mode = gameMode();
  return mode ? modeData(mode).state : 'waitingToStart';
}
/**
 * Borrow a seat's saved login.
 *
 * @param seat
 * @example const row = seatRecord(0);
 */
export function seatRecord(seat: number): SeatRecord | null {
  const mode = gameMode();
  if (!mode) return null;
  const seats = modeData(mode).seats;
  for (let i = 0; i < seats.length; i++) if (seats[i].seat === seat) return seats[i];
  return null;
}
/**
 * The logged-in seat's statistics.
 *
 * @param seat
 * @example const score = playerStateOf(0)?.props.score;
 */
export function playerStateOf(seat: number): ActorHandle<PlayerStateProps> | null {
  const row = seatRecord(seat);
  return row ? (actors.of(row.playerState) as ActorHandle<PlayerStateProps> | null) : null;
}
/**
 * The logged-in seat's controller.
 *
 * @param seat
 * @example const controller = playerControllerOf(0);
 */
export function playerControllerOf(seat: number): ActorHandle | null {
  const row = seatRecord(seat);
  return row ? actors.of(row.controller) : null;
}
/**
 * The mode's live public state actor.
 *
 * @example const elapsed = gameState()?.props.elapsed;
 */
export function gameState(): ActorHandle<GameStateProps> | null {
  const mode = gameMode();
  return mode ? (actors.of(modeData(mode).gameState) as ActorHandle<GameStateProps> | null) : null;
}
