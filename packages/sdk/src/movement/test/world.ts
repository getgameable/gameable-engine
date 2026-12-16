import {
  loadJolt,
  createPhysicsWorld,
  type PhysicsWorld,
  type BodyArgs,
} from '@gameable/physics-jolt';
import { joltMoveQuery } from '../../../../physics-jolt/src/testing/moveQuery.js';
import {
  createCharacterMovement,
  stepCharacterMovement,
  type Capsule,
  type MoveQuery,
} from '../index.js';
import type { Vec3 } from '../../types.js';

/**
 * Fixed test frame duration.
 *
 * @example const seconds = 60 * DT;
 */
export const DT = 1 / 60;
/**
 * Acceptance-test capsule in engine dimensions.
 *
 * @example const height = 2 * (CAPSULE.radius + CAPSULE.halfHeight);
 */
export const CAPSULE = { radius: 0.35, halfHeight: 0.55 };
/**
 * Zero movement input.
 *
 * @example m.tick(ZERO);
 */
export const ZERO = { x: 0, y: 0, z: 0 };
/**
 * Full positive-X acceleration input.
 *
 * @example m.tick(RIGHT);
 */
export const RIGHT = { x: 1, y: 0, z: 0 };
/**
 * Unit 45-degree acceleration input.
 *
 * @example m.tick(DIAGONAL);
 */
export const DIAGONAL = { x: Math.SQRT1_2, y: 0, z: Math.SQRT1_2 };
const live: PhysicsWorld[] = [];
let jolt: Awaited<ReturnType<typeof loadJolt>>;
/**
 * Load the shared Jolt WASM module before scenarios.
 *
 * @example await init();
 */
export async function init(): Promise<void> {
  jolt = await loadJolt();
}
/**
 * Dispose every test world after a scenario.
 *
 * @example cleanup();
 */
export function cleanup(): void {
  while (live.length) live.pop()?.dispose();
}
/**
 * Fill deterministic defaults for a real Jolt test body.
 *
 * @param overrides Body properties replacing the fixture defaults.
 * @returns Computed result; caller owns or borrows it as described above.
 * @example const args = body({id: 1});
 */
export function body(overrides: Partial<BodyArgs> & Pick<BodyArgs, 'id'>): BodyArgs {
  return {
    shape: 'box',
    dims: [0.5, 0.5, 0.5],
    position: [0, 0, 0],
    rotation: [0, 0, 0, 1],
    mass: 0,
    kind: 'static',
    layer: 1,
    mask: 0xffff,
    friction: 0,
    restitution: 0,
    ...overrides,
  };
}
/**
 * Create and track a test world with an optional floor.
 *
 * @param floor Whether to create a continuous ground plane.
 * @returns Computed result; caller owns or borrows it as described above.
 * @example await init(); const w = world(); cleanup();
 */
export function world(floor = true): PhysicsWorld {
  const w = createPhysicsWorld(jolt, { maxBodies: 256, gravity: [0, -9.81, 0] });
  live.push(w);
  if (floor) w.addBody(body({ id: 1, dims: [30, 0.05, 30], position: [0, -0.05, 0] }));
  return w;
}
/**
 * Create an independent movement fixture in a real world.
 *
 * @param w Real Jolt test world.
 * @param p Mutable capsule centre in metres.
 * @param capsule Full movement capsule dimensions.
 * @param ignoreBody Optional mover body excluded from its own queries.
 * @returns Independent state, query and tick helpers.
 * @example await init(); const m = mover(world()); m.run(60); cleanup();
 */
export function mover(
  w: PhysicsWorld,
  p: Vec3 = { x: 0, y: 0.9215, z: 0 },
  capsule: Capsule = CAPSULE,
  ignoreBody?: number,
) {
  const cm = createCharacterMovement(),
    query: MoveQuery = joltMoveQuery(w, capsule, { mask: 0xffff, ignoreBody, layer: 4 });
  return {
    cm,
    p,
    query,
    capsule,
    tick(input = ZERO, jump = false, dt = DT) {
      stepCharacterMovement(cm, query, capsule, p, { acceleration: input, jump }, dt);
    },
    run(frames: number, input = ZERO) {
      for (let f = 0; f < frames; f++) this.tick(input);
    },
  };
}

/**
 * Print measured scenario data through Vitest's process output.
 *
 * @param label Scenario name.
 * @param value Measured values.
 * @example report('wall', {gap: 0.001});
 */
export function report(label: string, value: unknown): void {
  process.stdout.write(label + ' ' + JSON.stringify(value) + '\n');
}
