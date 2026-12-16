import { describe, expect, it } from 'vitest';

import { KEY_WORDS } from '@gameable/sdk/keycodes';

import { moveClass } from './actions';
import { Policy, Rng, type PolicyJson } from './policy';
import {
  ACTION_SIZE,
  HEAD,
  HEADS,
  HEIGHT_COLS,
  HEIGHT_VOID,
  OBS,
  OBS_SIZE,
  RAY_COUNT,
} from './schema';
import { decodeTrace, encodeTrace, TraceRecorder, type Trace } from './trace';
import { buildDataset, mirrorAction, mirrorObs, Trainer, trainBehaviourCloning } from './train';

/** The height cell straight ahead, a metre and a half on: where a gap is seen. */
const GAP_CELL = OBS.heights + 2 * HEIGHT_COLS + (HEIGHT_COLS - 1) / 2;

/**
 * A synthetic trace whose "right" action is a function of the observation:
 * walk forward, and jump whenever the height map sees a gap just ahead.
 *
 * @param steps Steps.
 * @param seed Seed.
 * @returns The trace.
 */
function syntheticTrace(steps: number, seed: number): Trace {
  const rng = new Rng(seed);
  const recorder = new TraceRecorder('human');
  const obs = new Float32Array(OBS_SIZE);
  const action = new Uint8Array(ACTION_SIZE);
  const keys = new Uint32Array(KEY_WORDS);
  for (let s = 0; s < steps; s += 1) {
    for (let i = 0; i < OBS_SIZE; i += 1) obs[i] = rng.next();
    obs.fill(0, OBS.ground, OBS.ground + 5);
    obs[OBS.ground + 1] = 1;
    const gap = rng.next() < 0.2;
    obs[GAP_CELL] = gap ? HEIGHT_VOID : 0;
    // A wall on the right: walk left of it.
    const wall = rng.next() < 0.5;
    obs[OBS.rays + RAY_COUNT / 4] = wall ? 0.05 : 1;
    action.fill(0);
    action[HEAD.move] = moveClass(wall ? -1 : 0, 1);
    action[HEAD.turn] = 2;
    action[HEAD.jump] = gap ? 1 : 0;
    recorder.push(obs, action, keys, 0, 0, 0);
  }
  return recorder.finish();
}

describe('traces', () => {
  it('round-trip through bytes', () => {
    const trace = syntheticTrace(50, 3);
    trace.header.events.push({
      step: 4,
      kind: 'death',
      value: 0,
      x: 1,
      y: 2,
      z: 3,
      note: 'lava',
      game: true,
    });
    const again = decodeTrace(encodeTrace(trace));
    expect(again.header).toEqual(trace.header);
    expect(Array.from(again.obs)).toEqual(Array.from(trace.obs));
    expect(Array.from(again.actions)).toEqual(Array.from(trace.actions));
    expect(again.keys.length).toBe(50 * KEY_WORDS);
  });
});

describe('datasets', () => {
  it("leave out a person's stillness before their first input and after their last", () => {
    const recorder = new TraceRecorder('human');
    const obs = new Float32Array(OBS_SIZE);
    obs[OBS.ground + 1] = 1;
    const keys = new Uint32Array(KEY_WORDS);
    const still = new Uint8Array([4, 2, 0, 0, 0, 0]);
    const walk = new Uint8Array([moveClass(0, 1), 2, 0, 0, 0, 0]);
    for (let s = 0; s < 20; s += 1)
      recorder.push(obs, s >= 5 && s < 12 && s !== 8 ? walk : still, keys, 0, 0, 0);
    // Steps 5 to 11 are the run, the pause at 8 inside it kept.
    expect(buildDataset([recorder.finish()], false).n).toBe(7);
  });
});

describe('mirroring', () => {
  it('is its own inverse', () => {
    const trace = syntheticTrace(1, 5);
    const once = new Float32Array(OBS_SIZE);
    const twice = new Float32Array(OBS_SIZE);
    mirrorObs(trace.obs, 0, once, 0);
    mirrorObs(once, 0, twice, 0);
    expect(Array.from(twice)).toEqual(Array.from(trace.obs));
    // The ray on the right is the ray on the left in the mirror.
    expect(once[OBS.rays + (RAY_COUNT * 3) / 4]).toBe(trace.obs[OBS.rays + RAY_COUNT / 4]);
    // The height map's left column is its right column in the mirror; the middle stays put.
    const row = OBS.heights + 3 * HEIGHT_COLS;
    expect(once[row]).toBe(trace.obs[row + HEIGHT_COLS - 1]);
    expect(once[row + (HEIGHT_COLS - 1) / 2]).toBe(trace.obs[row + (HEIGHT_COLS - 1) / 2]);
    // A waypoint on the right is on the left in the mirror.
    expect(once[OBS.waypoint]).toBe(-(trace.obs[OBS.waypoint] ?? 0));
    expect(once[OBS.waypoint + 1]).toBe(trace.obs[OBS.waypoint + 1]);
    // The way the run began, on the right, is on the left in the mirror; ahead stays ahead.
    const start = new Float32Array(OBS_SIZE);
    start[OBS.start] = 0.6;
    start[OBS.start + 1] = 0.8;
    start[OBS.start + 2] = 0.3;
    const startOnce = new Float32Array(OBS_SIZE);
    mirrorObs(start, 0, startOnce, 0);
    expect(Array.from(startOnce.subarray(OBS.start, OBS.start + 3))).toEqual(
      Array.from(new Float32Array([-0.6, 0.8, 0.3])),
    );

    const action = new Uint8Array([moveClass(1, 1), 0, 1, 0, 0, 0]);
    const flipped = new Uint8Array(ACTION_SIZE);
    mirrorAction(action, 0, flipped, 0);
    expect(flipped[HEAD.move]).toBe(moveClass(-1, 1));
    expect(flipped[HEAD.turn]).toBe(4);
  });
});

describe('policy', () => {
  it('serialises and loads back identically', () => {
    const policy = Policy.create(16, 2);
    policy.mean[0] = 0.5;
    const again = Policy.fromJSON(JSON.parse(JSON.stringify(policy.toJSON())) as PolicyJson);
    const obs = syntheticTrace(1, 9).obs;
    expect(Array.from(again.forward(obs))).toEqual(Array.from(policy.forward(obs)));
  });

  it('has gradients that match finite differences', () => {
    const data = buildDataset([syntheticTrace(4, 11)], false);
    const trainer = new Trainer(data, { hidden: 6, seed: 4, batch: 1 });
    const policy = trainer.policy;
    // The loss over one example, as the trainer computes it.
    const lossOf = (): number =>
      (trainer as unknown as { backprop(i: number): number }).backprop(0);
    const grads = (trainer as unknown as { grads: Float32Array }).grads;
    grads.fill(0);
    lossOf();
    const analytic = Float32Array.from(grads);
    const eps = 1e-2;
    let checked = 0;
    for (let i = 0; i < policy.params.length; i += 23) {
      const keep = policy.params[i] ?? 0;
      policy.params[i] = keep + eps;
      const up = lossOf();
      policy.params[i] = keep - eps;
      const down = lossOf();
      policy.params[i] = keep;
      const numeric = (up - down) / (2 * eps);
      expect(analytic[i]).toBeCloseTo(numeric, 2);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(10);
  });

  it('learns a rule by behaviour cloning', async () => {
    const result = await trainBehaviourCloning([syntheticTrace(3000, 1)], {
      epochs: 12,
      hidden: 32,
      yieldTo: () => Promise.resolve(),
    });
    expect(result.progress.moveAccuracy).toBeGreaterThan(0.9);
    expect(result.progress.jumpAccuracy).toBeGreaterThan(0.9);
    // And acts on it.
    const probe = syntheticTrace(1, 77).obs;
    probe[GAP_CELL] = HEIGHT_VOID;
    const action = new Uint8Array(ACTION_SIZE);
    result.policy.act(probe, action, 0, new Rng(1));
    expect(action[HEAD.jump]).toBe(1);
  }, 30_000);
});

describe('trace and policy public promises', () => {
  it.fails('refuses traces from another observation layout when decoding', () => {
    const trace = syntheticTrace(1, 3);
    trace.header.obsVersion = 2;
    // engine promise broken: decodeTrace accepts an obsolete observation layout.
    expect(() => decodeTrace(encodeTrace(trace))).toThrow(/layout|observation/);
  });

  it.fails('refuses a truncated trace payload', () => {
    const bytes = encodeTrace(syntheticTrace(1, 3));
    // engine promise broken: decodeTrace silently returns short arrays for a truncated payload.
    expect(() => decodeTrace(bytes.subarray(0, bytes.length - 4))).toThrow();
  });

  it('rejects non-trace bytes and policies trained on another observation layout', () => {
    expect(() => decodeTrace(new Uint8Array(8))).toThrow(/not a playtest trace/);
    const json = Policy.create(8, 1).toJSON();
    json.obsVersion = 2;
    expect(() => Policy.fromJSON(json)).toThrow(/observation layout/);
  });

  it('rejects behaviour cloning when there is nothing to learn from', async () => {
    await expect(trainBehaviourCloning([])).rejects.toThrow(/too few steps/);
  });
});

it('uses the documented training defaults, reports epochs, yields and can stop early', async () => {
  const trace = syntheticTrace(40, 7);
  const defaults = await trainBehaviourCloning([trace]);
  expect(defaults.examples).toBe(80);
  expect(defaults.progress.epochs).toBe(20);
  expect(defaults.progress.epoch).toBe(20);
  expect(defaults.policy.sizes).toEqual([OBS_SIZE, 96, 96, defaults.policy.sizes[3]]);
  const explicit = await trainBehaviourCloning([trace], {
    epochs: 20,
    batch: 64,
    learningRate: 0.001,
    hidden: 96,
    seed: 1,
    mirror: true,
    balanceClasses: true,
  });
  expect(explicit.policy.params).toEqual(defaults.policy.params);
  const unbalanced = await trainBehaviourCloning([trace], { balanceClasses: false });
  expect(unbalanced.policy.params).not.toEqual(defaults.policy.params);
  const abort = new AbortController();
  let yielded = 0;
  const progress: number[] = [];
  const stopped = await trainBehaviourCloning([syntheticTrace(100, 8)], {
    epochs: 20,
    sliceMs: -1,
    signal: abort.signal,
    yieldTo: () => {
      yielded += 1;
      abort.abort();
      return Promise.resolve();
    },
    onProgress: (p) => progress.push(p.epoch),
  });
  expect(yielded).toBe(1);
  expect(progress).toEqual([1]);
  expect(stopped.progress.epoch).toBe(1);
});

it('discounts interior idle examples while preserving their active neighbours', () => {
  const recorder = new TraceRecorder('human');
  const obs = new Float32Array(OBS_SIZE);
  obs[OBS.ground + 1] = 1;
  const keys = new Uint32Array(KEY_WORDS);
  const walk = new Uint8Array([moveClass(0, 1), 2, 0, 0, 0, 0]);
  const idle = new Uint8Array([4, 2, 0, 0, 0, 0]);
  recorder.push(obs, walk, keys, 0, 0, 0);
  recorder.push(obs, idle, keys, 0, 0, 0);
  recorder.push(obs, walk, keys, 0, 0, 0);
  const data = buildDataset([recorder.finish()], false);
  expect(data.n).toBe(3);
  expect(data.weights[1]).toBeLessThan(data.weights[0]);
  expect(data.weights[1]).toBeLessThan(data.weights[2]);
});

it('weighs the rare jump class up by default and disables that balancing on request', () => {
  const data = buildDataset([syntheticTrace(1000, 1)], false);
  const balanced = new Trainer(data, { hidden: 8 });
  const unbalanced = new Trainer(data, { hidden: 8, balanceClasses: false });
  const jump = HEADS.slice(0, HEAD.jump).reduce((count, head) => count + head.classes, 0);
  const weights = (balanced as unknown as { classWeights: Float32Array }).classWeights;
  const plain = (unbalanced as unknown as { classWeights: Float32Array }).classWeights;
  expect(weights[jump + 1]).toBeGreaterThan(weights[jump]);
  expect(plain[jump]).toBe(1);
  expect(plain[jump + 1]).toBe(1);
});
