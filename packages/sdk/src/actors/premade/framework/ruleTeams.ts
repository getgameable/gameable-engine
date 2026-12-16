import type { GameContext } from '../../../defineGame';
import type { ActorHandle } from '../../types';
import { gameMode, modeData, playerStateOf } from './data';
import type { GameModeProps } from './types';

/**
 * Read a player's team id, zero when unassigned.
 *
 * @param seat Logged-in player seat.
 * @returns Team id, or zero when unassigned.
 * @example const team = teamOf(0);
 */
export function teamOf(seat: number): number {
  return playerStateOf(seat)?.props.team ?? 0;
}

/**
 * Compare assigned teams; unassigned players are never teammates.
 *
 * @param a First player seat.
 * @param b Second player seat.
 * @returns Whether both players share an assigned team.
 * @example const friendly = sameTeam(0, 1);
 */
export function sameTeam(a: number, b: number): boolean {
  const team = teamOf(a);
  return team > 0 && team === teamOf(b);
}

/**
 * Set a team by id (one based) or configured name, respecting capacity.
 *
 * @param ctx Current authority context.
 * @param seat Logged-in player seat.
 * @param team Configured team name or one-based id; zero clears membership.
 * @returns Whether the requested membership is valid and fits.
 * @example setTeam(ctx, 0, 'blue');
 */
export function setTeam(ctx: GameContext, seat: number, team: number | string): boolean {
  const mode = gameMode(),
    state = playerStateOf(seat);
  if (!mode || !state || ctx.net.role === 'client') return false;
  const id = teamId(mode, team);
  if (id < 0 || id > mode.props.teams.length) return false;
  if (state.props.team === id) return true;
  if (id > 0) {
    let size = 0;
    const rows = modeData(mode).seats;
    for (let i = 0; i < rows.length; i++) if (teamOf(rows[i].seat) === id) size++;
    if (size >= mode.props.teams[id - 1].maxSize) return false;
  }
  state.props.team = id;
  if (id > 0 && modeData(mode).state === 'inProgress') modeData(mode).teamPresent[id] = true;
  return true;
}

/**
 * Resolve configured team names or ids; -1 means unknown.
 *
 * @param mode Live mode actor.
 * @param team Configured team name or one-based id; zero clears membership.
 * @returns Team id, or -1 for an unknown team.
 * @example const id = teamId(gameMode()!, 'blue');
 */
export function teamId(mode: ActorHandle<GameModeProps>, team: number | string): number {
  if (typeof team === 'number') return Number.isInteger(team) ? team : -1;
  for (let i = 0; i < mode.props.teams.length; i++)
    if (mode.props.teams[i].name === team) return i + 1;
  return -1;
}

/**
 * Read accumulated team points, including points awarded directly to a team.
 *
 * @param team Configured team name or one-based id; zero clears membership.
 * @returns Accumulated match points for this team.
 * @example const points = teamScore('blue');
 */
export function teamScore(team: number | string): number {
  const mode = gameMode();
  return mode ? (modeData(mode).teamScores[teamId(mode, team)] ?? 0) : 0;
}

/**
 * Assign an unassigned joining seat to the smallest nonfull team.
 *
 * @param ctx Current authority context.
 * @param seat Logged-in player seat.
 * @example assignTeam(ctx, 0);
 */
export function assignTeam(ctx: GameContext, seat: number): void {
  const mode = gameMode();
  if (!mode || ctx.net.role === 'client' || mode.props.autoAssign !== 'balanced') return;
  let best = 0,
    smallest = Infinity;
  const rows = modeData(mode).seats;
  for (let t = 1; t <= mode.props.teams.length; t++) {
    let count = 0;
    for (let i = 0; i < rows.length; i++) if (teamOf(rows[i].seat) === t) count++;
    if (count < smallest && count < mode.props.teams[t - 1].maxSize) {
      best = t;
      smallest = count;
    }
  }
  if (best) setTeam(ctx, seat, best);
}
