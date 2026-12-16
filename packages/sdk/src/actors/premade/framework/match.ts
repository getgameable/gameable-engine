import type { GameContext } from '../../../defineGame';
import { Health, hasComponent } from '../../../ecs';
import { respawnPlayer } from '../world/respawnPlayer';
import { actors } from '../../query';
import { pawnOf, possess } from '../../framework/possession';
import {
  gameMode,
  gameState,
  modeData,
  hooksByClass,
  playerControllerOf,
  playerStateOf,
  seatRecord,
} from './data';
import { announceRule, beginRulesRound, rulesLeader, teamId, teamOf } from './rules';
import type { MatchState } from './types';
import type { ActorHandle } from '../../types';
import type { PlayerStateProps } from './PlayerState';
import type { GameStateProps } from './GameState';

const START_OPTIONS = Object.freeze({ tag: '' });

/**
 * Update the mode-owned mirrors without allocating.
 *
 * @example mirrorMatch();
 */
export function mirrorMatch(): void {
  const mode = gameMode(),
    state = gameState();
  if (!mode || !state) return;
  const data = modeData(mode);
  const props = state.props as { -readonly [K in keyof GameStateProps]: GameStateProps[K] };
  props.phase = mode.props.phases[data.phaseIndex]?.name ?? '';
  props.round = data.round;
  props.phaseTimeRemaining = data.phaseSteps * data.phaseDt;
  props.teamScores = data.teamScores;
  props.matchState = data.state;
  props.rulesState =
    data.state === 'waitingToStart'
      ? 'waiting'
      : data.state === 'waitingPostMatch'
        ? 'ended'
        : 'inProgress';
  props.elapsed = data.elapsed;
  props.remaining = mode.props.matchTime > 0 ? Math.max(0, mode.props.matchTime - data.elapsed) : 0;
  props.winners = data.winners;
}
/**
 * Transition once, updating mirrors before extension hooks.
 *
 * @param ctx
 * @param next
 * @example transition(ctx, 'inProgress');
 */
export function transition(ctx: GameContext, next: MatchState): void {
  const mode = gameMode();
  if (!mode || ctx.net.role === 'client') return;
  const data = modeData(mode);
  if (data.state === next) return;
  data.state = next;
  data.ready = 0;
  data.post = 0;
  mirrorMatch();
  hooksByClass.get(mode.class)?.onMatchStateChanged?.(mode, next, ctx);
}
/**
 * Start a waiting match.
 *
 * @param ctx
 * @example startMatch(ctx);
 */
export function startMatch(ctx: GameContext): void {
  const mode = gameMode();
  if (!mode || ctx.net.role === 'client' || modeData(mode).state !== 'waitingToStart') return;
  modeData(mode).elapsed = 0;
  modeData(mode).winners.length = 0;
  transition(ctx, 'inProgress');
  beginRulesRound(ctx);
}
/**
 * End the match; ties share victory unless explicit seats are supplied.
 *
 * @param ctx
 * @param winners
 * @example endMatch(ctx, [0]);
 */
export function endMatch(ctx: GameContext, winners?: number[]): void {
  const mode = gameMode();
  if (!mode || ctx.net.role === 'client') return;
  const data = modeData(mode);
  if (data.state === 'waitingPostMatch') return;
  if (
    !winners &&
    mode.props.tieBreak === 'suddenDeath' &&
    rulesLeader(data.roundClosed, !data.roundClosed) === null
  ) {
    data.suddenDeath = true;
    data.phaseSteps = 0;
    mirrorMatch();
    return;
  }
  data.winners.length = 0;
  let top = -Infinity;
  for (let i = 0; i < data.seats.length; i++) {
    const row = data.seats[i],
      stats = actors.of(row.playerState);
    const score = (stats?.props as { score: number } | undefined)?.score;
    if (score === undefined || winners || mode.props.teams.length || data.roundClosed) continue;
    if (score > top) {
      top = score;
      data.winners.length = 0;
    }
    if (score === top) data.winners.push(row.seat);
  }
  if (winners) for (let i = 0; i < winners.length; i++) data.winners.push(winners[i]);
  if (!winners && (mode.props.teams.length || data.roundClosed)) {
    const leader = rulesLeader(data.roundClosed, !data.roundClosed);
    if (leader !== null) data.winners.push(leader);
  }
  if (!data.roundClosed) {
    data.roundClosed = true;
    const winner = data.winners.length === 1 ? data.winners[0] : null;
    if (data.phaseIndex >= 0) announceRule(ctx, 'onPhaseEnded', winner);
    announceRule(ctx, 'onRoundEnded', winner);
  }
  data.phaseSteps = 0;
  transition(ctx, 'waitingPostMatch');
  announceRule(ctx, 'onMatchEnded', data.winners.length === 1 ? data.winners[0] : null);
}
/**
 * Respawn the existing body at a PlayerStart and restore full health.
 *
 * @param ctx
 * @param seat
 * @example restartPlayer(ctx, 0);
 */
export function restartPlayer(ctx: GameContext, seat: number): void {
  if (ctx.net.role === 'client') return;
  const controller = playerControllerOf(seat),
    row = seatRecord(seat);
  if (!controller || !row) return;
  const entity = pawnOf(controller) || row.pawn;
  if (!entity) return;
  respawnPlayer(ctx, entity, START_OPTIONS);
  if (hasComponent(ctx.world, entity, Health)) Health.current[entity] = Health.max[entity];
  possess(ctx, controller, entity);
  row.pawn = entity;
  row.dead = false;
  row.respawn = -1;
}
/**
 * Change a logged-in player's score.
 *
 * @param ctx
 * @param seat
 * @param points
 * @example addScore(ctx, 0, 10);
 */
export function addScore(
  ctx: GameContext,
  seat: number | string | ActorHandle<PlayerStateProps>,
  points: number,
): void {
  if (ctx.net.role === 'client' || !Number.isFinite(points)) return;
  const mode = gameMode();
  if (!mode) return;
  if (typeof seat === 'string') {
    const id = teamId(mode, seat);
    if (id > 0 && id <= mode.props.teams.length) modeData(mode).teamScores[id] += points;
    return;
  }
  const state = typeof seat === 'number' ? playerStateOf(seat) : seat;
  if (state) {
    state.props.score += points;
    const id = teamOf(state.props.seat);
    if (id > 0 && id <= mode.props.teams.length) modeData(mode).teamScores[id] += points;
  }
}
