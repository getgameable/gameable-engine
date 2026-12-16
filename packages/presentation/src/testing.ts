import type { MatchModel } from './models.js';
/** @returns A fresh authority match fixture. */
export const model = (): MatchModel => ({
  phase: 'lobby',
  round: 1,
  revision: 1,
  seconds: 0,
  me: 0,
  grounded: true,
  roster: [
    { seat: 0, entity: 7, name: 'Solo', ready: false, loaded: false, place: 0, spectator: false },
  ],
  sfx: { sequence: 0, events: [] },
});
