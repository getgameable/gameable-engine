/** Private collaboration storage; each factory set owns independent lanes. */
import type { GameContext } from '../defineGame';
import type { MatchModule } from './match';
import { MessageDef } from '../net/messages';
import { hasKeys } from '../net/messages';
const hasRound = hasKeys('round');
const hasFrozen = hasKeys('frozen');
// These engine-owned definitions do not reserve author message names merely by importing the SDK.
export const Ready = new MessageDef('race-ready', (p): p is null => p === null, 8);
export const Loaded = new MessageDef(
  'race-loaded',
  (p): p is { round: number } =>
    hasRound(p) &&
    typeof p.round === 'number' &&
    Number.isFinite(p.round) &&
    Number.isInteger(p.round),
  64,
);
export const Freeze = new MessageDef(
  'race-freeze',
  (p): p is { frozen: boolean } => hasFrozen(p) && typeof p.frozen === 'boolean',
  32,
);
export type Sound =
  | 'tick'
  | 'go'
  | 'jump'
  | 'land'
  | 'bump'
  | 'fall'
  | 'respawn'
  | 'checkpoint'
  | 'finish'
  | 'readyOn'
  | 'readyOff'
  | 'click';
export interface MatchInternals {
  frozen: Uint8Array;
  sounds: { sequence: number; events: { sequence: number; sound: Sound }[] }[];
  emit: (seat: number, sound: Sound) => void;
  respawn(ctx: GameContext, seat: number, start?: boolean): void;
  freezeFinishers: boolean;
}
export const internals = new WeakMap<MatchModule, MatchInternals>();
/**
 *
 * @param match Shared match state.
 * @returns The match-owned private storage.
 */
export function storage(match: MatchModule): MatchInternals {
  const value = internals.get(match);
  if (!value) throw new Error('Unknown match module');
  return value;
}
