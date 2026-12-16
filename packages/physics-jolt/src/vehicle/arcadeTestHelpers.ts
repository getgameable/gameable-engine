import { loadJolt } from '../jolt';
import { createPhysicsWorld, type PhysicsWorld, type Vec3 } from '../world';
import { resolveVehicleSettings } from './handlingSettings';
import type { ArcadeVehicle } from './arcadeVehicle';
import type { VehicleInput } from './handlingTypes';

export const DT = 1 / 60;
export const DRIVE: VehicleInput = { throttle: 1, steer: 0, brake: 0, handbrake: 0 };
export const BRAKE: VehicleInput = { throttle: 0, steer: 0, brake: 1, handbrake: 0 };
export const COAST: VehicleInput = { throttle: 0, steer: 0, brake: 0, handbrake: 0 };
export const settings = resolveVehicleSettings('arcade');

/**
 * Make a deterministic real-Jolt fixture; all lengths are half extents.
 *
 * @returns A fixture world to dispose after the test.
 *
 * @param floor - Include a flat static floor.
 */
export async function setup(floor = true): Promise<PhysicsWorld> {
  const world = createPhysicsWorld(await loadJolt(), { gravity: [0, -9.81, 0] });
  if (floor) ground(world, 1, [0, -1, 0], [10000, 1, 10000]);
  return world;
}

/**
 *
 * @param world - Owning physics world.
 * @param id - Guest body handle.
 * @param position - World-space position in metres.
 * @param dims - Box half extents in metres.
 */
export function ground(world: PhysicsWorld, id: number, position: Vec3, dims: number[]): void {
  world.addBody({
    id,
    shape: 'box',
    dims,
    position,
    rotation: [0, 0, 0, 1],
    mass: 0,
    kind: 'static',
    layer: 2,
    mask: 0xffff,
    friction: 0.8,
    restitution: 0,
  });
}

/**
 *
 * @param world - Owning physics world.
 * @param id - Guest body handle.
 * @param position - World-space position in metres.
 */
/**
 * Create a fixture chassis and its attachment.
 *
 * @param world - Owning fixture world.
 * @param id - Guest body handle.
 * @param position - Initial world position in metres.
 * @returns A world-owned vehicle.
 */
export function car(world: PhysicsWorld, id = 2, position: Vec3 = [0, 0.8, 0]): ArcadeVehicle {
  world.addBody({
    id,
    shape: 'box',
    dims: [...settings.halfExtents],
    position,
    rotation: [0, 0, 0, 1],
    mass: settings.mass,
    kind: 'dynamic',
    layer: 1,
    mask: 0xffff,
    friction: 0.4,
    restitution: 0,
    angularDamping: 0.3,
  });
  return world.createArcadeVehicle(id, settings);
}

/**
 *
 * @param world - Owning physics world.
 * @param vehicle - World-owned vehicle attachment.
 * @param steps - Number of fixed steps.
 * @param input - Finite normalized control intent.
 * @param grip - Tire grip multiplier.
 */
export function run(
  world: PhysicsWorld,
  vehicle: ArcadeVehicle,
  steps: number,
  input = BRAKE,
  grip = 1,
): void {
  for (let i = 0; i < steps; i++) {
    world.setVehicleInput(vehicle, input, grip);
    world.step(DT);
  }
}

/**
 *
 * @param world - Owning physics world.
 * @param vehicle - World-owned vehicle attachment.
 */
/**
 * Read a fixture chassis transform.
 *
 * @param world - Owning fixture world.
 * @param vehicle - Fixture attachment.
 * @returns Seven pose floats.
 */
export function pose(world: PhysicsWorld, vehicle: ArcadeVehicle): Float32Array {
  const p = new Float32Array(7);
  world.readBodyPose(vehicle.body, p, 0);
  return p;
}
