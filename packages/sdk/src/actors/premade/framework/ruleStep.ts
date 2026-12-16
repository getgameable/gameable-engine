import type { GameContext } from '../../../defineGame';
import { Health, hasComponent } from '../../../ecs';
import { gameMode, modeData } from './data';
import { teamOf } from './ruleTeams';
import { rulesLeader } from './ruleScoring';
import { endPhase, endRound } from './rulePhases';

/**
 * Advance a phase clock and detect team elimination, without per-step allocation.
 *
 * @param ctx Current authority context.
 * @example stepRules(ctx);
 */
export function stepRules(ctx: GameContext): void {
  const mode = gameMode();
  if (!mode || ctx.net.role === 'client') return;
  const data = modeData(mode);
  if (data.state !== 'inProgress') return;
  if (data.suddenDeath) {
    if (rulesLeader(false) !== null) endRound(ctx);
    return;
  }
  if (mode.props.lastTeamStanding && mode.props.teams.length > 1) {
    let participating = 0,
      living = 0,
      winner = 0;
    for (let t = 1; t <= mode.props.teams.length; t++) {
      const present = data.teamPresent[t];
      let alive = false;
      for (let i = 0; i < data.seats.length; i++) {
        const row = data.seats[i];
        if (teamOf(row.seat) !== t) continue;
        if (row.pawn && hasComponent(ctx.world, row.pawn, Health) && Health.current[row.pawn] > 0)
          alive = true;
      }
      if (present) participating++;
      if (alive) {
        living++;
        winner = t;
      }
    }
    if (participating > 1 && living <= 1) {
      endRound(ctx, living ? winner : null);
      return;
    }
  }
  if (data.phaseSteps > 0 && --data.phaseSteps === 0) endPhase(ctx);
}
