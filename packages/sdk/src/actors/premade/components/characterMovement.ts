import { worldState } from '../world/state';
import type { GameContext } from '../../../defineGame';
import { RigidBody, Transform as T, Velocity } from '../../../ecs';
import { setYaw } from '../../../facing';
import { markMoved } from '../../../packing';
import { requireRuntime } from '../../../state';
import { lowerCollision } from '../../../collision/lower';
import { createCharacterMovement, stepCharacterMovement } from '../../../movement/movement';
import {
  DEFAULT_CHARACTER_MOVEMENT,
  type CharacterMovementSettings,
} from '../../../movement/settings';
import { softPlatformQuery } from '../../../movement/softPlatformQuery';
import { hostMoveQuery } from '../../../movement/hostQuery';
import { physics } from '../../../physics';
import type { ActorComponent, ShapeOptions } from '../../components';
import { describeComponent } from '../../componentCatalog';
import type { PropMeta } from '../../metadata';
import type { ActorHandle } from '../../types';
import { characterMovementStates, type CharacterMovementState } from './characterMovementState';

/**
 * Movement solver settings plus root capsule and facing options. Dims override capsule settings.
 *
 * @example const options: CharacterMovementOptions = { maxWalkSpeed: 4, rotationRate: 540 };
 */
export interface CharacterMovementOptions extends Partial<CharacterMovementSettings> {
  /** Lock movement to this world Z plane. */
  planeZ?: number;
  dims?: readonly [number, number];
  collision?: ShapeOptions['collision'];
  orientRotationToMovement?: boolean;
  rotationRate?: number;
}
/**
 * Kinematic capsule root driven by the guest movement solver, including pawn blocking.
 * Use as the actor's root; submit input before the next actor step.
 *
 * @param options Metre-based solver settings, collision profile and facing.
 * @returns Root component declaration.
 * @example const Hero = defineActor('Hero', { components: { root: characterMovement({ maxWalkSpeed: 4 }) } });
 */
export function characterMovement(options: CharacterMovementOptions = {}): ActorComponent {
  const dims = options.dims ?? [options.capsuleRadius ?? 0.35, options.capsuleHalfHeight ?? 0.55];
  if (
    !Number.isFinite(dims[0]) ||
    dims[0] <= 0 ||
    !Number.isFinite(dims[1]) ||
    dims[1] < 0 ||
    !Number.isFinite(options.rotationRate ?? 540) ||
    (options.rotationRate ?? 540) < 0
  )
    throw new Error('Invalid character movement capsule or rotation rate');
  const collision = options.collision ?? 'Pawn';
  const mask =
    collision === 'block'
      ? undefined
      : collision === 'none' || collision === 'overlap'
        ? {}
        : lowerCollision(collision).mask;
  return {
    kind: 'capsule',
    body: 'kinematic',
    dims,
    collision,
    create(self, _ctx, name) {
      if (name !== 'root') throw new Error('characterMovement must be the actor root');
      if (options.planeZ !== undefined && !Number.isFinite(options.planeZ))
        throw new Error('Invalid movement plane');
      const cm = createCharacterMovement({
        ...options,
        capsuleRadius: dims[0],
        capsuleHalfHeight: dims[1],
      });
      const capsule = { radius: dims[0], halfHeight: dims[1] };
      const state: CharacterMovementState = {
        planeZ: options.planeZ,
        dropSeconds: 0,
        supportWorld: undefined,
        lowestFloor: Infinity,
        fellReported: false,
        floorOrigin: { x: 0, y: 0, z: 0 },
        cm,
        capsule,
        query: hostMoveQuery(self.entity, capsule, mask),
        position: { x: 0, y: 0, z: 0 },
        pending: { x: 0, y: 0, z: 0 },
        input: { acceleration: { x: 0, y: 0, z: 0 }, jump: false },
        speed: cm.settings.maxWalkSpeed,
        baseSpeed: cm.settings.maxWalkSpeed,
        orient: options.orientRotationToMovement ?? true,
        desiredYaw: undefined,
        rotationRate: options.rotationRate ?? 540,
        view: {
          mode: cm.mode,
          velocity: cm.velocity,
          isFalling: false,
          isMovingOnGround: true,
          floor: cm.currentFloor,
        },
      };
      state.query = softPlatformQuery(state.query, state);
      characterMovementStates.set(self, state);
    },
    step(self, ctx) {
      const state = characterMovementStates.get(self);
      if (state) step(self, ctx, state);
    },
    destroy(self) {
      characterMovementStates.delete(self);
    },
  };
}
/**
 * Advance the capsule and publish an interpolated kinematic target.
 *
 * @param self Actor root.
 * @param ctx Frame.
 * @param state Saved scratch.
 */
function step(self: ActorHandle, ctx: GameContext, state: CharacterMovementState): void {
  const e = self.entity,
    p = state.position,
    pending = state.pending,
    a = state.input.acceleration;
  p.x = T.x[e];
  p.y = T.y[e];
  p.z = state.planeZ ?? T.z[e];
  if (state.planeZ !== undefined) {
    pending.z = 0;
    state.cm.velocity.z = 0;
  }
  state.dropSeconds = Math.max(0, state.dropSeconds - ctx.dt);
  supportOnLoad(self, ctx, state);
  const scale = 1 / Math.max(1, Math.hypot(pending.x, pending.y, pending.z));
  a.x = pending.x * scale;
  a.y = pending.y * scale;
  a.z = pending.z * scale;
  pending.x = pending.y = pending.z = 0;
  state.cm.settings.maxWalkSpeed = state.speed;
  stepCharacterMovement(state.cm, state.query, state.capsule, p, state.input, ctx.dt);
  if (state.planeZ !== undefined) {
    p.z = state.planeZ;
    state.cm.velocity.z = 0;
  }
  // Reuse the solver's floor contact: no extra queries or scratch per frame.
  const floor = state.cm.currentFloor;
  if (floor.walkableFloor) state.lowestFloor = Math.min(state.lowestFloor, floor.hit.point.y);
  const spawnY = state.supportWorld?.spawn.y ?? state.lowestFloor;
  if (!state.fellReported && p.y < Math.min(spawnY, state.lowestFloor) - 5) {
    state.fellReported = true;
    worldState(ctx).fallWarningFrame[e] = ctx.frame;
    console.error(
      `[physics] ${self.name} fell out of the world at (${String(p.x)}, ${String(p.y)}, ${String(p.z)}): there is no floor under (${String(p.x)}, ${String(p.z)})`,
    );
  }
  state.speed = state.baseSpeed;
  state.input.jump = false;
  const v = state.cm.velocity;
  Velocity.x[e] = v.x;
  Velocity.y[e] = v.y;
  Velocity.z[e] = v.z;
  T.x[e] = p.x;
  T.y[e] = p.y;
  T.z[e] = p.z;
  const held = !state.orient ? state.desiredYaw : undefined;
  if ((state.orient && Math.hypot(v.x, v.z) > 1e-6) || held !== undefined) {
    const yaw = 2 * Math.atan2(T.qy[e], T.qw[e]);
    const delta = Math.atan2(
      Math.sin((held ?? Math.atan2(v.x, v.z)) - yaw),
      Math.cos((held ?? Math.atan2(v.x, v.z)) - yaw),
    );
    const turn = ((state.rotationRate * Math.PI) / 180) * ctx.dt;
    setYaw(e, yaw + Math.max(-turn, Math.min(turn, delta)));
  }
  markMoved(e);
  const body = RigidBody.handle[e];
  if (body)
    requireRuntime().commands.setBodyTransform(
      body,
      p.x,
      p.y,
      p.z,
      T.qx[e],
      T.qy[e],
      T.qz[e],
      T.qw[e],
      false,
    );
}
// These records are read-only query arguments, shared by characters in a guest.
const staticFloor = { staticGeometry: true };
const down = { x: 0, y: -1, z: 0 };

/**
 * Validate level feet once the host's loaded world reaches the guest, before movement.
 * The guest cannot import the host world package (world itself depends on SDK); this is
 * the guest counterpart of world/support.groundActor, using the existing physics import.
 *
 * @param self Moving actor.
 * @param ctx Frame context.
 * @param state Preallocated movement scratch.
 */
function supportOnLoad(self: ActorHandle, ctx: GameContext, state: CharacterMovementState): void {
  const world = requireRuntime().madeWorld;
  if (state.supportWorld === world) return;
  state.supportWorld = world;
  state.fellReported = false;
  const p = state.position;
  const feet = p.y - state.capsule.radius - state.capsule.halfHeight;
  state.lowestFloor = world?.spawn.y ?? feet;
  // Level actors can be created before the loaded event. A new list, including a reload
  // of the same world id, triggers this check after its collider has been installed.
  if (!world || !self.source) return;
  const origin = state.floorOrigin;
  origin.x = p.x;
  origin.y = world.spawn.y + 50;
  origin.z = p.z;
  const hit = physics.raycast(origin, down, 200, staticFloor, self.entity);
  if (!hit) {
    console.error(`[level] ${self.name} has no floor under it at (${String(p.x)}, ${String(p.z)})`);
    return;
  }
  const floorY = hit.point.y;
  state.lowestFloor = floorY;
  if (floorY > feet) {
    const lifted = floorY - feet;
    p.y += lifted;
    self.setPosition(ctx, p);
    state.cm.justTeleported = true;
    state.cm.forceNextFloorCheck = true;
    console.warn(
      `[level] ${self.name} was placed ${String(lifted)} m inside the floor at (${String(p.x)}, ${String(p.z)}); stood it on the floor`,
    );
  }
}

const settingsMeta: Record<string, PropMeta> = {};
for (const [name, value] of Object.entries(DEFAULT_CHARACTER_MOVEMENT)) {
  settingsMeta[name] = {
    description: `${name} movement setting (metre-based).`,
    type: typeof value === 'boolean' ? 'boolean' : 'number',
  };
}
describeComponent({
  name: 'characterMovement',
  description: 'Kinematic capsule root with walking, falling, jumping and pawn blocking.',

  options: {
    ...settingsMeta,
    planeZ: { description: 'Lock movement to a world Z plane.', type: 'number' },
    dims: { description: 'Radius and straight-section half height, in metres.', type: 'array' },
    collision: { description: 'Collision profile; defaults to Pawn.', type: 'object' },
    orientRotationToMovement: {
      description: 'Turn toward movement; defaults to true.',
      type: 'boolean',
    },
    rotationRate: {
      description: 'Maximum yaw speed; defaults to 540 degrees/second.',
      type: 'number',
      min: 0,
    },
  },
});
