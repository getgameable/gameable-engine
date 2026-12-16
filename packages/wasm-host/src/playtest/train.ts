/**
 * Behaviour cloning: teach a policy to do what the person did.
 *
 * Every recorded step is one example: the observation in, the person's action
 * out. Each example is also mirrored left to right (the rays and the height
 * map's columns swapped, the walk and the turn flipped), which doubles the data and stops
 * the agent favouring one side. Rare choices (a jump is a few steps in a
 * hundred) are weighted up so the agent does not learn never to jump, and
 * steps where the person did nothing at all are weighted down. A person's
 * stillness before their first input and after their last (reaching for
 * Record, then for Stop) is not play and is left out.
 *
 * Training runs in slices of a few milliseconds and yields between them, so
 * the page stays responsive while it learns.
 */
import { moveClass, moveX, moveY } from './actions';
import { Policy, LEAK, Rng } from './policy';
import {
  ACTION_SIZE,
  HEAD,
  HEADS,
  HEIGHT_COLS,
  HEIGHT_ROWS,
  LOGITS,
  MOVE_NONE,
  OBS,
  OBS_SIZE,
  OBS_VERSION,
  RAY_COUNT,
  RAY_HEIGHTS,
  TURN_NONE,
} from './schema';
import type { Trace } from './trace';

/** Examples to learn from. */
export interface Dataset {
  /** `n × OBS_SIZE`. */
  obs: Float32Array;
  /** `n × ACTION_SIZE`. */
  actions: Uint8Array;
  /** `n`: how much each example counts. */
  weights: Float32Array;
  /** Examples. */
  n: number;
}

/** How to train. */
export interface TrainOptions {
  /** Passes over the data. Default 20. */
  epochs?: number;
  /** Examples per update. Default 64. */
  batch?: number;
  /** Adam's step size. Default 0.001. */
  learningRate?: number;
  /** Hidden units per layer. Default 96. */
  hidden?: number;
  /** Seed for the initial weights and the shuffle. Default 1. */
  seed?: number;
  /** Mirror every example left to right. Default true. */
  mirror?: boolean;
  /** Start from this policy instead of a fresh one (it must have the same shape). */
  from?: Policy;
  /**
   * Weigh rare choices up (a jump is a few steps in a hundred). Default true;
   * off when the examples' own weights already say what matters, as in practice.
   */
  balanceClasses?: boolean;
  /** Milliseconds of work between yields. Default 12. */
  sliceMs?: number;
  /** Waits between slices. Defaults to a macrotask. */
  yieldTo?: () => Promise<void>;
  /** Told after every epoch. */
  onProgress?: (progress: TrainProgress) => void;
  /** Stops training early; what has been learned so far is returned. */
  signal?: AbortSignal;
}

/** How training is going. */
export interface TrainProgress {
  /** Epochs done. */
  epoch: number;
  /** Epochs in all. */
  epochs: number;
  /** Mean loss over the last epoch. */
  loss: number;
  /** Held-out accuracy of the `move` head, 0..1. */
  moveAccuracy: number;
  /** Held-out accuracy of the `jump` head, 0..1. */
  jumpAccuracy: number;
}

/** What training made. */
export interface TrainResult {
  /** The policy. */
  policy: Policy;
  /** Examples trained on (mirrored ones included). */
  examples: number;
  /** The last epoch's progress. */
  progress: TrainProgress;
}

/**
 * A step where a ground one-hot is set: the player was found.
 *
 * @param obs Observations.
 * @param at The step's first float.
 * @returns True when the player was in it.
 */
function playerFound(obs: Float32Array, at: number): boolean {
  for (let g = 0; g < 5; g += 1) if ((obs[at + OBS.ground + g] ?? 0) !== 0) return true;
  return false;
}

/**
 * @param trace A trace.
 * @param s A step.
 * @returns True when nothing was done that step: no walk, no turn, no button.
 */
function idleAt(trace: Trace, s: number): boolean {
  const a = s * ACTION_SIZE;
  return (
    trace.actions[a + HEAD.move] === MOVE_NONE &&
    trace.actions[a + HEAD.turn] === TURN_NONE &&
    trace.actions[a + HEAD.jump] === 0 &&
    trace.actions[a + HEAD.primary] === 0 &&
    trace.actions[a + HEAD.use] === 0
  );
}

/**
 * Gather the examples of some traces.
 *
 * @param traces The traces.
 * @param mirror Add each example's mirror image.
 * @param weigh How much each step counts, on top of the idle discount: by the trace's index and the step.
 * @returns The examples.
 * @throws {Error} When a trace has another observation layout.
 */
export function buildDataset(
  traces: readonly Trace[],
  mirror = true,
  weigh?: (trace: number, step: number) => number,
): Dataset {
  let total = 0;
  for (const trace of traces) {
    if (trace.header.obsVersion !== OBS_VERSION)
      throw new Error(`train: a trace has observation layout ${String(trace.header.obsVersion)}`);
    total += trace.header.steps;
  }
  const copies = mirror ? 2 : 1;
  const obs = new Float32Array(total * copies * OBS_SIZE);
  const actions = new Uint8Array(total * copies * ACTION_SIZE);
  const weights = new Float32Array(total * copies);
  let n = 0;
  for (let t = 0; t < traces.length; t += 1) {
    const trace = traces[t];
    // A person's run is what lies between their first input and their last.
    let first = 0;
    let last = trace.header.steps - 1;
    if (trace.header.kind === 'human') {
      while (first <= last && idleAt(trace, first)) first += 1;
      while (last >= first && idleAt(trace, last)) last -= 1;
    }
    for (let s = first; s <= last; s += 1) {
      const from = s * OBS_SIZE;
      if (!playerFound(trace.obs, from)) continue;
      const a = s * ACTION_SIZE;
      const idle = idleAt(trace, s);
      const weight = (idle ? 0.3 : 1) * (weigh?.(t, s) ?? 1);
      if (!(weight > 0)) continue;
      obs.set(trace.obs.subarray(from, from + OBS_SIZE), n * OBS_SIZE);
      actions.set(trace.actions.subarray(a, a + ACTION_SIZE), n * ACTION_SIZE);
      weights[n] = weight;
      n += 1;
      if (mirror) {
        mirrorObs(trace.obs, from, obs, n * OBS_SIZE);
        mirrorAction(trace.actions, a, actions, n * ACTION_SIZE);
        weights[n] = weight;
        n += 1;
      }
    }
  }
  return {
    obs: obs.subarray(0, n * OBS_SIZE),
    actions: actions.subarray(0, n * ACTION_SIZE),
    weights: weights.subarray(0, n),
    n,
  };
}

/**
 * Write an observation's mirror image: left and right swapped.
 *
 * @param from Source observations.
 * @param at The source's first float.
 * @param to Destination.
 * @param into The destination's first float.
 */
export function mirrorObs(from: Float32Array, at: number, to: Float32Array, into: number): void {
  to.set(from.subarray(at, at + OBS_SIZE), into);
  to[into + OBS.velocity] = -(from[at + OBS.velocity] ?? 0);
  to[into + OBS.goalBearing] = -(from[at + OBS.goalBearing] ?? 0);
  to[into + OBS.start] = -(from[at + OBS.start] ?? 0);
  for (let h = 0; h < RAY_HEIGHTS.length; h += 1) {
    const base = OBS.rays + h * RAY_COUNT;
    for (let i = 0; i < RAY_COUNT; i += 1)
      to[into + base + ((RAY_COUNT - i) % RAY_COUNT)] = from[at + base + i] ?? 1;
  }
  for (let row = 0; row < HEIGHT_ROWS; row += 1) {
    const base = OBS.heights + row * HEIGHT_COLS;
    for (let col = 0; col < HEIGHT_COLS; col += 1)
      to[into + base + HEIGHT_COLS - 1 - col] = from[at + base + col] ?? 0;
  }
  to[into + OBS.waypoint] = -(from[at + OBS.waypoint] ?? 0);
}

/**
 * Write an action's mirror image.
 *
 * @param from Source actions.
 * @param at The source's first byte.
 * @param to Destination.
 * @param into The destination's first byte.
 */
export function mirrorAction(from: Uint8Array, at: number, to: Uint8Array, into: number): void {
  to.set(from.subarray(at, at + ACTION_SIZE), into);
  const move = from[at + HEAD.move] ?? MOVE_NONE;
  to[into + HEAD.move] = moveClass(-moveX(move), moveY(move));
  to[into + HEAD.turn] = 4 - (from[at + HEAD.turn] ?? TURN_NONE);
}

/**
 * Teach a policy the examples in some traces.
 *
 * @param traces What people (or the agent) did.
 * @param options How to train.
 * @returns The policy, and how well it learned.
 * @throws {Error} When there is nothing to learn from.
 * @example
 * ```ts
 * const { policy, progress } = await trainBehaviourCloning(traces, { epochs: 15 });
 * console.log(progress.moveAccuracy);
 * ```
 */
export async function trainBehaviourCloning(
  traces: readonly Trace[],
  options: TrainOptions = {},
): Promise<TrainResult> {
  const data = buildDataset(traces, options.mirror ?? true);
  if (data.n < 32)
    throw new Error('train: record a longer run first (too few steps with the player in them)');
  const { policy, progress } = await trainDataset(data, options);
  policy.meta = {
    ...policy.meta,
    trainedAt: new Date().toISOString(),
    examples: data.n,
    traces: traces.length,
    moveAccuracy: Number(progress.moveAccuracy.toFixed(3)),
    jumpAccuracy: Number(progress.jumpAccuracy.toFixed(3)),
  };
  return { policy, examples: data.n, progress };
}

/**
 * Teach a policy some examples already gathered, in slices that yield.
 *
 * @param data The examples.
 * @param options How to train; `from` fine-tunes that policy in place.
 * @returns The policy and the last epoch's progress.
 * @example
 * ```ts
 * const data = buildDataset(traces, true, (trace, step) => weights[step] ?? 1);
 * const { progress } = await trainDataset(data, { from: policy, epochs: 4 });
 * ```
 */
export async function trainDataset(
  data: Dataset,
  options: TrainOptions = {},
): Promise<{ policy: Policy; progress: TrainProgress }> {
  const trainer = new Trainer(data, options);
  const epochs = options.epochs ?? 20;
  const sliceMs = options.sliceMs ?? 12;
  const yieldTo = options.yieldTo ?? macrotask;
  let progress: TrainProgress = { epoch: 0, epochs, loss: 0, moveAccuracy: 0, jumpAccuracy: 0 };
  for (let epoch = 0; epoch < epochs; epoch += 1) {
    trainer.beginEpoch();
    let start = now();
    while (!trainer.epochDone()) {
      trainer.step();
      if (now() - start > sliceMs) {
        await yieldTo();
        start = now();
        if (options.signal?.aborted === true) break;
      }
    }
    progress = { epoch: epoch + 1, epochs, loss: trainer.epochLoss(), ...trainer.evaluate() };
    options.onProgress?.(progress);
    if (options.signal?.aborted === true) break;
  }
  return { policy: trainer.policy, progress };
}

/** @returns Milliseconds, as precisely as the platform says. */
const now = (): number => (typeof performance === 'undefined' ? Date.now() : performance.now());

/** @returns A promise for the next macrotask. */
const macrotask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Minibatch gradient descent with Adam, over one dataset.
 *
 * Examples are held out for evaluation in contiguous blocks (one in ten
 * blocks of 64), because neighbouring steps are nearly the same and a random
 * hold-out would flatter the policy.
 */
export class Trainer {
  /** The policy being trained. */
  readonly policy: Policy;
  private readonly grads: Float32Array;
  private readonly m: Float32Array;
  private readonly v: Float32Array;
  private t = 0;
  private readonly train: Uint32Array;
  private readonly held: Uint32Array;
  private cursor = 0;
  private lossSum = 0;
  private lossCount = 0;
  private readonly batch: number;
  private readonly rate: number;
  private readonly rng: Rng;
  /** Per head, per class: how much a mistake on that class counts. */
  private readonly classWeights: Float32Array;
  // Scratch: pre-activations and activations per layer, and the deltas.
  private readonly x = new Float32Array(OBS_SIZE);
  private readonly zs: Float32Array[];
  private readonly as: Float32Array[];
  private readonly deltas: Float32Array[];

  /**
   * @param data The examples.
   * @param options How to train.
   */
  constructor(
    private readonly data: Dataset,
    options: TrainOptions = {},
  ) {
    this.policy = options.from ?? Policy.create(options.hidden ?? 96, options.seed ?? 1);
    this.batch = options.batch ?? 64;
    this.rate = options.learningRate ?? 1e-3;
    this.rng = new Rng((options.seed ?? 1) + 7);
    const size = this.policy.params.length;
    this.grads = new Float32Array(size);
    this.m = new Float32Array(size);
    this.v = new Float32Array(size);
    const widths = this.policy.sizes.slice(1);
    this.zs = widths.map((n) => new Float32Array(n));
    this.as = widths.map((n) => new Float32Array(n));
    this.deltas = widths.map((n) => new Float32Array(n));

    const held: number[] = [];
    const train: number[] = [];
    for (let i = 0; i < data.n; i += 1) (Math.floor(i / 64) % 10 === 9 ? held : train).push(i);
    this.train = Uint32Array.from(train.length > 0 ? train : held);
    this.held = Uint32Array.from(held.length > 0 ? held : train);
    if (options.from === undefined) this.normalise();
    this.classWeights =
      options.balanceClasses === false ? new Float32Array(LOGITS).fill(1) : this.weighClasses();
  }

  /** Shuffle and start a pass. */
  beginEpoch(): void {
    const order = this.train;
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(this.rng.next() * (i + 1));
      const swap = order[i] ?? 0;
      order[i] = order[j] ?? 0;
      order[j] = swap;
    }
    this.cursor = 0;
    this.lossSum = 0;
    this.lossCount = 0;
  }

  /** @returns True when this pass has seen every example. */
  epochDone(): boolean {
    return this.cursor >= this.train.length;
  }

  /** @returns The pass's mean loss so far. */
  epochLoss(): number {
    return this.lossCount === 0 ? 0 : this.lossSum / this.lossCount;
  }

  /** One minibatch: gradients, then an Adam update. */
  step(): void {
    const end = Math.min(this.train.length, this.cursor + this.batch);
    const grads = this.grads;
    grads.fill(0);
    let count = 0;
    for (let k = this.cursor; k < end; k += 1) {
      const example = this.train[k] ?? 0;
      this.lossSum += this.backprop(example);
      this.lossCount += 1;
      count += 1;
    }
    this.cursor = end;
    if (count > 0) this.adam(count);
  }

  /**
   * Accuracy on the held-out examples.
   *
   * @returns The `move` and `jump` heads' accuracy, 0..1.
   */
  evaluate(): { moveAccuracy: number; jumpAccuracy: number } {
    let move = 0;
    let jump = 0;
    const offsets = headOffsets();
    for (const example of this.held) {
      const logits = this.policy.forward(this.data.obs.subarray(example * OBS_SIZE));
      const a = example * ACTION_SIZE;
      if (argmaxAt(logits, offsets[HEAD.move] ?? 0, 9) === this.data.actions[a + HEAD.move])
        move += 1;
      if (argmaxAt(logits, offsets[HEAD.jump] ?? 0, 2) === this.data.actions[a + HEAD.jump])
        jump += 1;
    }
    const n = Math.max(1, this.held.length);
    return { moveAccuracy: move / n, jumpAccuracy: jump / n };
  }

  /**
   * Forward and backward over one example, adding into the gradients.
   *
   * @param example The example's index.
   * @returns Its loss.
   */
  private backprop(example: number): number {
    const policy = this.policy;
    const params = policy.params;
    const obs = this.data.obs;
    const x = this.x;
    const base = example * OBS_SIZE;
    for (let i = 0; i < OBS_SIZE; i += 1)
      x[i] = ((obs[base + i] ?? 0) - (policy.mean[i] ?? 0)) / (policy.std[i] ?? 1);
    const layers = policy.layout;
    const last = layers.length - 1;
    // Forward, keeping every layer's pre-activation and activation.
    let input: Float32Array = x;
    for (let l = 0; l <= last; l += 1) {
      const layer = layers[l];
      const z = this.zs[l];
      const a = this.as[l];
      const { w, b, inputs, outputs } = layer;
      for (let o = 0; o < outputs; o += 1) {
        let sum = params[b + o] ?? 0;
        const row = w + o * inputs;
        for (let i = 0; i < inputs; i += 1) sum += (params[row + i] ?? 0) * (input[i] ?? 0);
        z[o] = sum;
        a[o] = l < last && sum < 0 ? sum * LEAK : sum;
      }
      input = a;
    }
    // Softmax cross-entropy per head, into the output delta.
    const logits = this.as[last] ?? new Float32Array(LOGITS);
    const delta = this.deltas[last] ?? new Float32Array(LOGITS);
    const weight = this.data.weights[example] ?? 1;
    const actions = this.data.actions;
    let loss = 0;
    let at = 0;
    for (let h = 0; h < HEADS.length; h += 1) {
      const n = HEADS[h]?.classes ?? 0;
      const target = actions[example * ACTION_SIZE + h] ?? 0;
      let max = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < n; i += 1) max = Math.max(max, logits[at + i] ?? 0);
      let total = 0;
      for (let i = 0; i < n; i += 1) {
        const e = Math.exp((logits[at + i] ?? 0) - max);
        delta[at + i] = e;
        total += e;
      }
      const w = weight * (this.classWeights[at + target] ?? 1);
      for (let i = 0; i < n; i += 1) {
        const p = (delta[at + i] ?? 0) / total;
        delta[at + i] = (p - (i === target ? 1 : 0)) * w;
        if (i === target) loss -= Math.log(Math.max(1e-9, p)) * w;
      }
      at += n;
    }
    // Backward.
    const grads = this.grads;
    for (let l = last; l >= 0; l -= 1) {
      const layer = layers[l];
      const d = this.deltas[l];
      const { w, b, inputs, outputs } = layer;
      const prev = l === 0 ? x : (this.as[l - 1] ?? x);
      for (let o = 0; o < outputs; o += 1) {
        const g = d[o] ?? 0;
        if (g === 0) continue;
        grads[b + o] = (grads[b + o] ?? 0) + g;
        const row = w + o * inputs;
        for (let i = 0; i < inputs; i += 1)
          grads[row + i] = (grads[row + i] ?? 0) + g * (prev[i] ?? 0);
      }
      if (l === 0) break;
      const below = this.deltas[l - 1];
      const zBelow = this.zs[l - 1];
      for (let i = 0; i < inputs; i += 1) {
        let sum = 0;
        for (let o = 0; o < outputs; o += 1) sum += (params[w + o * inputs + i] ?? 0) * (d[o] ?? 0);
        below[i] = (zBelow[i] ?? 0) < 0 ? sum * LEAK : sum;
      }
    }
    return loss;
  }

  /**
   * One Adam update from the summed gradients.
   *
   * @param count Examples the gradients were summed over.
   */
  private adam(count: number): void {
    const b1 = 0.9;
    const b2 = 0.999;
    this.t += 1;
    const c1 = 1 - b1 ** this.t;
    const c2 = 1 - b2 ** this.t;
    const { params } = this.policy;
    const { grads, m, v } = this;
    const scale = 1 / count;
    for (let i = 0; i < params.length; i += 1) {
      const g = (grads[i] ?? 0) * scale;
      const mi = b1 * (m[i] ?? 0) + (1 - b1) * g;
      const vi = b2 * (v[i] ?? 0) + (1 - b2) * g * g;
      m[i] = mi;
      v[i] = vi;
      params[i] = (params[i] ?? 0) - (this.rate * (mi / c1)) / (Math.sqrt(vi / c2) + 1e-8);
    }
  }

  /** Per-feature mean and spread over the training examples. */
  private normalise(): void {
    const { mean, std } = this.policy;
    const obs = this.data.obs;
    mean.fill(0);
    std.fill(0);
    const n = Math.max(1, this.train.length);
    for (const example of this.train)
      for (let i = 0; i < OBS_SIZE; i += 1)
        mean[i] = (mean[i] ?? 0) + (obs[example * OBS_SIZE + i] ?? 0);
    for (let i = 0; i < OBS_SIZE; i += 1) mean[i] = (mean[i] ?? 0) / n;
    for (const example of this.train)
      for (let i = 0; i < OBS_SIZE; i += 1) {
        const d = (obs[example * OBS_SIZE + i] ?? 0) - (mean[i] ?? 0);
        std[i] = (std[i] ?? 0) + d * d;
      }
    // A feature that never changed would divide by nothing: give it a floor.
    for (let i = 0; i < OBS_SIZE; i += 1) std[i] = Math.max(0.1, Math.sqrt((std[i] ?? 0) / n));
  }

  /**
   * How much a mistake on each class counts: the square root of its rarity,
   * capped, so a rare jump is not drowned out but not shouted either.
   *
   * @returns One weight per logit.
   */
  private weighClasses(): Float32Array {
    const weights = new Float32Array(LOGITS).fill(1);
    const counts = new Float64Array(LOGITS);
    for (const example of this.train) {
      let at = 0;
      for (let h = 0; h < HEADS.length; h += 1) {
        counts[at + (this.data.actions[example * ACTION_SIZE + h] ?? 0)] += 1;
        at += HEADS[h]?.classes ?? 0;
      }
    }
    let at = 0;
    for (const head of HEADS) {
      let total = 0;
      for (let i = 0; i < head.classes; i += 1) total += counts[at + i] ?? 0;
      for (let i = 0; i < head.classes; i += 1) {
        const c = counts[at + i] ?? 0;
        weights[at + i] =
          c === 0 ? 1 : Math.min(5, Math.max(0.3, Math.sqrt(total / (head.classes * c))));
      }
      at += head.classes;
    }
    return weights;
  }
}

/** @returns Each head's first logit. */
function headOffsets(): number[] {
  const offsets: number[] = [];
  let at = 0;
  for (const head of HEADS) {
    offsets.push(at);
    at += head.classes;
  }
  return offsets;
}

/**
 * @param values Logits.
 * @param at First.
 * @param n Classes.
 * @returns The likeliest class.
 */
function argmaxAt(values: Float32Array, at: number, n: number): number {
  let best = 0;
  for (let i = 1; i < n; i += 1) if ((values[at + i] ?? 0) > (values[at + best] ?? 0)) best = i;
  return best;
}
