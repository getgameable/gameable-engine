import type { GameContext } from '../../../defineGame';
import { secondsToSteps } from '../../../gameplay/steps';
import { gameMode, modeData, playerStateOf } from './data';
import { endMatch, mirrorMatch, restartPlayer } from './match';
import { announceRule } from './ruleEvents';
import { teamOf } from './ruleTeams';
import { rulesLeader } from './ruleScoring';

/**
 * Start the first phase and round using existing respawn handling.
 *
 * @param ctx Current authority context.
 * @example beginRulesRound(ctx);
 */
export function beginRulesRound(ctx: GameContext): void {
  const mode = gameMode();
  if (!mode || ctx.net.role === 'client') return;
  const data = modeData(mode);
  data.round++;
  data.roundClosed = false;
  data.suddenDeath = false;
  data.phaseIndex = -1;
  data.teamPresent.fill(false);
  for (let i = 0; i < data.seats.length; i++) {
    const team = teamOf(data.seats[i].seat);
    if (team > 0 && team <= mode.props.teams.length) data.teamPresent[team] = true;
  }
  for (let i = 0; i < data.teamScores.length; i++) data.teamScoreStarts[i] = data.teamScores[i];
  for (let i = 0; i < data.seats.length; i++)
    data.seats[i].scoreStart = playerStateOf(data.seats[i].seat)?.props.score ?? 0;
  announceRule(ctx, 'onRoundStarted');
  if (modeData(mode).state !== 'inProgress' || modeData(mode).roundClosed) return;
  for (let i = 0; i < data.seats.length; i++)
    if (data.seats[i].dead) restartPlayer(ctx, data.seats[i].seat);
  beginPhase(ctx, 0);
}

/**
 * Initialize the countdown without closures or transient event objects.
 *
 * @param ctx Current authority context.
 * @param index Phase index in the configured sequence.
 */
function beginPhase(ctx: GameContext, index: number): void {
  const mode = gameMode();
  if (!mode) return;
  const data = modeData(mode),
    phase = mode.props.phases[index];
  data.phaseIndex = index < mode.props.phases.length ? index : -1;
  data.phaseDt = ctx.dt;
  data.phaseSteps =
    data.phaseIndex >= 0 && phase.duration ? secondsToSteps(phase.duration, ctx.dt) : 0;
  if (data.phaseIndex >= 0) {
    if (phase.respawn !== false && mode.props.respawnDelay >= 0) {
      for (let i = 0; i < data.seats.length; i++) {
        const row = data.seats[i];
        if (row.dead && row.respawn < 0) {
          row.respawn = mode.props.respawnDelay;
          if (row.respawn === 0) restartPlayer(ctx, row.seat);
        }
      }
    }
    announceRule(ctx, 'onPhaseStarted');
  }
}

/**
 * End the current phase; the final phase resolves the round by score.
 *
 * @param ctx Current authority context.
 * @example endPhase(ctx);
 */
export function endPhase(ctx: GameContext): void {
  const mode = gameMode();
  if (!mode || ctx.net.role === 'client') return;
  const data = modeData(mode);
  if (data.state !== 'inProgress' || data.roundClosed || data.phaseIndex < 0) return;
  if (data.phaseIndex + 1 === mode.props.phases.length) {
    endRound(ctx);
    return;
  }
  announceRule(ctx, 'onPhaseEnded');
  beginPhase(ctx, data.phaseIndex + 1);
}

/**
 * Resolve a round. Omitted winner uses scores; null explicitly declares a draw.
 *
 * @param ctx Current authority context.
 * @param winner Team id or player seat; null declares a draw.
 * @example endRound(ctx, 1);
 */
export function endRound(ctx: GameContext, winner?: number | null): void {
  const mode = gameMode();
  if (!mode || ctx.net.role === 'client') return;
  const data = modeData(mode);
  if (data.state !== 'inProgress' || data.roundClosed) return;
  const resolved = winner === undefined ? rulesLeader(false) : winner;
  if (resolved === null && winner === undefined && mode.props.tieBreak === 'suddenDeath') {
    data.suddenDeath = true;
    data.phaseSteps = 0;
    mirrorMatch();
    return;
  }
  data.roundClosed = true;
  if (data.phaseIndex >= 0) announceRule(ctx, 'onPhaseEnded', resolved);
  if (resolved !== null) {
    if (mode.props.teams.length) data.teamWins[resolved]++;
    else
      for (let i = 0; i < data.seats.length; i++)
        if (data.seats[i].seat === resolved) data.seats[i].wins = (data.seats[i].wins ?? 0) + 1;
  }
  announceRule(ctx, 'onRoundEnded', resolved);
  if (modeData(mode).state !== 'inProgress') return;
  let wins = 0;
  if (resolved !== null) {
    if (mode.props.teams.length) wins = data.teamWins[resolved];
    else
      for (let i = 0; i < data.seats.length; i++)
        if (data.seats[i].seat === resolved) wins = data.seats[i].wins ?? 0;
  }
  if (
    data.round >= mode.props.rounds ||
    (mode.props.roundsToWin > 0 && wins >= mode.props.roundsToWin)
  ) {
    if (mode.props.tieBreak === 'suddenDeath' && rulesLeader(true) === null) beginRulesRound(ctx);
    else endMatch(ctx);
  } else beginRulesRound(ctx);
}
