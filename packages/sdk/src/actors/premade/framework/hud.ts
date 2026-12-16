import type { GameContext } from '../../../defineGame';
import { afterActorSteps } from '../../stepHooks';
import { actors } from '../../query';
import type { ActorHandle } from '../../types';
import type { PlayerStateProps } from './PlayerState';
import type { MatchState } from './types';
import { gameMode, gameState, modeData } from './data';

/**
 * One logged-in player's public statistics.
 *
 * @example const row: MatchPlayerSummary = { seat: 0, name: '', score: 0, kills: 0, deaths: 0, team: 0 };
 */
export interface MatchPlayerSummary {
  seat: number;
  name: string;
  score: number;
  kills: number;
  deaths: number;
  team: number;
}

/**
 * Borrowed match model, refreshed after actor hooks each authority or solo step.
 *
 * @example ctx.hud.set({ match: matchSummary() });
 */
export interface MatchSummary {
  state: MatchState;
  elapsed: number;
  remaining: number;
  winners: readonly number[];
  players: readonly Readonly<MatchPlayerSummary>[];
}

interface SummaryBuffer {
  model: MatchSummary;
  players: MatchPlayerSummary[];
  pool: MatchPlayerSummary[];
}
const summaries = new WeakMap<ActorHandle, SummaryBuffer>();
const EMPTY: Readonly<MatchSummary> = Object.freeze({
  state: 'waitingToStart',
  elapsed: 0,
  remaining: 0,
  winners: Object.freeze([]),
  players: Object.freeze([]),
});

/**
 * Borrow the current match summary for composition into the game's own HUD.
 * The object and its rows are reused: copy them if a historical value is needed.
 *
 * @example ctx.hud.set({ score: 10, match: matchSummary() });
 */
export function matchSummary(): Readonly<MatchSummary> {
  const mode = gameMode();
  return (mode && summaries.get(mode)?.model) || EMPTY;
}

/**
 * Create summary storage at mode spawn or restore, never publish a HUD.
 *
 * @param self Mode actor.
 * @example initializeMatchSummary(mode);
 */
export function initializeMatchSummary(self: ActorHandle): void {
  const players: MatchPlayerSummary[] = [];
  summaries.set(self, {
    model: { state: 'waitingToStart', elapsed: 0, remaining: 0, winners: [], players },
    players,
    pool: [],
  });
}

/**
 * Refresh borrowed storage after every actor hook, without changing any HUD.
 * Allocate rows only when the logged-in player count exceeds its previous maximum.
 *
 * @param ctx Current context.
 * @example updateMatchSummary(ctx);
 */
export function updateMatchSummary(ctx: GameContext): void {
  if (ctx.net.role === 'client') return;
  const mode = gameMode(),
    state = gameState();
  if (!mode || !state) return;
  const buffer = summaries.get(mode);
  if (!buffer) return;
  const data = modeData(mode),
    model = buffer.model;
  model.state = state.props.matchState;
  model.elapsed = state.props.elapsed;
  model.remaining = state.props.remaining;
  while (buffer.pool.length < data.seats.length) {
    buffer.pool.push({ seat: -1, name: '', score: 0, kills: 0, deaths: 0, team: 0 });
  }
  model.winners = data.winners;
  for (let i = 0; i < data.seats.length; i++) {
    const seat = data.seats[i];
    const stats = (actors.of(seat.playerState) as ActorHandle<PlayerStateProps> | null)?.props;
    const row = buffer.pool[i];
    row.seat = seat.seat;
    row.name = stats?.playerName ?? '';
    row.score = stats?.score ?? 0;
    row.kills = stats?.kills ?? 0;
    row.deaths = stats?.deaths ?? 0;
    row.team = stats?.team ?? 0;
    buffer.players[i] = row;
  }
  buffer.players.length = data.seats.length;
}

afterActorSteps.push(updateMatchSummary);
