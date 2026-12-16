import type { GameContext } from '../../defineGame';
import type { CircuitGate, CircuitPoint } from '../circuitProgress';
import type { CircuitOptions, RecordState, CircuitRace } from './types';

/** Mutable storage shared by the circuit lifecycle adapters. */
export interface CircuitState {
  options: CircuitOptions;
  race?: CircuitRace;
  count: number;
  gates: CircuitGate[];
  sections: readonly (readonly CircuitPoint[])[];
  records: RecordState[];
  standings: RecordState[];
  nextFinish: number;
  context?: GameContext;
  occupancy: CircuitState[];
}
