import type { GameContext } from '../../defineGame';
import { Player, Transform, Velocity, hasComponent } from '../../ecs';
import { actorState } from '../../actors/state';
import { worldState } from '../../actors/premade/world/state';
import { respawnPlayer } from '../../actors/premade/world/respawnPlayer';
import { resetCircuitVehicle } from '../../actors/premade/framework/vehicleRespawn';
import { find } from './racers';
import type { CircuitState } from './state';
import type { CircuitRace, RecordState } from './types';

const worlds = new WeakMap<object, CircuitState[]>();

/**
 * Route a registered vehicle through its circuit, including deferred occupancy retries.
 *
 * @param ctx Current context.
 * @param entity Vehicle entity.
 * @returns Whether a circuit owns the entity, even when placement is deferred.
 * @example respawnCircuitRacer(ctx, pawn.entity);
 */
export function respawnCircuitRacer(ctx: GameContext, entity: number): boolean {
  const races = worlds.get(actorState());
  if (!races) return false;
  for (const state of races)
    for (const racer of state.records) {
      if (racer.entity !== entity) continue;
      if (racer.respawnAt < 0) state.race?.respawn(ctx, racer.racer);
      return true;
    }
  return false;
}

/**
 * Initialize occupancy membership once per guest, including independent circuits.
 *
 * @param state Circuit state.
 * @param ctx Current context.
 */
export function prepareCircuitRespawn(state: CircuitState, ctx: GameContext): void {
  state.context = ctx;
  const key = actorState();
  let races = worlds.get(key);
  if (!races) worlds.set(key, (races = []));
  if (!races.includes(state)) races.push(state);
  state.occupancy = races;
}

/**
 * Copy the safe pose into the reusable world respawn record.
 *
 * @param state Circuit state.
 * @param r Registered racer.
 */
export function storeSafePose(state: CircuitState, r: RecordState): void {
  if (!state.context || !r.entity) return;
  const points = worldState(state.context).checkpoints;
  let point = points.get(r.entity);
  if (!point) {
    point = { position: { x: 0, y: 0, z: 0 }, yaw: 0 };
    points.set(r.entity, point);
  }
  const p = r.respawnPose.position;
  point.position.x = p[0];
  point.position.y = p[1];
  point.position.z = p[2];
  point.yaw = r.respawnPose.yaw;
}

/**
 * Test live players and registered racers against an occupancy sphere.
 *
 * @param state Circuit state.
 * @param entity Entity to ignore.
 * @param x Candidate x.
 * @param y Candidate y.
 * @param z Candidate z.
 * @returns Whether another pawn occupies the candidate.
 */
function occupied(state: CircuitState, entity: number, x: number, y: number, z: number): boolean {
  const ctx = state.context;
  if (!ctx) return false;
  for (let e = 1; e < Transform.x.length; e++) {
    if (e === entity || !hasComponent(ctx.world, e, Transform)) continue;
    let radius = e === ctx.player || hasComponent(ctx.world, e, Player) ? 0.5 : 0;
    for (let i = 0; i < state.occupancy.length; i++) {
      const race = state.occupancy[i];
      for (let j = 0; j < race.records.length; j++) {
        const r = race.records[j];
        if (r.entity === e && r.status !== 'disconnected' && r.status !== 'spectating')
          radius = Math.max(radius, race.options.racerRadius ?? 0.5);
      }
    }
    if (!radius) continue;
    const dx = x - Transform.x[e],
      dy = y - Transform.y[e],
      dz = z - Transform.z[e];
    const clearance = radius + (state.options.racerRadius ?? 0.5);
    if (dx * dx + dy * dy + dz * dz < clearance * clearance) return true;
  }
  return false;
}

/**
 * Create pawn respawn and bounded occupancy retry adapters.
 *
 * @param state Circuit state.
 * @returns Respawn request and retry system.
 */
export function createRespawn(state: CircuitState): {
  respawn: CircuitRace['respawn'];
  retry(ctx: GameContext): void;
} {
  /**
   * Try the safe pose and eight fallback slots, deferring when blocked.
   *
   * @param ctx Current context.
   * @param id Stable racer id.
   * @returns Whether the pawn was placed.
   */
  function respawn(ctx: GameContext, id: number): boolean {
    const r = find(state, id);
    if (
      !r ||
      !r.entity ||
      ctx.net.role === 'client' ||
      !hasComponent(ctx.world, r.entity, Transform)
    )
      return false;
    const p = r.respawnPose.position,
      yaw = r.respawnPose.yaw;
    const step = 2 * (state.options.racerRadius ?? 0.5) + 0.1;
    const s = Math.sin(yaw),
      c = Math.cos(yaw);
    for (let slot = 0; slot < 9; slot++) {
      const col = slot === 0 ? 0 : ((slot - 1) % 3) - 1;
      const row = slot === 0 ? 0 : -1 - Math.floor((slot - 1) / 3);
      const x = p[0] + step * (col * c + row * s);
      const z = p[2] + step * (-col * s + row * c);
      if (occupied(state, r.entity, x, p[1], z)) continue;
      storeSafePose(state, r);
      const point = worldState(ctx).checkpoints.get(r.entity);
      if (!point) return false;
      point.position.x = x;
      point.position.z = z;
      respawnPlayer(ctx, r.entity);
      ctx.physics.setVelocity(r.entity, 0, 0, 0, 0, 0, 0);
      r.history = false;
      r.respawnAt = -1;
      resetCircuitVehicle(ctx, r);
      state.options.onRespawn?.(ctx, r);
      return true;
    }
    r.history = false;
    r.respawnAt = ctx.elapsed + 0.25;
    Velocity.x[r.entity] = Velocity.y[r.entity] = Velocity.z[r.entity] = 0;
    ctx.physics.setVelocity(r.entity, 0, 0, 0, 0, 0, 0);
    return false;
  }
  return {
    respawn,
    retry(ctx) {
      for (let i = 0; i < state.records.length; i++) {
        const r = state.records[i];
        if (r.respawnAt >= 0 && ctx.elapsed >= r.respawnAt) respawn(ctx, r.racer);
      }
    },
  };
}
