import { storeSafePose } from './respawn';
import { rank } from './standings';
import type { CircuitState } from './state';
import type { CircuitRace, RecordState } from './types';

/**
 * Create isolated snapshot validation and restore adapters.
 *
 * @param state Shared circuit storage.
 * @param reset Clear the live roster after successful validation.
 * @returns Snapshot and restore adapters.
 */
export function createSnapshot(
  state: CircuitState,
  reset: () => void,
): Pick<CircuitRace, 'snapshot' | 'restore'> {
  const { options, count, records } = state;
  return {
    snapshot() {
      return JSON.parse(
        JSON.stringify({
          version: 1,
          id: options.id,
          nextFinish: state.nextFinish,
          records,
        }),
      ) as unknown;
    },
    restore(snapshot) {
      // Validate in an isolated copy before mutating the live roster.
      const s = JSON.parse(JSON.stringify(snapshot)) as {
        version: number;
        id: string;
        nextFinish: number;
        records: RecordState[];
      };
      if (
        s.version !== 1 ||
        s.id !== options.id ||
        !Array.isArray(s.records) ||
        s.records.length > options.maxRacers ||
        !Number.isInteger(s.nextFinish) ||
        s.nextFinish < 1
      )
        throw new Error('Invalid circuit snapshot');
      const ids = new Set<number>(),
        seats = new Set<number>(),
        entities = new Set<number>(),
        finishes = new Set<number>();
      for (const r of s.records) {
        r.respawnAt = (r as Partial<RecordState>).respawnAt ?? -1;
        if (
          !Number.isSafeInteger(r.racer) ||
          r.racer < 0 ||
          ids.has(r.racer) ||
          (r.seat !== null && (!Number.isInteger(r.seat) || r.seat < 0 || seats.has(r.seat))) ||
          !Number.isInteger(r.entity) ||
          r.entity < 0 ||
          (r.entity !== 0 && entities.has(r.entity)) ||
          !Number.isInteger(r.completedLaps) ||
          r.completedLaps < 0 ||
          r.completedLaps > options.laps ||
          !Number.isInteger(r.lastGate) ||
          r.lastGate < 0 ||
          r.lastGate >= count ||
          r.nextGate !== (r.lastGate + 1) % count ||
          !['active', 'finished', 'disconnected', 'spectating'].includes(r.status) ||
          !Number.isInteger(r.finishPlace) ||
          r.finishPlace < 0 ||
          r.finishPlace >= s.nextFinish ||
          (r.finishPlace > 0 &&
            (finishes.has(r.finishPlace) ||
              r.completedLaps !== options.laps ||
              r.finishedAt === null)) ||
          (r.finishPlace === 0 &&
            (r.completedLaps === options.laps ||
              r.finishedAt !== null ||
              r.status === 'finished')) ||
          !Number.isFinite(r.segmentDistance) ||
          r.segmentDistance < 0 ||
          typeof r.history !== 'boolean' ||
          !Number.isFinite(r.respawnAt) ||
          (r.finishedAt !== null && !Number.isFinite(r.finishedAt)) ||
          !Number.isFinite(r.respawnPose.yaw) ||
          [r.previous, r.current, r.respawnPose.position].some(
            (p) =>
              !Array.isArray(p) ||
              (p as readonly number[]).length !== 3 ||
              p.some((v) => !Number.isFinite(v)),
          )
        )
          throw new Error('Invalid circuit racer snapshot');
        ids.add(r.racer);
        if (r.finishPlace) finishes.add(r.finishPlace);
        if (r.seat !== null) seats.add(r.seat);
        if (r.entity) entities.add(r.entity);
      }
      reset();
      state.nextFinish = s.nextFinish;
      for (const r of s.records) {
        records.push(r);
        storeSafePose(state, r);
      }
      rank(state);
    },
  };
}
