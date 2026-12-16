// Compiled copy of the vehicles reference recipe; kept identical by its integration test.
import {
  actors,
  applyVehicleImpulse,
  defineProjectile,
  setVehicleGrip,
  spawnActor,
  VehicleGripVolume,
  Velocity,
  vehicleStateOf,
} from '../../../index';
import type { ActorHandle, GameContext } from '../../../index';

const kick = { x: 0, y: 0, z: 0 };
const behind = { x: 0, y: 0, z: 0 };
/** Homing effect-only rocket used by the documented vehicle weapons recipe. */
export const Rocket = defineProjectile('VehicleRecipeRocket', {
  props: { speed: 60, gravityScale: 0, damage: 0, hitResponse: 'effect' },
  onProjectileHit(_self, hit, ctx) {
    const car = actors.of(hit.entity);
    if (!car || !vehicleStateOf(car)) return;
    // Oppose motion, plus a sideways kick at the impact point to spin the chassis.
    kick.x = 2000 - Velocity.x[car.entity] * 500;
    kick.y = 0;
    kick.z = -Velocity.z[car.entity] * 500;
    applyVehicleImpulse(ctx, car, kick, hit.point);
    setVehicleGrip(ctx, car, 'rocket', 0.3, ctx.elapsed + 0.6);
  },
});
/**
 * Fire toward the car selected by the game's race standings.
 *
 * @param ctx Frame context.
 * @param shooter Launching vehicle.
 * @param carAhead Vehicle selected from standings.
 */
export function fireRocket(ctx: GameContext, shooter: ActorHandle, carAhead: ActorHandle): void {
  spawnActor(ctx, Rocket, {
    position: shooter.position,
    owner: shooter,
    props: { homingTarget: carAhead.entity },
  });
}
/**
 * Drop oil behind a moving car; stationary cars use their current position.
 *
 * @param ctx Frame context.
 * @param car Vehicle dropping oil.
 */
export function dropOil(ctx: GameContext, car: ActorHandle): void {
  const e = car.entity;
  const speed = Math.hypot(Velocity.x[e], Velocity.z[e]);
  const distance = speed > 0.1 ? 4 / speed : 0;
  behind.x = car.position.x - Velocity.x[e] * distance;
  behind.y = car.position.y;
  behind.z = car.position.z - Velocity.z[e] * distance;
  spawnActor(ctx, VehicleGripVolume, {
    position: behind,
    props: { radius: 2, duration: 8, gripScale: 0.15, recovery: 1 },
  });
}
