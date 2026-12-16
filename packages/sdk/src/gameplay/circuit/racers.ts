import { storeSafePose } from './respawn';
import type { CircuitState } from './state';
import type { CircuitRace, RecordState } from './types';
import { rank } from './standings';

/**
 * Find a registered stable identity without allocating.
 *
 * @param state Shared circuit storage.
 * @param id Stable racer id.
 * @returns Borrowed record, when registered.
 */
export function find(state: CircuitState, id: number): RecordState | undefined {
  const { records } = state;
  for (let i = 0; i < records.length; i++) if (records[i].racer === id) return records[i];
}
/**
 * Update the reusable safe pose after an accepted gate.
 *
 * @param state Shared circuit storage.
 * @param r Racer record.
 * @param gate Accepted gate index.
 */
export function safe(state: CircuitState, r: RecordState, gate: number): void {
  const g = state.gates[gate],
    o = g.respawnOffset,
    x = o?.[0] ?? 0,
    y = o?.[1] ?? 1,
    z = o?.[2] ?? -1;
  const s = Math.sin(g.yaw),
    c = Math.cos(g.yaw),
    p = r.respawnPose.position;
  p[0] = g.position[0] + x * c + z * s;
  p[1] = g.position[1] + y;
  p[2] = g.position[2] - x * s + z * c;
  r.respawnPose.yaw = g.yaw;
  storeSafePose(state, r);
}
/**
 * Create registration and identity adapters over the shared roster.
 *
 * @param state Shared circuit storage.
 * @param getRace Access the composed public lifecycle.
 * @returns Racer registration, rebinding and participation adapters.
 */
export function createRacers(
  state: CircuitState,
  getRace: () => CircuitRace,
): Pick<
  CircuitRace,
  | 'register'
  | 'bindEntity'
  | 'unregister'
  | 'disconnect'
  | 'spectate'
  | 'markTeleported'
  | 'progress'
> {
  const { options, records, gates, count } = state;
  return {
    register(_ctx, spec) {
      if (
        !Number.isSafeInteger(spec.racer) ||
        spec.racer < 0 ||
        (spec.seat !== null && (!Number.isInteger(spec.seat) || spec.seat < 0)) ||
        !Number.isInteger(spec.entity) ||
        spec.entity < 0
      )
        throw new Error('Invalid racer');
      let r = find(state, spec.racer);
      for (const other of records)
        if (
          other !== r &&
          ((spec.seat !== null && other.seat === spec.seat) ||
            (spec.entity !== 0 && other.entity === spec.entity))
        )
          throw new Error('Seat/entity already registered; unregister previous identity');
      if (r) {
        if (r.seat !== spec.seat) throw new Error('Racer identity changed seat');
        getRace().bindEntity(spec.racer, spec.entity);
        return r;
      }
      if (records.length >= options.maxRacers || gates.length !== count)
        throw new Error('Circuit not initialized or capacity exceeded');
      r = {
        ...spec,
        completedLaps: 0,
        nextGate: 1,
        lastGate: 0,
        segmentDistance: 0,
        place: 0,
        finishPlace: 0,
        finishedAt: null,
        status: 'active',
        respawnPose: { position: [0, 0, 0], yaw: 0 },
        previous: [0, 0, 0],
        current: [0, 0, 0],
        history: false,
        respawnAt: -1,
      };
      safe(state, r, 0);
      records.push(r);
      rank(state);
      return r;
    },
    bindEntity(id, entity) {
      const r = find(state, id);
      if (!r) throw new Error('Unknown racer');
      if (!Number.isInteger(entity) || entity < 0) throw new Error('Invalid entity');
      for (const other of records)
        if (other !== r && entity !== 0 && other.entity === entity)
          throw new Error('Entity already registered');
      r.entity = entity;
      r.respawnAt = -1;
      storeSafePose(state, r);
      r.history = false;
      r.status = r.finishPlace ? 'finished' : 'active';
      rank(state);
    },
    unregister(id) {
      const r = find(state, id);
      if (r) records.splice(records.indexOf(r), 1);
      rank(state);
    },
    disconnect(id) {
      if (options.resetOnDisconnect) getRace().unregister(id);
      else {
        const r = find(state, id);
        if (r) {
          r.status = 'disconnected';
          r.history = false;
        }
        rank(state);
      }
    },
    spectate(id, value) {
      const r = find(state, id);
      if (r) {
        r.status = value ? 'spectating' : r.finishPlace ? 'finished' : 'active';
        r.history = false;
      }
      rank(state);
    },
    markTeleported(id) {
      const r = find(state, id);
      if (r) r.history = false;
    },
    progress: (id) => find(state, id),
  };
}
