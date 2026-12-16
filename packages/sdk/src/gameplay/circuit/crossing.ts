import { Transform } from '../../ecs';
import { crossingFraction, sectionDistance } from '../circuitProgress';
import { find, safe } from './racers';
import { rank } from './standings';
import type { CircuitState } from './state';
import type { CircuitRace } from './types';

/**
 * Create the preallocated swept crossing and ordered lap adapters.
 *
 * @param state Shared circuit storage.
 * @param getRace Access the composed public lifecycle.
 * @returns Crossing acceptance and per-frame system.
 */
export function createCrossing(
  state: CircuitState,
  getRace: () => CircuitRace,
): Pick<CircuitRace, 'crossGate' | 'system'> {
  const { options, count, gates, records } = state;
  const capacity = options.maxRacers * count;
  const hitRacer = new Int32Array(capacity),
    hitGate = new Int32Array(capacity),
    hitTime = new Float64Array(capacity);
  return {
    crossGate(ctx, id, gate, fraction) {
      const r = find(state, id);
      if (
        !r ||
        r.status !== 'active' ||
        r.respawnAt >= 0 ||
        r.finishPlace ||
        gate !== r.nextGate ||
        !Number.isFinite(fraction) ||
        fraction < 0 ||
        fraction > 1
      )
        return false;
      r.lastGate = gate;
      r.nextGate = (gate + 1) % count;
      r.segmentDistance = 0;
      safe(state, r, gate);
      if (gate === 0) {
        r.completedLaps++;
        if (r.completedLaps === options.laps) {
          r.finishPlace = state.nextFinish++;
          r.finishedAt = ctx.elapsed - ctx.dt + fraction * ctx.dt;
          r.status = 'finished';
        }
      }
      rank(state);
      return true;
    },
    system(ctx) {
      let hits = 0;
      for (let i = 0; i < records.length; i++) {
        const r = records[i];
        if (r.status !== 'active' || !r.entity || r.respawnAt >= 0) continue;
        const e = r.entity,
          p = r.current;
        p[0] = Transform.x[e];
        p[1] = Transform.y[e];
        p[2] = Transform.z[e];
        if (r.history)
          for (let g = 0; g < count; g++) {
            const t = crossingFraction(gates[g], r.previous, p);
            if (t < 0) continue;
            let j = hits;
            while (
              j > 0 &&
              (t < hitTime[j - 1] ||
                (t === hitTime[j - 1] &&
                  (r.racer < records[hitRacer[j - 1]].racer ||
                    (r.racer === records[hitRacer[j - 1]].racer && g < hitGate[j - 1]))))
            ) {
              hitTime[j] = hitTime[j - 1];
              hitRacer[j] = hitRacer[j - 1];
              hitGate[j] = hitGate[j - 1];
              j--;
            }
            hitTime[j] = t;
            hitRacer[j] = i;
            hitGate[j] = g;
            hits++;
          }
        r.previous[0] = p[0];
        r.previous[1] = p[1];
        r.previous[2] = p[2];
        r.history = true;
      }
      for (let i = 0; i < hits; i++)
        getRace().crossGate(ctx, records[hitRacer[i]].racer, hitGate[i], hitTime[i]);
      for (let i = 0; i < records.length; i++) {
        const r = records[i];
        if (r.status === 'active' && r.entity)
          r.segmentDistance = sectionDistance(r.current, state.sections[r.lastGate]);
      }
      rank(state);
    },
  };
}
