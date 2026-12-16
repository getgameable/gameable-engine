import type { RaceModel } from '../src/hudModel';

/** @returns Two racing seats, ready to report a round's load. */
export function pageModel(): RaceModel {
  return {
    phase: 'lobby', round: 1, revision: 1, seconds: 0, me: 0, grounded: true,
    roster: [0, 1].map((seat) => ({
      seat, entity: seat + 1, name: `Player ${seat + 1}`, ready: false,
      loaded: false, place: 0, spectator: false,
    })),
    sfx: { sequence: 0, events: [] },
  };
}
