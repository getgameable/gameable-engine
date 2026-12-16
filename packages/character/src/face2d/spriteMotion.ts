/**
 * How a drawn (sprite) face moves between its poses, so that in Play the face does not blend so much that it looks
 * half transparent and not clear.
 *
 * What was wrong, measured on a real reply to Reading Monster in Play: the brain's animation frames are small and
 * never settle (jawOpen 0.1..0.5, funnel and pucker under 0.5), and the old drawing laid the strongest pose over
 * the resting mouth at ITS WEIGHT as alpha. A second mouth was on screen in every frame of the reply, between 15 %
 * and 85 % see-through in 82 % of them: two sets of fangs, a ghost O over the resting mouth. The editor never showed
 * it because its tiles and its scrubber hold one pose whole.
 *
 * Now a feature shows ONE pose at a time, whole, like limited animation: the strongest pose wins once it is clearly
 * on, a rival must clearly beat the pose that is showing (no chatter between two near-equal poses), a pose stays at
 * least a hold (80 ms by default: "on twos" at 24 a second), and the change is a pop (`snappy`) or a dissolve over
 * 110 ms between two whole poses (`smooth`), never a standing ghost. Expressions are not visemes: a smile or a frown
 * is the mouth's BASE (what shows when no viseme is on), so talking through a faint smile does not flicker into it.
 * The eye steps the same way: open, half, closed, never a fade. Plain math, no DOM: tested directly.
 *
 * While a reply's frames play, the mouth is not stepped from moment to moment but planned over the whole sentence
 * (spriteLipSync.ts: the same rules, one whole pose at a time, a hold, a pop or a short dissolve), and the stepper here
 * only follows what the plan shows (`show`), so the mouth carries on from it when the reply ends.
 */

export type MotionStyle = 'snappy' | 'smooth';
export interface MotionSettings {
  style: MotionStyle;
  /** the least time a pose stays once it shows, in milliseconds */
  holdMs: number;
}
export const MOTION_DEFAULT: MotionSettings = { style: 'snappy', holdMs: 80 };
export const MOTION_LIMITS = { holdMs: [0, 300] as const };
/** a `smooth` change: one whole pose dissolves into the next over this long, then it is whole */
export const SMOOTH_MS = 110;
/** a pose comes on at this weight, and stays on down to the lower one */
export const POSE_ON = 0.16;
export const POSE_OFF = 0.1;
/** a rival takes over only when it beats the pose that is showing by this much */
export const POSE_MARGIN = 0.06;
/** an expression (a smile, a frown) becomes the mouth's base at this weight, and stays down to the lower one */
export const EXPRESSION_ON = 0.4;
export const EXPRESSION_OFF = 0.25;
/** the eye's steps are quicker than any mouth hold: a blink is over in 180 ms */
export const EYE_HOLD_MS = 40;

export function motionSettings(raw: unknown): MotionSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const hold =
    typeof r.holdMs === 'number' && Number.isFinite(r.holdMs) ? r.holdMs : MOTION_DEFAULT.holdMs;
  return {
    style: r.style === 'smooth' ? 'smooth' : 'snappy',
    holdMs: Math.max(MOTION_LIMITS.holdMs[0], Math.min(MOTION_LIMITS.holdMs[1], Math.round(hold))),
  };
}

/** what is drawn for a feature: pose names in order with their alpha; the first is always whole */
export type DrawList = [string, number][];

/**
 * One feature's pose over time. `step` takes the weights of the poses that may show (only those the character has a
 * picture of), the base pose (what shows when none is on), and the time, and answers what to draw now.
 */
export class PoseStepper {
  private shown: string;
  private since = -Infinity;
  private from: string | null = null;
  private fadeAt = -Infinity;

  constructor(base: string) {
    this.shown = base;
  }

  get pose(): string {
    return this.shown;
  }

  step(
    weights: Record<string, number>,
    base: string,
    now: number,
    m: MotionSettings,
    on = POSE_ON,
    off = POSE_OFF,
  ): DrawList {
    let top: string | null = null;
    let topW = 0;
    for (const [k, v] of Object.entries(weights)) if (v > topW) [top, topW] = [k, v];
    const curW = this.shown in weights ? weights[this.shown] : -1;
    let target: string;
    if (curW >= off && (top === this.shown || topW < curW + POSE_MARGIN))
      target = this.shown; // still on, and nothing clearly beats it
    else target = top !== null && topW >= on ? top : base;
    // the base itself changed under a resting mouth (rest <-> smile): follow it
    if (curW < 0 && target !== base && !(top !== null && topW >= on)) target = base;
    if (target !== this.shown && now - this.since >= m.holdMs) {
      this.from = this.shown;
      this.shown = target;
      this.since = now;
      this.fadeAt = now;
    }
    if (m.style === 'smooth' && this.from !== null && this.from !== this.shown) {
      const k = (now - this.fadeAt) / SMOOTH_MS;
      if (k < 1)
        return [
          [this.from, 1],
          [this.shown, Math.max(0, k)],
        ];
    }
    this.from = null;
    return [[this.shown, 1]];
  }

  /** the pose is decided elsewhere (the drawn mouth's planned lip sync: spriteLipSync.ts): it shows whole from now, and
   * stepping on afterwards starts from it, its hold counted from when it came on */
  show(pose: string, now: number): void {
    if (pose !== this.shown) {
      this.shown = pose;
      this.since = now;
    }
    this.from = null;
  }

  /** start over on a pose (a new face, or the editor let go of a held one) */
  reset(base: string): void {
    this.shown = base;
    this.since = -Infinity;
    this.from = null;
  }
}

/** a latch for the mouth's base: rest, or the smile / frown once it is clearly meant */
export class ExpressionLatch {
  private stepper: PoseStepper;
  constructor(private rest: string) {
    this.stepper = new PoseStepper(rest);
  }
  step(expressions: Record<string, number>, now: number): string {
    return this.stepper.step(
      expressions,
      this.rest,
      now,
      { style: 'snappy', holdMs: 200 },
      EXPRESSION_ON,
      EXPRESSION_OFF,
    )[0][0];
  }
}
