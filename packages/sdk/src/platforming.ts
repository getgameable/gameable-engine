/** Opt-in abilities for the physics-character third-person controller. */
import { Transform, Velocity } from './ecs';
import type { GameContext } from './defineGame';
import type { input } from './input';
import type { LocomotionState } from './thirdPersonDrive';

/**
 * Platforming tuning in metres and seconds. Requires a physics character body.
 *
 * @example const abilities: PlatformingOptions = { coyoteSeconds: 0.12, dashSpeed: 14 };
 */
export interface PlatformingOptions {
  jumpAction?: string;
  dashAction?: string;
  coyoteSeconds?: number;
  jumpBufferSeconds?: number;
  dashSpeed?: number;
  dashSeconds?: number;
  dashCooldown?: number;
  wallSlideSpeed?: number;
  wallJumpSpeed?: number;
  wallProbeDistance?: number;
}

/** @returns Persistent ability state, allocated with each controller seat. */
export function makePlatformingState() {
  return { coyote: 0, buffer: 0, jumps: 0, cooldown: 0, burst: 0, x: 0, z: 0, wallLock: 0 };
}

const origin = { x: 0, y: 0, z: 0 };
const direction = { x: 0, y: 0, z: 0 };
const walls = { defaultLayer: true, staticGeometry: true };

/**
 * Apply buffered jumps, a second jump, air dash and wall slide/jump to one character.
 * Scratch belongs to its locomotion state; query arguments are borrowed synchronously.
 *
 * @param ctx Current frame.
 * @param hero Character entity.
 * @param keys Seat input.
 * @param state Seat movement state.
 * @param options Immutable ability tuning.
 * @param frozen Whether input is suspended.
 * @returns Upward speed for a jump requested this frame, otherwise zero.
 * @example stepPlatforming(ctx, ctx.player, ctx.input, controller.state, {}, false);
 */
export function stepPlatforming(
  ctx: GameContext,
  hero: number,
  keys: typeof input,
  state: LocomotionState,
  options: PlatformingOptions,
  frozen: boolean,
): number {
  const s = state.platforming;
  const dt = ctx.dt;
  s.cooldown = Math.max(0, s.cooldown - dt);
  s.wallLock = Math.max(0, s.wallLock - dt);
  s.coyote = state.grounded ? (options.coyoteSeconds ?? 0.12) : Math.max(0, s.coyote - dt);
  if (state.grounded) s.jumps = 0;
  s.buffer = Math.max(0, s.buffer - dt);
  if (frozen) {
    s.buffer = s.burst = 0;
    return 0;
  }
  const jumpPressed = options.jumpAction
    ? keys.action(options.jumpAction).pressed
    : keys.pressed('Space') ||
      keys.pressed('DoubleTap') ||
      ((keys.gamepad(0)?.pressed ?? 0) & 1) !== 0 ||
      keys.pressed('TouchButton0');
  if (jumpPressed) s.buffer = options.jumpBufferSeconds ?? 0.14;

  let nx = 0,
    nz = 0;
  if (!state.grounded && s.wallLock === 0) {
    origin.x = Transform.x[hero];
    origin.y = Transform.y[hero];
    origin.z = Transform.z[hero];
    for (let i = 0; i < 4; i++) {
      direction.x = i < 2 ? (i === 0 ? 1 : -1) : 0;
      direction.z = i >= 2 ? (i === 2 ? 1 : -1) : 0;
      const hit = ctx.physics.raycast(
        origin,
        direction,
        options.wallProbeDistance ?? 0.48,
        walls,
        hero,
      );
      if (hit && Math.abs(hit.normal.y) < 0.2) {
        nx = hit.normal.x;
        nz = hit.normal.z;
        break;
      }
    }
  }
  let vy = Velocity.y[hero] ?? 0;
  let changed = false;
  let launch = 0;
  if ((nx !== 0 || nz !== 0) && vy < -(options.wallSlideSpeed ?? 2)) {
    vy = -(options.wallSlideSpeed ?? 2);
    changed = true;
  }
  if (
    (s.buffer > 0 || jumpPressed) &&
    ctx.rules.canJump !== false &&
    Number(ctx.rules.jumpSpeed ?? 7) > 0
  ) {
    const wall = nx !== 0 || nz !== 0;
    if (state.grounded || s.coyote > 0 || wall || s.jumps < 2) {
      if (wall) {
        state.vx = nx * (options.wallJumpSpeed ?? 7);
        state.vz = nz * (options.wallJumpSpeed ?? 7);
        s.x = state.vx;
        s.z = state.vz;
        s.wallLock = 0.2;
      }
      s.jumps = state.grounded || s.coyote > 0 ? 1 : 2;
      s.buffer = s.coyote = s.burst = 0;
      vy = Number(ctx.rules.jumpSpeed ?? 7);
      launch = vy;
      changed = true;
      state.grounded = state.descending = false;
      state.airborne = Number(ctx.rules.jumpLockFrames ?? 3);
    }
  }
  if (
    !state.grounded &&
    s.cooldown === 0 &&
    (options.dashAction
      ? keys.action(options.dashAction).pressed
      : keys.pressed('Q') ||
        ((keys.gamepad(0)?.pressed ?? 0) & 2) !== 0 ||
        keys.pressed('TouchButton1'))
  ) {
    const length = Math.hypot(state.vx, state.vz);
    s.x = length > 0.05 ? state.vx / length : -Math.sin(state.yaw);
    s.z = length > 0.05 ? state.vz / length : -Math.cos(state.yaw);
    s.x *= options.dashSpeed ?? 14;
    s.z *= options.dashSpeed ?? 14;
    s.burst = options.dashSeconds ?? 0.16;
    s.cooldown = options.dashCooldown ?? 1;
  }
  if (s.burst > 0) {
    state.vx = s.x;
    state.vz = s.z;
    vy = 0;
    changed = true;
    s.burst = Math.max(0, s.burst - dt);
  } else if (s.wallLock > 0) {
    state.vx = s.x;
    state.vz = s.z;
  }
  if (changed) ctx.physics.setVelocity(hero, state.vx, vy, state.vz);
  return launch;
}
