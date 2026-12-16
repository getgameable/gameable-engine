import type { GameContext } from '../../defineGame';
import type { CircuitGate, CircuitPoint } from '../circuitProgress';

/**
 * Circuit configuration; array order is dense gate order, with gate zero the start.
 *
 * @example const options: CircuitOptions = {id:'race',laps:3,maxRacers:8,gates:[{position:[0,0,0],yaw:0,halfExtents:[3,2,1]},{position:[0,0,20],yaw:0,halfExtents:[3,2,1]}]};
 */
export interface CircuitOptions {
  id: string;
  laps: number;
  maxRacers: number;
  /**
   * Named box actors resolve once at init; explicit gates can be used without actors.
   */
  gates: readonly (CircuitGate | string)[];
  /**
   * One authored polyline per gate-to-next-gate section, or a named spline sampled at init.
   */
  line?: readonly (readonly CircuitPoint[])[] | { actor: string; component: string };
  resetOnDisconnect?: boolean;
  /** Occupancy sphere radius in metres; defaults to 0.5. */
  racerRadius?: number;
  /** Runs after pawn respawn; vehicle adapters can clear their simulation here. */
  onRespawn?: (ctx: GameContext, racer: Readonly<RaceProgress>) => void;
}
/**
 * Stable identity registration. Reuse the racer id only for the same person; unregister on seat reuse.
 *
 * @example const racer: CircuitRacer = {racer:42,seat:0,entity:12};
 */
export interface CircuitRacer {
  racer: number;
  seat: number | null;
  entity: number;
}
/**
 * Borrowed live progress; immutable to callers. FinishedAt uses the swept substep time.
 *
 * @example const show = (p: RaceProgress) => console.log(p.place, p.completedLaps);
 */
export interface RaceProgress extends CircuitRacer {
  completedLaps: number;
  nextGate: number;
  lastGate: number;
  segmentDistance: number;
  place: number;
  finishPlace: number;
  finishedAt: number | null;
  status: 'active' | 'disconnected' | 'spectating' | 'finished';
  respawnPose: { position: [number, number, number]; yaw: number };
}
export interface RecordState extends RaceProgress {
  previous: [number, number, number];
  current: [number, number, number];
  history: boolean;
  respawnAt: number;
}
/**
 * Circuit lifecycle and borrowed standings. Teleport adapters must call markTeleported before the next system.
 *
 * @example const configure = (o: CircuitOptions): CircuitRace => createCircuitRace(o);
 */
export interface CircuitRace {
  init(ctx: GameContext): void;
  system(ctx: GameContext): void;
  reset(): void;
  snapshot(): unknown;
  restore(state: unknown): void;
  register(ctx: GameContext, racer: CircuitRacer): RaceProgress;
  bindEntity(racer: number, entity: number): void;
  unregister(racer: number): void;
  disconnect(racer: number): void;
  spectate(racer: number, value: boolean): void;
  markTeleported(racer: number): void;
  /** Respawn at the last accepted gate. Returns false and retries every 0.25s while occupied. */
  respawn(ctx: GameContext, racer: number): boolean;
  progress(racer: number): Readonly<RaceProgress> | undefined;
  readonly standings: readonly Readonly<RaceProgress>[];
  /**
   * Internal adapter entry: must supply a genuine forward crossing, in global fraction/id order.
   */
  crossGate(ctx: GameContext, racer: number, gate: number, fraction: number): boolean;
}
