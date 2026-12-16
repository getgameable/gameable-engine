/**
 * A room with a made world: the world package opened on the room's physics (`openHeadlessWorld` of the world's
 * server), the riders' bodies and their moves from the seat (the characters' server), as the doors
 * `createEngineRoomGame` takes. The package is opened in the room's `prepareWorld`, before the guest's first step;
 * the doors forward to it from then on, and tell the script what the page's world bridge tells it.
 */
import type { AssetId } from '@gameable/sdk';
import {
  createRiderBodies,
  createRiderDoor,
  createSeatedMoveTimer,
  readRidingHeader,
  readRidingTakes,
  riderPlanOf,
  type RagdollPlan,
  type RiderDoor,
} from '@gameable/character/server';
import type { PhysicsService } from '@gameable/physics-jolt';
import type { ThingDoor } from '@gameable/wasm-host/server';
import {
  openHeadlessWorld,
  type HeadlessWorld,
  type HeadlessWorldOptions,
} from '@gameable/world/server';

/** How a thing's command, a seat or a rider's move is routed when the world is not open yet: ignored. */
export interface MadeWorldOptions {
  /** The package: its record, folder, file reader and decoder, as `openHeadlessWorld` takes them (no physics). */
  readonly world: Omit<HeadlessWorldOptions, 'physics' | 'jolt'>;
  /** Jolt, loaded (`loadJolt()` of the physics). */
  readonly jolt: HeadlessWorldOptions['jolt'];
  /**
   * Each character's exported `skeleton.json` (parsed), by its asset id: the thrown body's plan. A character
   * without one is thrown as nothing (the eject is refused).
   */
  readonly skeletons?: ReadonlyMap<AssetId, unknown> | ((bundle: AssetId) => unknown);
  /** The engine's riding set's bytes (`riding-v1.motion.bin`), for the moves from the seat; without it every move fails as `not-available`. */
  readonly riding?: Uint8Array;
  /** The simulation's step, seconds. Default 1/60. */
  readonly stepSeconds?: number;
}

/** The doors a room with a made world hands `createEngineRoomGame`. */
export interface MadeWorldDoors {
  /** Opens the package on the room's physics: the room's `prepareWorld`. */
  prepareWorld(physics: PhysicsService): Promise<void>;
  /** Each simulation step: the room's `stepWorld`. */
  stepWorld(physics: PhysicsService, nowMs: number): void;
  readonly things: ThingDoor;
  readonly riders: RiderDoor;
  /** The world once open, or null. */
  readonly world: HeadlessWorld | null;
  /** The world out of the physics. */
  dispose(): void;
}

/**
 * The doors of a room with a made world.
 *
 * @param options The package, the characters' skeletons, the riding set.
 * @returns The doors, to spread into `createEngineRoomGame`'s options.
 *
 * @example
 * ```ts
 * import { createMadeWorldDoors } from 'gameable/net/server';
 *
 * const doors = createMadeWorldDoors({ world: { record, base, file }, jolt, skeletons });
 * const game = await createEngineRoomGame({ definition, prepareWorld: doors.prepareWorld, stepWorld: doors.stepWorld, things: doors.things, riders: doors.riders });
 * ```
 */
export function createMadeWorldDoors(options: MadeWorldOptions): MadeWorldDoors {
  let opened: HeadlessWorld | null = null;
  const plans = new Map<AssetId, RagdollPlan | null>();
  const planOf = (bundle: AssetId | undefined): RagdollPlan | null => {
    if (bundle === undefined) return null;
    let plan = plans.get(bundle);
    if (plan === undefined) {
      const source = options.skeletons;
      const skeleton =
        source === undefined
          ? undefined
          : typeof source === 'function'
            ? source(bundle)
            : source.get(bundle);
      plan = skeleton === undefined ? null : riderPlanOf(skeleton);
      plans.set(bundle, plan);
    }
    return plan;
  };
  const takes =
    options.riding === undefined ? null : readRidingTakes(readRidingHeader(options.riding));
  let riders: RiderDoor | null = null;
  const seats = {
    seatOf: (entity: number): number => opened?.seatOf(entity) ?? -1,
    seatFrame: (entity: number, out: Float32Array): boolean =>
      opened?.seatFrame(entity, out) ?? false,
    ride: (thing: number, entity: number): boolean => opened?.ride(thing, entity) ?? false,
    riderHips: (entity: number, out: Float32Array): boolean =>
      opened?.riderHips(entity, out) ?? false,
    riderVelocity: (entity: number, out: Float32Array): boolean =>
      opened?.riderVelocity(entity, out) ?? false,
  };
  const things: ThingDoor = {
    thing: (action, thing, x, y, z) => {
      opened?.thing(action, thing, x, y, z);
    },
    ride: (thing, entity, ride) =>
      opened?.ride(
        thing,
        entity,
        ride.seatShift === undefined ? {} : { seatShift: ride.seatShift },
      ) ?? false,
    machine: (thing, tuning) => opened?.tune(thing, tuning) ?? false,
    riders: (write) => {
      opened?.riders(write);
    },
    notices: (push) => {
      opened?.notices(push);
    },
  };
  const door: RiderDoor = {
    eject: (entity, linear, angular, centre, bundle) =>
      riders?.eject(entity, linear, angular, centre, bundle) ?? false,
    hit: (entity, at, direction, strength) => riders?.hit(entity, at, direction, strength) ?? false,
    recover: (entity) => riders?.recover(entity) ?? null,
    thrown: (write, say) => {
      riders?.thrown(write, say);
    },
    seatedMove: (entity, ask) => riders?.seatedMove(entity, ask) ?? false,
    stopSeatedMove: (entity) => riders?.stopSeatedMove(entity) ?? false,
    seatedTarget: (entity, target) => {
      riders?.seatedTarget(entity, target);
    },
    moves: (say) => {
      riders?.moves(say);
    },
  };
  return {
    async prepareWorld(physics) {
      opened = await openHeadlessWorld({ ...options.world, physics, jolt: options.jolt });
      riders = createRiderDoor({
        bodies: createRiderBodies({
          physics,
          ...(options.stepSeconds === undefined ? {} : { stepSeconds: options.stepSeconds }),
        }),
        seats,
        planOf: (_entity, bundle) => planOf(bundle),
        ...(takes === null
          ? {}
          : {
              moves: createSeatedMoveTimer({
                takes,
                seats,
                ...(options.stepSeconds === undefined ? {} : { stepSeconds: options.stepSeconds }),
              }),
            }),
      });
    },
    stepWorld(_physics, nowMs) {
      opened?.step(nowMs);
    },
    things,
    riders: door,
    get world() {
      return opened;
    },
    dispose() {
      opened?.dispose();
      opened = null;
      riders = null;
    },
  };
}
