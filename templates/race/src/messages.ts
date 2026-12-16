/** Downstream prediction freeze and the player's ready toggle. */
import { defineMessage, hasKeys } from 'gameable';
const hasRound = hasKeys('round');
/** A seat has finished loading the racers for this round. */
export const Loaded = defineMessage(
  'race-loaded',
  (p): p is { round: number } =>
    hasRound(p) &&
    typeof p.round === 'number' &&
    Number.isFinite(p.round) &&
    Number.isInteger(p.round),
  { maxBytes: 64 },
);
const hasFrozen = hasKeys('frozen');
export const Freeze = defineMessage(
  'race-freeze',
  (p): p is { frozen: boolean } => hasFrozen(p) && typeof p.frozen === 'boolean',
  { maxBytes: 32 },
);
export const Ready = defineMessage('race-ready', (p): p is null => p === null, { maxBytes: 8 });
