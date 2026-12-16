/**
 * Practice: the agent gets better by playing, not only by copying.
 *
 * A round lets the agent play a few lives with room to explore, scores every
 * step (the game's rewards, a win, a death, and how much nearer the goal the
 * step brought it along the route), and teaches the policy again the steps
 * that went better than usual from where they stood, the more the better
 * (self-imitation, advantage-weighted); the steps that went worse are not
 * taught, or the agent would learn its own exploring and grow noisier every
 * round. The person's runs are taught alongside, so the agent does not forget
 * how to play while it tries things.
 *
 * The scoring and weighting are here, as plain functions over a trace; the
 * rounds themselves are {@link PlaytestController.practice}.
 */
import { ENDS_LIFE } from './events';
import type { Trace } from './trace';

/** What a step is worth. */
export const REWARD = Object.freeze({
  /** Winning, or getting to the goal the game said (once, with a win or without). */
  win: 100,
  /** A death of any kind: the game's, a fall, a respawn. */
  death: -50,
  /** A life that ran out of time. */
  timeout: -10,
  /** Stuck against something. */
  stuck: -5,
  /** Every step, so getting there sooner is better. */
  step: -0.01,
  /** Each metre of route toward the goal. */
  progress: 2,
  /** The most one game reward or damage counts, either way. */
  cap: 100,
});

/** Route metres in one step beyond which the player was moved, not walked. */
const MOVED = 5;

/** Steps after a death in which a respawn or a fall is the same death. */
const SAME_DEATH = 30;

/** Metres of route distance per baseline bucket. */
const BUCKET = 1;

/** The most an advantage counts, in spreads either way. */
const CLIP = 3;

/**
 * What each step of a run was worth.
 *
 * @param trace The run.
 * @param route The route distance to the goal each step (NaN where unknown), or null.
 * @returns One reward per step.
 * @example
 * ```ts
 * const result = await playtest.run({ episodes: 3 });
 * const rewards = stepRewards(result.trace, result.route);
 * ```
 */
export function stepRewards(trace: Trace, route: Float32Array | null): Float32Array {
  const steps = trace.header.steps;
  const rewards = new Float32Array(steps).fill(REWARD.step);
  if (steps === 0) return rewards;
  let lastDeath = Number.NEGATIVE_INFINITY;
  let lastWin = Number.NEGATIVE_INFINITY;
  for (const event of trace.header.events) {
    const at = Math.max(0, Math.min(steps - 1, event.step));
    switch (event.kind) {
      case 'reward':
        rewards[at] += clamp(event.value, -REWARD.cap, REWARD.cap);
        break;
      case 'damage':
        rewards[at] -= clamp(event.value, 0, REWARD.cap);
        break;
      case 'win':
      case 'reached-goal':
        // A game that wins at its goal says both: one reward.
        if (event.step - lastWin >= SAME_DEATH) rewards[at] += REWARD.win;
        lastWin = event.step;
        break;
      case 'death':
      case 'fell':
      case 'respawn':
      case 'restart':
        if (event.step - lastDeath >= SAME_DEATH) rewards[at] += REWARD.death;
        lastDeath = event.step;
        break;
      case 'timeout':
        rewards[at] += REWARD.timeout;
        break;
      case 'stuck':
        rewards[at] += REWARD.stuck;
        break;
      default:
        break;
    }
  }
  if (route !== null) {
    for (let t = 1; t < Math.min(steps, route.length); t += 1) {
      const before = route[t - 1] ?? Number.NaN;
      const after = route[t] ?? Number.NaN;
      if (!Number.isFinite(before) || !Number.isFinite(after)) continue;
      const nearer = before - after;
      if (Math.abs(nearer) < MOVED) rewards[t] += REWARD.progress * nearer;
    }
  }
  return rewards;
}

/**
 * How much each step should be taught again: steps that went better than
 * usual from where they stood count, the more the better they went; steps
 * that went worse count nothing (self-imitation).
 *
 * @param trace The run.
 * @param rewards Its rewards, from {@link stepRewards}.
 * @param route The route distance each step, or null: where on the course a step was, for the baseline.
 * @param gamma How much a reward later counts now, per step.
 * @returns One weight per step, averaging 1 (all 0 when no step did better than another).
 * @example
 * ```ts
 * const weights = advantageWeights(result.trace, rewards, result.route);
 * ```
 */
export function advantageWeights(
  trace: Trace,
  rewards: Float32Array,
  route: Float32Array | null,
  gamma = 0.99,
): Float32Array {
  const steps = trace.header.steps;
  const ends = new Uint8Array(steps);
  for (const event of trace.header.events)
    if (ENDS_LIFE.has(event.kind) && event.step >= 0 && event.step < steps) ends[event.step] = 1;
  // Return to go, within each life.
  const returns = new Float32Array(steps);
  let g = 0;
  for (let t = steps - 1; t >= 0; t -= 1) {
    if (ends[t] === 1) g = 0;
    g = (rewards[t] ?? 0) + gamma * g;
    returns[t] = g;
  }
  // The baseline: the mean return of the steps at the same place on the route.
  const bucketOf = (t: number): number => {
    const d = route?.[t] ?? Number.NaN;
    return Number.isFinite(d) ? Math.floor(d / BUCKET) : -1;
  };
  const sums = new Map<number, { total: number; count: number }>();
  for (let t = 0; t < steps; t += 1) {
    const key = bucketOf(t);
    const bucket = sums.get(key) ?? { total: 0, count: 0 };
    bucket.total += returns[t] ?? 0;
    bucket.count += 1;
    sums.set(key, bucket);
  }
  const advantages = new Float32Array(steps);
  let mean = 0;
  for (let t = 0; t < steps; t += 1) {
    const bucket = sums.get(bucketOf(t));
    const base = bucket === undefined ? 0 : bucket.total / bucket.count;
    advantages[t] = (returns[t] ?? 0) - base;
    mean += advantages[t] ?? 0;
  }
  mean /= Math.max(1, steps);
  let spread = 0;
  for (let t = 0; t < steps; t += 1) spread += ((advantages[t] ?? 0) - mean) ** 2;
  spread = Math.sqrt(spread / Math.max(1, steps)) || 1;
  const weights = new Float32Array(steps);
  let total = 0;
  for (let t = 0; t < steps; t += 1) {
    // Only what went better than usual is taught again: a step that went worse is the agent's exploring, and
    // teaching it its own noise makes it noisier every round.
    const a = (advantages[t] ?? 0) / spread;
    const w = a > 0 ? Math.exp(Math.min(a, CLIP)) - 1 : 0;
    weights[t] = w;
    total += w;
  }
  const scale = steps / Math.max(1e-9, total);
  for (let t = 0; t < steps; t += 1) weights[t] = (weights[t] ?? 0) * scale;
  return weights;
}

/**
 * @param value A value.
 * @param lo The least.
 * @param hi The most.
 * @returns It, clamped.
 */
function clamp(value: number, lo: number, hi: number): number {
  return value < lo ? lo : value > hi ? hi : value;
}
