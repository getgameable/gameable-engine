/** Shared wire model: roster and private sound history belong to the authority. */
import type { Sound } from './events';
export interface RacerRow {
  seat: number;
  entity: number;
  name: string;
  ready: boolean;
  loaded: boolean;
  place: number;
  spectator: boolean;
}
export interface RaceModel {
  phase: string;
  round: number;
  revision: number;
  seconds: number;
  me: number;
  grounded: boolean;
  roster: RacerRow[];
  sfx: { sequence: number; events: { sequence: number; sound: Sound }[] };
}
