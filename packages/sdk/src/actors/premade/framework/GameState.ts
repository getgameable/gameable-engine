import { defineActor, markPremadeActor } from '../../registry';
import { scene } from '../../components';
import type { ActorClass } from '../../types';
import type { MatchState } from './types';

/**
 * Mode-owned match mirrors; consumers should only read these.
 *
 * @example const state: MatchState = gameState()?.props.matchState ?? 'waitingToStart';
 */
export interface GameStateProps {
  readonly phase: string;
  readonly round: number;
  readonly phaseTimeRemaining: number;
  readonly teamScores: readonly number[];
  readonly matchState: MatchState;
  /** Normalized lifecycle for legacy and phased modes: waiting, inProgress or ended. */
  readonly rulesState: 'waiting' | 'inProgress' | 'ended';
  readonly elapsed: number;
  readonly remaining: number;
  readonly winners: readonly number[];
}

/**
 * Public match state maintained by GameMode.
 *
 * @example const remaining = gameState()?.props.remaining;
 */
export const GameState: ActorClass<GameStateProps> = defineActor('GameState', {
  description:
    'Read-only match lifecycle, clock and winners; rulesState normalizes legacy and phased modes to waiting, inProgress or ended.',
  category: 'Framework',

  components: { root: scene() },
  props: {
    phase: '',
    round: 0,
    phaseTimeRemaining: 0,
    teamScores: [] as number[],
    matchState: 'waitingToStart' as MatchState,
    rulesState: 'waiting' as GameStateProps['rulesState'],
    elapsed: 0,
    remaining: 0,
    winners: [] as number[],
  },
  propsMeta: {
    phase: { description: 'Active phase name; empty outside configured phases.', type: 'string' },
    round: { description: 'One-based round; zero before start.', type: 'number', min: 0 },
    phaseTimeRemaining: {
      description: 'Fixed-step phase countdown; zero for indefinite phases or sudden death.',
      type: 'number',
      min: 0,
      unit: 'seconds',
    },
    teamScores: {
      description: 'Accumulated points indexed by team id; teamScore reads this lane.',
      type: 'array',
      items: { description: 'Team points.', type: 'number' },
    },
    matchState: {
      description: 'Legacy lifecycle names; rulesState exposes the normalized lifecycle.',
      type: 'enum',
      values: ['waitingToStart', 'inProgress', 'waitingPostMatch'],
    },
    rulesState: {
      description:
        'Normalized lifecycle for all modes: waitingToStart maps to waiting, inProgress stays inProgress, waitingPostMatch maps to ended.',
      type: 'enum',
      values: ['waiting', 'inProgress', 'ended'],
    },
    elapsed: {
      description: 'Seconds played in this match.',
      type: 'number',
      min: 0,
      unit: 'seconds',
    },
    remaining: {
      description: 'Time remaining; zero with no time limit.',
      type: 'number',
      min: 0,
      unit: 'seconds',
    },
    winners: {
      description: 'Winning seats, including ties.',
      type: 'array',
      items: { description: 'Winning player seat.', type: 'number', min: 0 },
    },
  },
});
markPremadeActor(GameState);
