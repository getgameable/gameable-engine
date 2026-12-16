import { createPublication } from './publication';
import { createRespawn, prepareCircuitRespawn } from './respawn';
import { describeModule } from '../moduleCatalog';
import { createRacers } from './racers';
import { createCrossing } from './crossing';
import { createSnapshot } from './snapshot';
import { initialize } from './initialize';
import type { CircuitState } from './state';
import type { CircuitOptions, CircuitRace } from './types';

/**
 * Create independent lap/places state. Start expects gate 1; only a full ordered circuit awards a lap.
 *
 * @param options Circuit identity, gate geometry and capacity.
 * @returns Preallocated crossing/ranking system and explicit snapshot adapter.
 * @example
 * ```ts
 * import { createCircuitRace } from 'gameable';
 * const race = createCircuitRace({id:'track',laps:2,maxRacers:4,gates:[{position:[0,0,0],yaw:0,halfExtents:[3,2,1]},{position:[0,0,10],yaw:0,halfExtents:[3,2,1]}]});
 * console.log(race.standings);
 * ```
 */
export function createCircuitRace(options: CircuitOptions): CircuitRace {
  const count = options.gates.length;
  if (count < 2) throw new Error(`Circuit ${options.id}: needs at least 2 gates`);
  if (
    !options.id ||
    !Number.isInteger(options.laps) ||
    options.laps < 1 ||
    !Number.isInteger(options.maxRacers) ||
    options.maxRacers < 1 ||
    (options.racerRadius !== undefined &&
      (!Number.isFinite(options.racerRadius) || options.racerRadius <= 0))
  )
    throw new Error('Invalid circuit configuration');
  const state: CircuitState = {
    options,
    count,
    gates: [],
    sections: [],
    records: [],
    standings: [],
    nextFinish: 1,
    occupancy: [],
  };
  const reset = (): void => {
    state.records.length = 0;
    state.standings.length = 0;
    state.nextFinish = 1;
  };
  const publication = createPublication(options.id, options.maxRacers);
  const respawn = createRespawn(state);
  const crossing = createCrossing(state, () => race);
  const race: CircuitRace = {
    standings: state.standings,
    init(ctx) {
      state.race = race;
      prepareCircuitRespawn(state, ctx);
      initialize(state, race);
      publication.init(ctx);
    },
    reset,
    ...createRacers(state, () => race),
    ...crossing,
    respawn: respawn.respawn,
    system(ctx) {
      respawn.retry(ctx);
      crossing.system(ctx);
      publication.system(ctx, state.standings);
    },
    ...createSnapshot(state, () => {
      race.reset();
    }),
  };
  return race;
}

describeModule({
  name: 'createCircuitRace',
  category: 'race',
  description:
    'Circuit laps and live places; publishes full circuits[id] HUD standings with revision-on-change for clients and late joiners. Read with circuitStandings(adapter.hudModel, id). Shares the match HUD transport; compose custom HUD data in a single publisher. Needs gates as positions/yaw/half-extents or named box actors; optional section line. Teleport adapters must reset crossing history.',
  aliases: ['lap', 'laps', 'circuit', 'places', 'positions', 'standings', 'race order'],
  options: {
    id: { type: 'string', description: 'Unique race id.' },
    laps: { type: 'number', description: 'Lap count.', min: 1 },
    maxRacers: { type: 'number', description: 'Racer capacity.', min: 1 },
    gates: {
      type: 'array',
      description: 'Ordered gate geometry or actor names; start is zero.',
      items: { type: 'string', description: 'Actor name or gate geometry.' },
    },
    line: {
      type: 'object',
      description: 'Section polylines or named spline.',
      optional: true,
    },
    racerRadius: {
      type: 'number',
      description: 'Respawn occupancy radius in metres.',
      default: 0.5,
      min: 0,
    },
    onRespawn: {
      type: 'function',
      description: 'After pawn respawn; adapter hook for vehicle reset.',
      optional: true,
    },
    resetOnDisconnect: {
      type: 'boolean',
      description: 'Remove disconnected identity.',
      default: false,
    },
  },
  example:
    "import { createCircuitRace } from 'gameable';\nconst race = createCircuitRace({id:'race',laps:2,maxRacers:4,gates:['start','turn']});\nconsole.log(race.standings);",
});
