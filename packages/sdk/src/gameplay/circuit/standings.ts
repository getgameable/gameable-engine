import type { CircuitState } from './state';
import type { RecordState } from './types';

/**
 * Compare live race order with deterministic identity ties.
 *
 * @param a First racer.
 * @param b Second racer.
 * @returns Negative when a precedes b.
 */
export function compare(a: RecordState, b: RecordState): number {
  if (a.finishPlace || b.finishPlace)
    return a.finishPlace && b.finishPlace ? a.finishPlace - b.finishPlace : a.finishPlace ? -1 : 1;
  const inactiveA = a.status === 'active' ? 0 : 1,
    inactiveB = b.status === 'active' ? 0 : 1;
  return (
    inactiveA - inactiveB ||
    b.completedLaps - a.completedLaps ||
    b.lastGate - a.lastGate ||
    b.segmentDistance - a.segmentDistance ||
    a.racer - b.racer
  );
}
/**
 * Sort the borrowed standings in place with no temporary array.
 *
 * @param state Shared circuit storage.
 */
export function rank(state: CircuitState): void {
  const { records, standings } = state;
  for (let i = 0; i < records.length; i++) standings[i] = records[i];
  standings.length = records.length;
  for (let i = 1; i < standings.length; i++) {
    const value = standings[i];
    let j = i;
    while (j > 0 && compare(value, standings[j - 1]) < 0) {
      standings[j] = standings[j - 1];
      j--;
    }
    standings[j] = value;
  }
  for (let i = 0; i < standings.length; i++) standings[i].place = i + 1;
}
