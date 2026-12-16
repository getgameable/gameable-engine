import type { ActorHandle } from '../../types';
import type { GameContext } from '../../../defineGame';

/**
 * Match lifecycle.
 *
 * @example const state: MatchState = 'waitingToStart';
 */
export type MatchState = 'waitingToStart' | 'inProgress' | 'waitingPostMatch';

/**
 * Match rules and framework classes.
 *
 * @example const rules: Partial<GameModeProps> = { matchTime: 60 };
 */
export interface GameModeProps {
  /** Ordered phases, repeated for each round; an empty list keeps legacy match flow. */
  phases: readonly { name: string; duration: number | null; respawn?: boolean }[];
  rounds: number;
  roundsToWin: number;
  teams: readonly { name: string; maxSize: number }[];
  autoAssign: 'balanced' | 'none';
  friendlyFire: boolean;
  allowLateJoin: boolean;
  lastTeamStanding: boolean;
  tieBreak: 'draw' | 'suddenDeath';
  minPlayers: number;
  startDelay: number;
  matchTime: number;
  scoreToWin: number;
  killScore: number;
  respawnDelay: number;
  restartAfter: number;
  playerControllerClass: string;
  playerStateClass: string;
  gameStateClass: string;
}

/**
 * Mode extension points, independent of actor tick.
 *
 * @example const hooks: GameModeHooks<GameModeProps> = {};
 */
export interface GameModeHooks<P extends object> {
  onPhaseStarted?(self: ActorHandle<P>, event: Readonly<RuleEvent>, ctx: GameContext): void;
  onPhaseEnded?(self: ActorHandle<P>, event: Readonly<RuleEvent>, ctx: GameContext): void;
  onRoundStarted?(self: ActorHandle<P>, event: Readonly<RuleEvent>, ctx: GameContext): void;
  onRoundEnded?(self: ActorHandle<P>, event: Readonly<RuleEvent>, ctx: GameContext): void;
  onMatchEnded?(self: ActorHandle<P>, event: Readonly<RuleEvent>, ctx: GameContext): void;
  onPostLogin?(self: ActorHandle<P>, controller: ActorHandle, ctx: GameContext): void;
  onLogout?(self: ActorHandle<P>, controller: ActorHandle, ctx: GameContext): void;
  readyToStartMatch?(self: ActorHandle<P>, ctx: GameContext): boolean;
  readyToEndMatch?(self: ActorHandle<P>, ctx: GameContext): boolean;
  onMatchStateChanged?(self: ActorHandle<P>, state: MatchState, ctx: GameContext): void;
  onPlayerDied?(
    self: ActorHandle<P>,
    victim: ActorHandle,
    killer: ActorHandle | null,
    ctx: GameContext,
  ): void;
}

/**
 * Borrowed lifecycle payload; winner is a team id or player seat, null for a draw.
 *
 * @example const result: RuleEvent = { phase: 'round', round: 1, winner: null };
 */
export interface RuleEvent {
  phase: string;
  round: number;
  winner: number | null;
}
