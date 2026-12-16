import { defineActor, markPremadeActor } from '../../registry';
import { scene } from '../../components';
import type { ActorClass } from '../../types';

/**
 * Persistent seat statistics.
 *
 * @example const stats: Partial<PlayerStateProps> = { team: 1 };
 */
export interface PlayerStateProps {
  playerName: string;
  score: number;
  kills: number;
  deaths: number;
  team: number;
  seat: number;
}

/**
 * A player's match statistics.
 *
 * @example spawnActor(ctx, PlayerState, { position, props: { seat: 0 } });
 */
export const PlayerState: ActorClass<PlayerStateProps> = defineActor('PlayerState', {
  description: 'Per-player match identity, team and statistics.',
  category: 'Framework',

  components: { root: scene() },
  props: { playerName: '', score: 0, kills: 0, deaths: 0, team: 0, seat: -1 },
  propsMeta: {
    playerName: { description: 'Display name supplied at login.', type: 'string' },
    score: { description: 'Match score.', type: 'number', unit: 'points' },
    kills: { description: 'Other players killed.', type: 'number', min: 0 },
    deaths: { description: 'Deaths this match.', type: 'number', min: 0 },
    team: { description: 'Game-defined team identifier.', type: 'number' },
    seat: { description: 'Player seat; -1 means unassigned.', type: 'number', min: -1 },
  },
});
markPremadeActor(PlayerState);
