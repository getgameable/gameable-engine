/**
 * The agent's policy: a small multilayer perceptron from an observation to
 * one choice per action head. It is plain TypeScript over `Float32Array`s,
 * with no dependency, so the same code trains in the page and in Node.
 *
 * Observation → normalise → dense → leaky ReLU → dense → leaky ReLU → dense →
 * one softmax per head.
 */
import { HEADS, LOGITS, OBS_SIZE, OBS_VERSION } from './schema';

/** A seeded generator: xorshift32, floats in [0, 1). */
export class Rng {
  private state: number;

  /**
   * @param seed Any integer; 0 is taken as 1.
   */
  constructor(seed: number) {
    this.state = seed >>> 0 || 1;
  }

  /** @returns A float in [0, 1). */
  next(): number {
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;
    return this.state / 4294967296;
  }

  /** @returns A standard normal sample (Box-Muller). */
  normal(): number {
    const u = Math.max(1e-9, this.next());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.next());
  }
}

/** A policy as JSON: what is saved and uploaded. */
export interface PolicyJson {
  /** Format version: 1. */
  version: number;
  /** The observation layout it was trained on. */
  obsVersion: number;
  /** Layer widths, input to output. */
  sizes: number[];
  /** Per-feature mean, for normalising. */
  mean: number[];
  /** Per-feature spread, for normalising. */
  std: number[];
  /** Every weight and bias, little-endian f32, base64. */
  params: string;
  /** What it was trained on. */
  meta: Record<string, string | number>;
}

/** Slope of the leaky ReLU below zero. */
const LEAK = 0.01;

/**
 * The policy network.
 *
 * @example
 * ```ts
 * const policy = Policy.create(96, 1);
 * const action = new Uint8Array(6);
 * policy.act(observation, action, 0.5, new Rng(1));
 * ```
 */
export class Policy {
  /** Every weight and bias. */
  readonly params: Float32Array;
  /** Per-feature mean. */
  readonly mean: Float32Array;
  /** Per-feature spread. */
  readonly std: Float32Array;
  /** What it was trained on. */
  meta: Record<string, string | number> = {};
  /** Offsets of each layer's weights and biases in `params`. */
  readonly layout: { w: number; b: number; inputs: number; outputs: number }[];
  // Scratch for `act`, one sample.
  private readonly x: Float32Array;
  private readonly acts: Float32Array[];
  private readonly probs = new Float32Array(LOGITS);

  /**
   * @param sizes Layer widths, input to output.
   * @param params Weights and biases, or none for zeros.
   */
  constructor(
    readonly sizes: readonly number[],
    params?: Float32Array,
  ) {
    let at = 0;
    this.layout = [];
    for (let l = 0; l + 1 < sizes.length; l += 1) {
      const inputs = sizes[l] ?? 0;
      const outputs = sizes[l + 1] ?? 0;
      this.layout.push({ w: at, b: at + inputs * outputs, inputs, outputs });
      at += inputs * outputs + outputs;
    }
    this.params = params ?? new Float32Array(at);
    if (this.params.length !== at) throw new Error(`policy: expected ${String(at)} parameters`);
    const inputs = sizes[0] ?? 0;
    this.mean = new Float32Array(inputs);
    this.std = new Float32Array(inputs).fill(1);
    this.x = new Float32Array(inputs);
    this.acts = sizes.slice(1).map((n) => new Float32Array(n));
  }

  /**
   * A fresh policy with He-initialised weights.
   *
   * @param hidden Units in each of the two hidden layers.
   * @param seed The initialisation seed.
   * @returns The policy.
   */
  static create(hidden = 96, seed = 1): Policy {
    const policy = new Policy([OBS_SIZE, hidden, hidden, LOGITS]);
    const rng = new Rng(seed);
    for (const layer of policy.layout) {
      const scale = Math.sqrt(2 / layer.inputs);
      for (let i = 0; i < layer.inputs * layer.outputs; i += 1)
        policy.params[layer.w + i] = rng.normal() * scale;
    }
    return policy;
  }

  /**
   * Run the network on one observation.
   *
   * @param obs The observation.
   * @returns The logits, a view of scratch that the next call overwrites.
   */
  forward(obs: Float32Array): Float32Array {
    const x = this.x;
    for (let i = 0; i < x.length; i += 1)
      x[i] = ((obs[i] ?? 0) - (this.mean[i] ?? 0)) / (this.std[i] ?? 1);
    let input = x;
    const last = this.layout.length - 1;
    for (let l = 0; l <= last; l += 1) {
      const layer = this.layout[l];
      const out = this.acts[l];
      dense(this.params, layer, input, out);
      if (l < last) leaky(out);
      input = out;
    }
    return input;
  }

  /**
   * Choose an action for one observation.
   *
   * @param obs The observation.
   * @param action Where the classes go, one per head.
   * @param temperature 0 picks each head's likeliest class; above 0 samples, more freely the higher.
   * @param rng The sampler's generator.
   */
  act(obs: Float32Array, action: Uint8Array, temperature: number, rng: Rng): void {
    const logits = this.forward(obs);
    let at = 0;
    for (let h = 0; h < HEADS.length; h += 1) {
      const n = HEADS[h]?.classes ?? 0;
      action[h] =
        temperature <= 0
          ? argmax(logits, at, n)
          : sample(logits, at, n, temperature, this.probs, rng);
      at += n;
    }
  }

  /** @returns A copy that trains apart from this one. */
  clone(): Policy {
    const copy = new Policy(this.sizes, this.params.slice());
    copy.mean.set(this.mean);
    copy.std.set(this.std);
    copy.meta = { ...this.meta };
    return copy;
  }

  /** @returns The policy as JSON. */
  toJSON(): PolicyJson {
    return {
      version: 1,
      obsVersion: OBS_VERSION,
      sizes: [...this.sizes],
      mean: Array.from(this.mean),
      std: Array.from(this.std),
      params: toBase64(
        new Uint8Array(this.params.buffer, this.params.byteOffset, this.params.byteLength),
      ),
      meta: { ...this.meta },
    };
  }

  /**
   * @param json What {@link Policy.toJSON} made.
   * @returns The policy.
   * @throws {Error} When it was trained on another observation layout.
   */
  static fromJSON(json: PolicyJson): Policy {
    if (json.version !== 1) throw new Error(`policy: format ${String(json.version)} is unknown`);
    if (json.obsVersion !== OBS_VERSION)
      throw new Error(
        `policy: trained on observation layout ${String(json.obsVersion)}, this engine has ${String(OBS_VERSION)}`,
      );
    const bytes = fromBase64(json.params);
    const params = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
    const policy = new Policy(json.sizes, params.slice());
    policy.mean.set(json.mean);
    policy.std.set(json.std);
    policy.meta = { ...json.meta };
    return policy;
  }
}

/**
 * `out = W · input + b`.
 *
 * @param params The weights.
 * @param layer Where this layer's are.
 * @param layer.w Weights' offset.
 * @param layer.b Biases' offset.
 * @param layer.inputs Inputs.
 * @param layer.outputs Outputs.
 * @param input The input.
 * @param out The output.
 */
export function dense(
  params: Float32Array,
  layer: { w: number; b: number; inputs: number; outputs: number },
  input: Float32Array,
  out: Float32Array,
): void {
  const { w, b, inputs, outputs } = layer;
  for (let o = 0; o < outputs; o += 1) {
    let sum = params[b + o] ?? 0;
    const row = w + o * inputs;
    for (let i = 0; i < inputs; i += 1) sum += (params[row + i] ?? 0) * (input[i] ?? 0);
    out[o] = sum;
  }
}

/**
 * Leaky ReLU, in place.
 *
 * @param values The values.
 */
export function leaky(values: Float32Array): void {
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i] ?? 0;
    if (v < 0) values[i] = v * LEAK;
  }
}

/** The leaky ReLU's slope. */
export { LEAK };

/**
 * @param values Logits.
 * @param at The head's first.
 * @param n The head's classes.
 * @returns The index of the largest, from 0.
 */
function argmax(values: Float32Array, at: number, n: number): number {
  let best = 0;
  for (let i = 1; i < n; i += 1) if ((values[at + i] ?? 0) > (values[at + best] ?? 0)) best = i;
  return best;
}

/**
 * @param logits Logits.
 * @param at The head's first.
 * @param n The head's classes.
 * @param temperature Sampling temperature.
 * @param probs Scratch.
 * @param rng The generator.
 * @returns A class, from 0.
 */
function sample(
  logits: Float32Array,
  at: number,
  n: number,
  temperature: number,
  probs: Float32Array,
  rng: Rng,
): number {
  let max = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < n; i += 1) max = Math.max(max, logits[at + i] ?? 0);
  let total = 0;
  for (let i = 0; i < n; i += 1) {
    const p = Math.exp(((logits[at + i] ?? 0) - max) / temperature);
    probs[i] = p;
    total += p;
  }
  let pick = rng.next() * total;
  for (let i = 0; i < n; i += 1) {
    pick -= probs[i] ?? 0;
    if (pick <= 0) return i;
  }
  return n - 1;
}

/**
 * @param bytes Bytes.
 * @returns Base64.
 */
function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/**
 * @param text Base64.
 * @returns Bytes.
 */
function fromBase64(text: string): Uint8Array {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}
