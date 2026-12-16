import { gameMode, modeData, playerStateOf } from './data';

/**
 * Unique score or round-win leader, null when tied or empty.
 *
 * @param wins Compare round wins instead of points.
 * @param total Compare whole-match points instead of current-round points.
 * @returns Unique leader, or null for an empty field or tie.
 * @example const winner = rulesLeader(false);
 */
export function rulesLeader(wins: boolean, total = false): number | null {
  const mode = gameMode();
  if (!mode) return null;
  const data = modeData(mode);
  let top = -Infinity,
    winner: number | null = null;
  const teams = mode.props.teams.length;
  const count = teams || data.seats.length;
  for (let i = 0; i < count; i++) {
    const row = data.seats[i];
    const id = teams ? i + 1 : row.seat;
    const score = teams
      ? wins
        ? data.teamWins[id]
        : data.teamScores[id] - (total ? 0 : data.teamScoreStarts[id])
      : wins
        ? (row.wins ?? 0)
        : (playerStateOf(id)?.props.score ?? 0) - (total ? 0 : (row.scoreStart ?? 0));
    if (score > top) {
      top = score;
      winner = id;
    } else if (score === top) winner = null;
  }
  return winner;
}
