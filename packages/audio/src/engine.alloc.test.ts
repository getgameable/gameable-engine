import { expect, it } from 'vitest';

import { createAudioEngine } from './engine';
import type { Quat } from './engine';
import {
  asAudioContext,
  createFakeAudioBuffer,
  createFakeAudioContext,
} from './testing/fakeAudioContext';

function setup() {
  const fake = createFakeAudioContext();
  const engine = createAudioEngine({ context: asAudioContext(fake) });
  return { fake, engine };
}

/** Minimal node globals, following the SDK allocation test's heap-window pattern. */
const allocationEnv = globalThis as unknown as {
  gc?: () => void;
  process?: { memoryUsage: () => { heapUsed: number } };
};

function audioHeapUsed(): number {
  allocationEnv.gc?.();
  return allocationEnv.process?.memoryUsage().heapUsed ?? 0;
}

it('update and moving setListener allocate no per-frame objects', () => {
  const { fake, engine } = setup();
  const buffer = createFakeAudioBuffer(10);
  engine.play({ id: 1, buffer, pos: [0, 0, 0], loop: true });
  // Event recording deliberately allocates in the fake; native AudioParam calls do not.
  const param = fake.biquads[0].frequency;
  // Use a native numeric sink: passing a fractional cutoff to a JS no-op can
  // itself box the argument when V8 does not inline it. The return is unused.
  param.setTargetAtTime = Number.isFinite as unknown as typeof param.setTargetAtTime;
  // Native listener writes have no JS storage. The recording fake's closures
  // can box numeric arguments, so remove that storage from the measured path.
  for (const listenerParam of Object.values(fake.listener)) {
    Object.defineProperty(listenerParam, 'value', {
      get: (): number => 0,
      set: (): void => {},
    });
  }
  const pos: [number, number, number] = [0, 0, 0];
  const rotation: Quat = [0, 0, 0, 1];
  const calls = 20_000;
  function measure(mode: number): number {
    for (let i = 0; i < calls; i += 1) {
      pos[0] = i % 81;
      if (mode !== 1) engine.setListener(pos, rotation);
      if (mode !== 0) engine.update();
    }
    const growth: number[] = [];
    for (let window = 0; window < 5; window += 1) {
      const before = audioHeapUsed();
      for (let i = 0; i < calls; i += 1) {
        pos[0] = i % 81;
        if (mode !== 1) engine.setListener(pos, rotation);
        if (mode !== 0) engine.update();
      }
      growth.push(audioHeapUsed() - before);
    }
    growth.sort((a, b) => a - b);
    return growth[2];
  }
  const listenerGrowth = measure(0);
  const updateGrowth = measure(1);
  const combinedGrowth = measure(2);
  expect(
    Math.max(listenerGrowth, updateGrowth, combinedGrowth),
    JSON.stringify({ listenerGrowth, updateGrowth, combinedGrowth }),
  ).toBeLessThan(100_000);
  expect(fake.biquads).toHaveLength(1);
  expect(fake.panners).toHaveLength(1);
  expect(fake.sources).toHaveLength(1);
});
