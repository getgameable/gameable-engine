import type { GameContext } from '../../defineGame';
import type { RaceProgress } from './types';

const fields = [
  'racer',
  'seat',
  'entity',
  'completedLaps',
  'nextGate',
  'lastGate',
  'segmentDistance',
  'place',
  'finishPlace',
  'finishedAt',
  'status',
] as const;
type StandingRow = Omit<RaceProgress, 'respawnPose'>;
/**
 * Public circuit row, ordered by place; no authority crossing or respawn internals.
 *
 * @example const show = (row: CircuitStanding) => console.log(row.place, row.completedLaps);
 */
export type CircuitStanding = Readonly<Omit<RaceProgress, 'respawnPose'>>;
/**
 * Full circuit HUD publication. Revision advances only when a public row changes.
 *
 * @example const show = (state: CircuitStandings) => console.log(state.revision, state.rows);
 */
export interface CircuitStandings {
  readonly revision: number;
  readonly rows: readonly CircuitStanding[];
}
const publications = new WeakMap<object, Record<string, CircuitStandings>>();
/**
 * Read a circuit from a client's parsed HUD model (for example adapter.hudModel).
 * The HUD transport retains full state for late joiners; undefined means no publication yet.
 *
 * @param model Parsed HUD model.
 * @param id Circuit id.
 * @returns Borrowed published standings, or undefined before receipt.
 * @example const state = circuitStandings(adapter.hudModel, 'track'); console.log(state?.rows);
 */
export function circuitStandings(model: unknown, id: string): CircuitStandings | undefined {
  if (!model || typeof model !== 'object' || !('circuits' in model)) return undefined;
  const circuits = model.circuits as Record<string, CircuitStandings> | undefined;
  return circuits && Object.prototype.hasOwnProperty.call(circuits, id) ? circuits[id] : undefined;
}
/**
 * Preallocate row copies and views; HUD serialization follows the match HUD publication path.
 *
 * @param id Circuit id.
 * @param capacity Maximum racers.
 * @returns Init and frame publication adapters.
 * @example const publication = createPublication('track', 8); console.log(publication);
 */
export function createPublication(id: string, capacity: number) {
  const rows = Array.from({ length: capacity }, (): StandingRow => ({
    racer: 0,
    seat: null,
    entity: 0,
    completedLaps: 0,
    nextGate: 0,
    lastGate: 0,
    segmentDistance: 0,
    place: 0,
    finishPlace: 0,
    finishedAt: null,
    status: 'active',
  }));
  const views = Array.from({ length: capacity + 1 }, (_, count) => rows.slice(0, count));
  const model = { revision: 0, rows: views[0] };
  let envelope: { circuits: Record<string, CircuitStandings> };
  return {
    init(ctx: GameContext) {
      let circuits = publications.get(ctx.world);
      if (!circuits)
        publications.set(
          ctx.world,
          (circuits = Object.create(null) as Record<string, CircuitStandings>),
        );
      circuits[id] = model;
      envelope = { circuits };
      model.revision = 0;
      model.rows = views[0];
    },
    system(ctx: GameContext, standings: readonly Readonly<RaceProgress>[]) {
      if (ctx.net.role === 'client') return;
      let changed = model.rows.length !== standings.length;
      for (let i = 0; i < standings.length; i++) {
        const source = standings[i],
          target = rows[i];
        for (const field of fields) if (target[field] !== source[field]) changed = true;
        target.racer = source.racer;
        target.seat = source.seat;
        target.entity = source.entity;
        target.completedLaps = source.completedLaps;
        target.nextGate = source.nextGate;
        target.lastGate = source.lastGate;
        target.segmentDistance = source.segmentDistance;
        target.place = source.place;
        target.finishPlace = source.finishPlace;
        target.finishedAt = source.finishedAt;
        target.status = source.status;
      }
      model.rows = views[standings.length];
      if (changed) model.revision++;
      for (const player of ctx.players.list) player.hud.set(envelope);
    },
  };
}
