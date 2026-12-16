import type { GameContext } from '../../../defineGame';
import type { ActorHandle } from '../../types';
import { actors } from '../../query';
import { hooksByClass, modeData } from './data';
import { logout, syncLogins } from './login';
import { stepDeaths } from './deaths';
import { endMatch, mirrorMatch, restartPlayer, startMatch, transition } from './match';
import { endRound, stepRules } from './rules';
import type { GameModeProps } from './types';
import type { PlayerStateProps } from './PlayerState';

/**
 * Advance rules independent of replaceable actor hooks.
 *
 * @param self
 * @param ctx
 * @example stepGameMode(mode, ctx);
 */
export function stepGameMode(self: ActorHandle<GameModeProps>, ctx: GameContext): void {
  if (ctx.net.role === 'client') return;
  const logins = modeData(self).seats;
  if (self.props.allowLateJoin || modeData(self).state === 'waitingToStart') syncLogins(self, ctx);
  else if (ctx.net.role !== 'solo') {
    for (let i = 0; i < logins.length;) {
      if (ctx.players.get(logins[i].seat)) i++;
      else logout(self, ctx, i);
    }
  }
  const data = modeData(self),
    hooks = hooksByClass.get(self.class);
  if (data.state === 'waitingToStart') {
    const ready =
      hooks?.readyToStartMatch?.(self, ctx) ?? data.seats.length >= self.props.minPlayers;
    data.ready = ready ? data.ready + ctx.dt : 0;
    if (ready && data.ready + 1e-9 >= self.props.startDelay) startMatch(ctx);
  } else if (data.state === 'inProgress') {
    data.elapsed += ctx.dt;
    mirrorMatch();
    stepDeaths(self, ctx);
    const timeUp = self.props.matchTime > 0 && data.elapsed + 1e-9 >= self.props.matchTime;
    let end = timeUp;
    if (self.props.scoreToWin > 0)
      for (let i = 1; i < data.teamScores.length; i++)
        if (data.teamScores[i] - data.teamScoreStarts[i] >= self.props.scoreToWin) end = true;
    if (self.props.scoreToWin > 0 && self.props.teams.length === 0)
      for (let i = 0; i < data.seats.length; i++) {
        const state = actors.of(data.seats[i].playerState) as ActorHandle<PlayerStateProps> | null;
        if (state && state.props.score - (data.seats[i].scoreStart ?? 0) >= self.props.scoreToWin)
          end = true;
      }
    if (hooks?.readyToEndMatch ? hooks.readyToEndMatch(self, ctx) : end) {
      if (timeUp || hooks?.readyToEndMatch) endMatch(ctx);
      else if (
        self.props.phases.length ||
        self.props.rounds > 1 ||
        self.props.teams.length ||
        self.props.tieBreak === 'suddenDeath'
      )
        endRound(ctx);
      else endMatch(ctx);
    } else stepRules(ctx);
  } else if (self.props.restartAfter > 0) {
    data.post += ctx.dt;
    if (data.post + 1e-9 >= self.props.restartAfter) {
      for (let i = 0; i < data.seats.length; i++) {
        const row = data.seats[i],
          state = actors.of(row.playerState) as ActorHandle<PlayerStateProps> | null;
        if (state) {
          state.props.score = 0;
          state.props.kills = 0;
          state.props.deaths = 0;
        }
        restartPlayer(ctx, row.seat);
      }
      data.round = 0;
      data.phaseIndex = -1;
      data.phaseSteps = 0;
      data.suddenDeath = false;
      data.roundClosed = false;
      data.teamScores.fill(0);
      data.teamWins.fill(0);
      for (let i = 0; i < data.seats.length; i++) data.seats[i].wins = 0;
      data.elapsed = 0;
      data.winners.length = 0;
      transition(ctx, 'waitingToStart');
    }
  }
  mirrorMatch();
}
