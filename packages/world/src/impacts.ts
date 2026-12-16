/**
 * When a loose thing is knocked, and when it has moved.
 *
 * Read from the thing's own motion, one physics step at a time: a knock is a
 * sudden change of its velocity (falling adds 0.16 m/s a step; a real hit
 * changes it by more than half a metre a second at once), so a thing that is
 * pushed along, slides or rolls makes no sound, a thing that is struck or
 * lands does, and the harder the change the louder. A thing that has just
 * sounded keeps quiet for a moment, and for a second or so after that only a
 * harder knock than its last sounds again, so a rattle to rest, or a thing
 * shoved along a wall, is one sound and never a machine gun of repeats.
 * Nothing here reads the physics contacts, which the game's own loop drains.
 * Pure: tested in node.
 */

/** The tuning of {@link createMotionTracker}; every field has a default. */
export interface MotionTuning {
  /** A velocity change in one step smaller than this is no knock, m/s. Default 0.55. */
  readonly hitSpeed?: number;
  /** The velocity change that sounds at full strength, m/s. Default 4. */
  readonly fullSpeed?: number;
  /** Seconds a thing keeps quiet after it sounded. Default 0.35. */
  readonly quiet?: number;
  /**
   * Seconds over which a thing's last knock stops counting: until then only a knock twice as hard
   * as the last one sounds, the bar falling back as the time runs. Default 2.
   */
  readonly recover?: number;
  /** Seconds a thing keeps quiet after it was put somewhere (the start, a reset). Default 0.6. */
  readonly settle?: number;
  /** A thing counts as somewhere new this far from where it was last reported, metres. Default 0.05. */
  readonly moveDistance?: number;
  /** Or turned this far, as 1 minus the dot of the two turns. Default 0.004 (about 10 degrees). */
  readonly moveTurn?: number;
  /** While it keeps moving it is reported at most this often, seconds. Default 0.25. */
  readonly moveEvery?: number;
}

/** What one step found for one thing. */
export interface MotionStep {
  /** How hard it was knocked this step, 0 to 1; 0 when it was not. */
  hit: number;
  /** True when it is somewhere new since it was last reported. */
  moved: boolean;
}

/** Follows the loose things of one world. */
export interface MotionTracker {
  /**
   * Take one thing's pose after a physics step.
   *
   * @param index The thing's place in the list.
   * @param pose Its position (x, y, z) and turn (x, y, z, w), read at `offset`.
   * @param offset Where in `pose` the seven numbers start.
   * @param dt The step, seconds.
   * @param now Seconds on the simulation's clock.
   * @returns What happened; the record is reused by the next call.
   */
  step(index: number, pose: ArrayLike<number>, offset: number, dt: number, now: number): MotionStep;
  /**
   * A thing was put somewhere by hand (the start, a reset, a move): forget its
   * motion and keep it quiet while it settles.
   *
   * @param index The thing's place in the list.
   * @param now Seconds on the simulation's clock.
   */
  placed(index: number, now: number): void;
}

/** Numbers kept per thing: last position (3), last velocity (3), last reported pose (7). */
const STRIDE = 13;

/**
 * Follow the loose things of a world: knocks and moves from their poses.
 *
 * @param count How many things the world has.
 * @param tuning Thresholds; the defaults suit a room of furniture.
 * @returns The tracker. Its `step` allocates nothing.
 *
 * @example
 * ```ts
 * import { createMotionTracker } from 'gameable/world';
 *
 * const tracker = createMotionTracker(1);
 * const pose = new Float32Array([0, 1, 0, 0, 0, 0, 1]);
 * tracker.placed(0, 0);
 * const result = tracker.step(0, pose, 0, 1 / 60, 1);
 * console.log(result.hit, result.moved); // 0 false: it has not moved
 * ```
 */
export function createMotionTracker(count: number, tuning: MotionTuning = {}): MotionTracker {
  const hitSpeed = tuning.hitSpeed ?? 0.55;
  const fullSpeed = Math.max(hitSpeed + 0.1, tuning.fullSpeed ?? 4);
  const quiet = tuning.quiet ?? 0.35;
  const recover = Math.max(1e-3, tuning.recover ?? 2);
  const settle = tuning.settle ?? 0.6;
  const moveDistance = tuning.moveDistance ?? 0.05;
  const moveTurn = tuning.moveTurn ?? 0.004;
  const moveEvery = tuning.moveEvery ?? 0.25;

  const state = new Float32Array(Math.max(1, count) * STRIDE);
  /** How many steps of history each thing has: 0 none, 1 a position, 2 a velocity too. */
  const known = new Uint8Array(Math.max(1, count));
  const quietUntil = new Float64Array(Math.max(1, count));
  /** Each thing's last knock: how hard (m/s) and when. */
  const lastChange = new Float32Array(Math.max(1, count));
  const lastAt = new Float64Array(Math.max(1, count)).fill(-1e9);
  const reportAfter = new Float64Array(Math.max(1, count));
  const out: MotionStep = { hit: 0, moved: false };

  return {
    step(index, pose, offset, dt, now) {
      out.hit = 0;
      out.moved = false;
      if (index < 0 || index >= known.length || dt <= 0) return out;
      const s = index * STRIDE;
      const px = pose[offset] ?? 0;
      const py = pose[offset + 1] ?? 0;
      const pz = pose[offset + 2] ?? 0;
      const have = known[index] ?? 0;
      if (have === 0) {
        // The first sight of it: where it is now is where it was last reported.
        for (let i = 0; i < 7; i += 1) state[s + 6 + i] = pose[offset + i] ?? 0;
      } else {
        const vx = (px - (state[s] ?? 0)) / dt;
        const vy = (py - (state[s + 1] ?? 0)) / dt;
        const vz = (pz - (state[s + 2] ?? 0)) / dt;
        if (have >= 2 && now >= (quietUntil[index] ?? 0)) {
          const change = Math.hypot(
            vx - (state[s + 3] ?? 0),
            vy - (state[s + 4] ?? 0),
            vz - (state[s + 5] ?? 0),
          );
          // The bar a knock must clear: the plain one, raised to twice the
          // thing's last knock and falling back as that knock recedes.
          const fade = Math.max(0, 1 - (now - (lastAt[index] ?? 0)) / recover);
          const bar = Math.max(hitSpeed, (lastChange[index] ?? 0) * 2 * fade);
          if (change > bar) {
            out.hit = Math.min(1, Math.max(0.12, (change - hitSpeed) / (fullSpeed - hitSpeed)));
            quietUntil[index] = now + quiet;
            lastChange[index] = change;
            lastAt[index] = now;
          }
        }
        state[s + 3] = vx;
        state[s + 4] = vy;
        state[s + 5] = vz;
        // Somewhere new: far enough from the last report, and either at rest or due.
        const dx = px - (state[s + 6] ?? 0);
        const dy = py - (state[s + 7] ?? 0);
        const dz = pz - (state[s + 8] ?? 0);
        const dot =
          (pose[offset + 3] ?? 0) * (state[s + 9] ?? 0) +
          (pose[offset + 4] ?? 0) * (state[s + 10] ?? 0) +
          (pose[offset + 5] ?? 0) * (state[s + 11] ?? 0) +
          (pose[offset + 6] ?? 1) * (state[s + 12] ?? 1);
        const far = Math.hypot(dx, dy, dz) > moveDistance || 1 - Math.abs(dot) > moveTurn;
        const still = Math.hypot(vx, vy, vz) < 0.03;
        if (far && (still || now >= (reportAfter[index] ?? 0))) {
          out.moved = true;
          reportAfter[index] = now + moveEvery;
          for (let i = 0; i < 7; i += 1) state[s + 6 + i] = pose[offset + i] ?? 0;
        }
      }
      state[s] = px;
      state[s + 1] = py;
      state[s + 2] = pz;
      known[index] = Math.min(2, have + 1);
      return out;
    },

    placed(index, now) {
      if (index < 0 || index >= known.length) return;
      known[index] = 0;
      quietUntil[index] = now + settle;
      lastChange[index] = 0;
      reportAfter[index] = 0;
    },
  };
}

/**
 * Which of a thing's sounds to play next: any but the one it played last.
 *
 * @param count How many sounds the thing has.
 * @param last The one it played last, or -1.
 * @param random A number in [0, 1).
 * @returns The sound's place among them, or -1 when it has none.
 *
 * @example
 * ```ts
 * import { nextSound } from 'gameable/world';
 *
 * console.log(nextSound(4, 2, 0.5)); // 1: one of the three others
 * ```
 */
export function nextSound(count: number, last: number, random: number): number {
  if (count <= 0) return -1;
  if (count === 1) return 0;
  const others = last >= 0 && last < count ? count - 1 : count;
  const pick = Math.min(others - 1, Math.floor(random * others));
  return others === count ? pick : pick >= last ? pick + 1 : pick;
}
