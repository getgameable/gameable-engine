/**
 * What a jump can do, from how the player moves: the farthest a jump carries
 * to a ledge at a given height, walking or running, and the settings that
 * would give a jump the margin a level wants.
 *
 * The movement is measured from play (`MoveStats`): the fastest walk and run
 * on the ground, the speed a jump leaves the ground at, and gravity in the air.
 * A jump is ballistic from there, carried at the speed it took off with: a
 * game whose air control or friction slows it carries a little less, so the
 * route plans jumps with a margin.
 *
 * Rules
 * that run forwards (how far does this jump carry?) also run backwards (what
 * gap, or what jump speed, gives this jump the margin we want?). The arc here
 * is simple enough to solve in closed form.
 */
import { HEAD } from './schema';
import type { PlayerState } from './track';

/** How the player has been seen to move. */
export interface Movement {
  /** The fastest walk on the ground, metres a second; 0 before one. */
  walkSpeed: number;
  /** The fastest run on the ground (sprint held), metres a second; 0 before one. */
  runSpeed: number;
  /** The speed a jump leaves the ground at, metres a second up; 0 before one. */
  jumpSpeed: number;
  /** Gravity in the air, metres a second squared, down; 0 before it is seen. */
  gravity: number;
}

/** Speeds above this, metres a second, are a teleport or a launch, not a walk. */
const TOO_FAST = 20;

/** How much of each new air step's gravity reading the estimate takes. */
const GRAVITY_EASE = 0.1;

/** Air steps read before gravity is trusted. */
const GRAVITY_SEEN = 10;

/** Upward speed that counts as a take-off, metres a second (`events.ts`). */
const TAKE_OFF = 1.5;

/**
 * Measures how the player moves, step by step. Allocates nothing per step.
 *
 * @example
 * ```ts
 * const moves = new MoveStats();
 * moves.step(tracker.state, action, 1 / 60);
 * console.log(moves.movement.runSpeed);
 * ```
 */
export class MoveStats {
  /** What has been measured. */
  readonly movement: Movement = { walkSpeed: 0, runSpeed: 0, jumpSpeed: 0, gravity: 0 };
  private fallen = 0;
  private gravity = 0;
  private lastVy = 0;
  private wasAir = false;
  private rising = 0;

  /**
   * Look at one step.
   *
   * @param player The player.
   * @param action This step's action (one class per head): the sprint head says walk from run.
   * @param dt The step, seconds.
   */
  step(player: PlayerState, action: Uint8Array, dt: number): void {
    if (!player.found || dt <= 0) return;
    const m = this.movement;
    const flat = Math.hypot(player.vx, player.vz);
    if (player.grounded && flat < TOO_FAST) {
      if (action[HEAD.sprint] === 1) m.runSpeed = Math.max(m.runSpeed, flat);
      else m.walkSpeed = Math.max(m.walkSpeed, flat);
    }
    const air = !player.grounded;
    // The take-off: the highest upward speed in the first steps off the ground.
    if (air && !this.wasAir) this.rising = 6;
    if (air && this.rising > 0) {
      this.rising -= 1;
      if (player.vy > TAKE_OFF && player.vy < TOO_FAST)
        m.jumpSpeed = Math.max(m.jumpSpeed, player.vy);
    }
    // Gravity: how fast the upward speed falls in the air, a step after the take-off has passed.
    if (air && this.wasAir && this.rising === 0) {
      const g = (this.lastVy - player.vy) / dt;
      // A bump or a landing reads far off: once gravity is known, a reading off by half is left out.
      const plausible =
        g > 0.5 &&
        g < 100 &&
        (this.fallen < GRAVITY_SEEN || Math.abs(g - this.gravity) < this.gravity * 0.5);
      if (plausible) {
        this.gravity = this.fallen === 0 ? g : this.gravity + (g - this.gravity) * GRAVITY_EASE;
        this.fallen += 1;
        if (this.fallen >= GRAVITY_SEEN) m.gravity = this.gravity;
      }
    }
    this.wasAir = air;
    this.lastVy = player.vy;
  }

  /** @returns True once a jump and gravity have been seen. */
  get known(): boolean {
    const m = this.movement;
    return m.jumpSpeed > 0 && m.gravity > 0 && (m.runSpeed > 0 || m.walkSpeed > 0);
  }
}

/**
 * How far a jump carries to a ledge `rise` metres above the take-off (negative
 * below), moving across at `speed`.
 *
 * @param rise Metres up to the landing.
 * @param speed Metres a second across.
 * @param jumpSpeed Metres a second up at take-off.
 * @param gravity Metres a second squared.
 * @returns Metres across at the landing; 0 when the ledge is higher than the jump rises.
 * @example
 * ```ts
 * carry(0.8, 4, 6, 9.81); // a 0.8 m step up, running at 4 m/s: about 4.3 m
 * ```
 */
export function carry(rise: number, speed: number, jumpSpeed: number, gravity: number): number {
  if (gravity <= 0 || jumpSpeed <= 0) return 0;
  const lift = jumpSpeed * jumpSpeed - 2 * gravity * rise;
  if (lift < 0) return 0;
  // The later of the two times the arc passes that height: coming down onto the ledge.
  return (speed * (jumpSpeed + Math.sqrt(lift))) / gravity;
}

/**
 * @param jumpSpeed Metres a second up at take-off.
 * @param gravity Metres a second squared.
 * @returns The highest a jump rises, metres.
 */
export function apex(jumpSpeed: number, gravity: number): number {
  return gravity > 0 ? (jumpSpeed * jumpSpeed) / (2 * gravity) : 0;
}

/**
 * The jump speed that carries `across` metres onto a ledge `rise` metres up
 * at `speed` across, with `margin` to spare: the setting a game would need for
 * that jump to be as hard as wanted.
 *
 * @param across Metres across.
 * @param rise Metres up.
 * @param speed Metres a second across.
 * @param gravity Metres a second squared.
 * @param margin The share of the reach left over, 0..0.9: 0.3 means the jump uses 70 % of what the player can do.
 * @returns Metres a second up at take-off.
 */
export function jumpSpeedFor(
  across: number,
  rise: number,
  speed: number,
  gravity: number,
  margin = 0,
): number {
  if (speed <= 0 || gravity <= 0) return 0;
  const top = Math.sqrt(2 * gravity * Math.max(0, rise));
  if (across <= 0) return top;
  // Reach `across / (1 - margin)` at that height, coming down: y(t) = v t - g t² / 2 = rise at t = reach / speed.
  const t = across / (1 - Math.min(0.9, Math.max(0, margin))) / speed;
  const v = (rise + (gravity * t * t) / 2) / t;
  // Coming down at that time means v <= g t; when the arc would still be rising there, the apex must clear the ledge.
  return v <= gravity * t ? Math.max(v, top) : top;
}
