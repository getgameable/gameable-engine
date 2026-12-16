/**
 * What happened in a playtest: the game's own marks (`playtest.death`, `win`,
 * `goal`...) and what the engine notices without being told.
 *
 * The engine notices:
 * - `fell`: in the air for too long, or far below any ground stood on this run.
 * - `respawn`: the player's body jumped somewhere else in one step.
 * - `stuck`: pushing to move for seconds and getting nowhere.
 * - `missed-jump`: a jump that landed well below where it took off, or never
 *   landed; it says how far the jump carried and how wide the gap looked.
 * - `jump-in-air`: jump pressed with nothing under the player.
 */
import { HEAD, MOVE_NONE } from './schema';
import type { PlayerState } from './track';

/** One thing that happened. */
export interface PlaytestEvent {
  /** Fixed step it happened at, counted from the start of the run. */
  step: number;
  /** What: a game mark's kind, or one the engine noticed. */
  kind: string;
  /** How much, or 0. */
  value: number;
  /** Where the player was (or where the game said). */
  x: number;
  /** Where. */
  y: number;
  /** Where. */
  z: number;
  /** Why, in a few words. */
  note: string;
  /** True when the game said it, false when the engine noticed it. */
  game: boolean;
}

/**
 * Kinds that end a life: the next steps belong to another attempt. `restarted`
 * (the engine put the agent back at the start or the last checkpoint) is not
 * one: it begins the attempt the end just counted.
 */
export const ENDS_LIFE: ReadonlySet<string> = new Set([
  'death',
  'fell',
  'respawn',
  'win',
  'restart',
  'timeout',
]);

/** Seconds in the air that count as a fall. */
const FALL_SECONDS = 4;
/** Metres below the lowest ground stood on that count as a fall. */
const FALL_DEPTH = 15;
/** Metres in one step that count as a teleport. */
const TELEPORT = 4;
/** Seconds of pushing without progress that count as stuck. */
const STUCK_SECONDS = 2.5;
/** Metres that count as progress. */
const PROGRESS = 0.6;
/** Upward speed that counts as a jump's take-off, metres a second. */
const TAKE_OFF = 1.5;
/** Metres below the take-off that make a landing a missed jump. */
const MISSED_DROP = 1.5;

/**
 * Notices falls, respawns, stuck players and missed jumps.
 *
 * @example
 * ```ts
 * const auto = new AutoEvents((event) => events.push(event));
 * auto.step(step, tracker.state, action, 1 / 60);
 * ```
 */
export class AutoEvents {
  /** The farthest a jump that landed has carried this session, metres; 0 before one. */
  longestCarry = 0;
  /** The highest a jump that landed has risen this session, metres; 0 before one. */
  highestRise = 0;
  private havePrevious = false;
  private px = 0;
  private py = 0;
  private pz = 0;
  private fallen = false;
  private stuckFor = 0;
  private anchorX = 0;
  private anchorZ = 0;
  private stuckSaid = false;
  private wasGrounded = true;
  private jumping = false;
  private takeOffX = 0;
  private takeOffY = 0;
  private takeOffZ = 0;
  /** The gap ahead at take-off, metres; Infinity when the ground did not come back. */
  private takeOffGap = 0;
  private jumpHeld = false;

  /**
   * @param emit Where noticed events go.
   */
  constructor(private readonly emit: (event: PlaytestEvent) => void) {}

  /** Forget everything: a new life. */
  reset(): void {
    this.havePrevious = false;
    this.fallen = false;
    this.stuckFor = 0;
    this.stuckSaid = false;
    this.jumping = false;
    this.wasGrounded = true;
    this.jumpHeld = false;
  }

  /**
   * Look at one step.
   *
   * @param step The run's step.
   * @param player The player's body.
   * @param action The action taken this step (one class per head).
   * @param dt The step, seconds.
   * @param gapAhead How wide the gap ahead looks, metres (0 for none, Infinity for no ground).
   */
  step(step: number, player: PlayerState, action: Uint8Array, dt: number, gapAhead: number): void {
    if (!player.found) return;
    const { x, y, z } = player;
    if (this.havePrevious && Math.hypot(x - this.px, y - this.py, z - this.pz) > TELEPORT) {
      this.say(step, 'respawn', 0, this.px, this.py, this.pz, '');
      this.reset();
    }
    this.havePrevious = true;
    this.px = x;
    this.py = y;
    this.pz = z;

    // Fell: once per spell in the air.
    if (player.grounded) {
      this.fallen = false;
    } else if (
      !this.fallen &&
      (player.airTime > FALL_SECONDS ||
        (Number.isFinite(player.lowestGroundY) && y < player.lowestGroundY - FALL_DEPTH))
    ) {
      this.fallen = true;
      if (this.jumping) this.missed(step, player, 'never landed');
      this.say(step, 'fell', player.airTime, x, y, z, 'fell out of the world');
    }

    // Stuck: pushing, grounded, and not getting anywhere.
    const pushing = action[HEAD.move] !== MOVE_NONE;
    if (pushing && player.grounded) {
      if (this.stuckFor === 0) {
        this.anchorX = x;
        this.anchorZ = z;
      }
      this.stuckFor += dt;
      if (Math.hypot(x - this.anchorX, z - this.anchorZ) > PROGRESS) {
        this.stuckFor = 0;
        this.stuckSaid = false;
      } else if (this.stuckFor > STUCK_SECONDS && !this.stuckSaid) {
        this.stuckSaid = true;
        this.say(step, 'stuck', this.stuckFor, x, y, z, 'pushing and not moving');
      }
    } else {
      this.stuckFor = 0;
    }

    // Jumps: take-off, landing, and a press with nothing underfoot.
    const jump = action[HEAD.jump] === 1;
    const pressed = jump && !this.jumpHeld;
    this.jumpHeld = jump;
    if (pressed && !player.grounded && player.airTime > 0.15)
      this.say(step, 'jump-in-air', 0, x, y, z, 'jump pressed with nothing underfoot');
    if (this.wasGrounded && !player.grounded && player.vy > TAKE_OFF) {
      this.jumping = true;
      this.takeOffX = x;
      this.takeOffY = y;
      this.takeOffZ = z;
      this.takeOffGap = gapAhead;
    }
    if (this.jumping && player.grounded) {
      this.jumping = false;
      const drop = this.takeOffY - y;
      if (drop > MISSED_DROP) {
        this.missed(step, player, 'landed lower');
      } else {
        this.longestCarry = Math.max(
          this.longestCarry,
          Math.hypot(x - this.takeOffX, z - this.takeOffZ),
        );
        this.highestRise = Math.max(this.highestRise, -drop);
      }
    }
    this.wasGrounded = player.grounded;
  }

  /**
   * The game marked something that ends a jump the hard way (a death in the air).
   *
   * @param step The run's step.
   * @param player The player.
   */
  died(step: number, player: PlayerState): void {
    if (this.jumping) this.missed(step, player, 'died before landing');
    this.reset();
  }

  /**
   * @param step The run's step.
   * @param player The player.
   * @param how What went wrong.
   */
  private missed(step: number, player: PlayerState, how: string): void {
    this.jumping = false;
    const carried = Math.hypot(player.x - this.takeOffX, player.z - this.takeOffZ);
    const gap = this.takeOffGap;
    const gapText =
      gap === 0
        ? 'no gap seen'
        : Number.isFinite(gap)
          ? `gap ≈ ${gap.toFixed(1)} m`
          : 'no ground ahead';
    this.say(
      step,
      'missed-jump',
      carried,
      this.takeOffX,
      this.takeOffY,
      this.takeOffZ,
      `${how}; carried ${carried.toFixed(1)} m, ${gapText}`,
    );
  }

  /**
   * @param step The run's step.
   * @param kind What.
   * @param value How much.
   * @param x Where.
   * @param y Where.
   * @param z Where.
   * @param note Why.
   */
  private say(
    step: number,
    kind: string,
    value: number,
    x: number,
    y: number,
    z: number,
    note: string,
  ): void {
    this.emit({ step, kind, value, x, y, z, note, game: false });
  }
}
