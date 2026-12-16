import { describe, expect, it } from 'vitest';

import { createAudioEngine, type AudioEngineOptions } from './engine';
import {
  asAudioContext,
  createFakeAudioBuffer,
  createFakeAudioContext,
} from './testing/fakeAudioContext';

function setup(options: AudioEngineOptions = {}) {
  const fake = createFakeAudioContext();
  const engine = createAudioEngine({ ...options, context: asAudioContext(fake) });
  const buffer = createFakeAudioBuffer(10);
  return { fake, engine, buffer };
}

describe('audio concurrency', () => {
  it('the 5th identical sound in one tick stops the oldest', () => {
    // Disable retrigger to exercise the default count and replacement rule in one tick.
    const { fake, engine, buffer } = setup({ concurrency: { hit: { max: 4, retriggerMs: 0 } } });
    for (let id = 1; id <= 5; id += 1) engine.play({ id, buffer, group: 'hit', loop: true });
    expect(fake.sources[0].stoppedAt).toBe(0.03);
    expect(fake.sources.slice(1).every((source) => source.stopCount === 0)).toBe(true);
    expect(engine.stats()).toEqual({ voices: 4, reserved: 0, dropped: 0, stolen: 1 });
  });

  it('uses the default max and rule for an unconfigured decoded asset group', async () => {
    const { fake, engine } = setup();
    const buffer = await engine.decode('hit', new ArrayBuffer(1));
    for (let id = 1; id <= 5; id += 1) {
      fake.currentTime = id * 0.04;
      engine.play({ id, buffer, loop: true });
    }
    expect(fake.sources[0].stopCount).toBe(1);
    expect(engine.stats().stolen).toBe(1);
  });

  it('preventNew drops the new sound when the group is full', () => {
    const { fake, engine, buffer } = setup({
      concurrency: { hit: { max: 1, rule: 'preventNew', retriggerMs: 0 } },
    });
    engine.play({ id: 1, buffer, group: 'hit' });
    engine.play({ id: 2, buffer, group: 'hit' });
    expect(fake.sources).toHaveLength(1);
    expect(fake.sources[0].stopCount).toBe(0);
    expect(engine.stats()).toEqual({ voices: 1, reserved: 0, dropped: 1, stolen: 0 });
  });

  it('a retrigger inside 30 ms is dropped', async () => {
    const { fake, engine } = setup();
    const buffer = await engine.decode('hit', new ArrayBuffer(1));
    engine.play({ id: 1, buffer });
    fake.currentTime = 0.029;
    engine.play({ id: 2, buffer });
    fake.currentTime = 0.03;
    engine.play({ id: 3, buffer });
    expect(fake.sources).toHaveLength(2);
    expect(engine.stats().dropped).toBe(1);
  });

  it('SFX at maxVoices never steal music or dialogue', () => {
    const { fake, engine, buffer } = setup({ maxVoices: 1 });
    engine.play({ id: 1, buffer, bus: 'music', loop: true });
    engine.play({ id: 2, buffer, bus: 'dialogue', loop: true });
    engine.play({ id: 3, buffer, bus: 'voice', loop: true });
    engine.play({ id: 4, buffer, loop: true });
    engine.play({ id: 5, buffer, loop: true });
    expect(fake.sources.slice(0, 3).every((source) => source.stopCount === 0)).toBe(true);
    expect(fake.sources[1].outputs[0].outputs).toEqual([fake.gains[3]]);
    expect(fake.sources[3].stopCount).toBe(1);
    expect(engine.stats()).toEqual({ voices: 4, reserved: 3, dropped: 0, stolen: 1 });
  });

  it('group pressure also protects reserved voices, even across mixed buses', () => {
    const { fake, engine, buffer } = setup({ concurrency: { shared: { max: 1, retriggerMs: 0 } } });
    engine.play({ id: 1, buffer, bus: 'voice', group: 'shared' });
    engine.play({ id: 2, buffer, group: 'shared' });
    expect(fake.sources).toHaveLength(1);
    expect(fake.sources[0].stopCount).toBe(0);
    expect(engine.stats().dropped).toBe(1);
  });

  it('drops non-reserved sounds at a zero cap while still admitting reserved buses', () => {
    const { engine, buffer } = setup({ maxVoices: 0 });
    engine.play({ id: 1, buffer, bus: 'music' });
    engine.play({ id: 2, buffer });
    expect(engine.stats()).toEqual({ voices: 1, reserved: 1, dropped: 1, stolen: 0 });
  });

  it('supports changing the reserved buses', () => {
    const { fake, engine, buffer } = setup({ maxVoices: 1, reservedBuses: ['sfx'] });
    engine.play({ id: 1, buffer, bus: 'music' });
    engine.play({ id: 2, buffer });
    engine.play({ id: 3, buffer, bus: 'voice' });
    expect(fake.sources[0].stopCount).toBe(1);
    expect(fake.sources[1].stopCount).toBe(0);
  });

  it('a stolen voice fades and still reports ended', () => {
    const { fake, engine, buffer } = setup({ maxVoices: 1 });
    engine.play({ id: 1, buffer, volume: 0.8, loop: true });
    const gain = fake.gains[6].gain;
    fake.currentTime = 1;
    engine.play({ id: 2, buffer });
    expect(fake.sources[0].stoppedAt).toBe(1.03);
    expect(gain.valueAt(1.015)).toBeCloseTo(0.4);
    expect(gain.valueAt(1.03)).toBe(0);
    expect(engine.ended).toEqual([]);
    fake.currentTime = 1.03;
    engine.update();
    expect(engine.ended).toEqual([1]);
    expect(fake.sources[0].outputs).toEqual([]);
    engine.update();
    expect(engine.ended).toEqual([1]);
  });

  it.each(['stopQuietest', 'stopFarthest'] as const)('%s chooses its group victim', (rule) => {
    const { fake, engine, buffer } = setup({
      concurrency: { hit: { max: 3, rule, retriggerMs: 0 } },
    });
    engine.setListener([100, 0, 0], [0, 0, 0, 1]);
    engine.play({ id: 1, buffer, group: 'hit', volume: 0.8, pos: [101, 0, 0] });
    engine.play({ id: 2, buffer, group: 'hit', volume: 0.1, pos: [80, 0, 0] });
    engine.play({ id: 3, buffer, group: 'hit', volume: 0.5 });
    engine.play({ id: 4, buffer, group: 'hit' });
    expect(fake.sources.map((source) => source.stopCount)).toEqual([0, 1, 0, 0]);
  });

  it('the idle pool never exceeds maxVoices + 8 after 500 short sounds', () => {
    const { fake, engine } = setup({ maxVoices: 2 });
    const buffer = createFakeAudioBuffer(0.01);
    // Reserved voices can exceed the normal cap, exercising overflow disposal.
    for (let id = 1; id <= 500; id += 1) engine.play({ id, buffer, bus: 'music', pos: [1, 0, 0] });
    const pannersBefore = fake.panners.length;
    fake.currentTime = 1;
    engine.update();
    expect(engine.stats().voices).toBe(0);
    const before = fake.gains.length;
    for (let id = 501; id <= 511; id += 1)
      engine.play({ id, buffer, bus: 'music', pos: [1, 0, 0] });
    expect(fake.gains.length - before).toBe(1);
    expect(fake.panners.length - pannersBefore).toBe(1);
  });

  it('the default device cap steals the oldest of 32 non-reserved voices', () => {
    const { fake, engine, buffer } = setup();
    for (let id = 1; id <= 33; id += 1) engine.play({ id, buffer, loop: true });
    expect(fake.sources[0].stopCount).toBe(1);
    expect(fake.sources.slice(1).every((source) => source.stopCount === 0)).toBe(true);
    expect(engine.stats()).toEqual({ voices: 32, reserved: 0, dropped: 0, stolen: 1 });
  });

  it('a retrigger drop leaves the existing handle playing', () => {
    const { fake, engine, buffer } = setup();
    engine.play({ id: 1, buffer });
    engine.play({ id: 1, buffer });
    expect(fake.sources).toHaveLength(1);
    expect(fake.sources[0].stopCount).toBe(0);
    expect(engine.stats().dropped).toBe(1);
  });

  it('group replacement runs before the global cap without stealing twice', () => {
    const { fake, engine, buffer } = setup({
      maxVoices: 2,
      concurrency: { hit: { max: 1, retriggerMs: 0 } },
    });
    engine.play({ id: 1, buffer });
    engine.play({ id: 2, buffer, group: 'hit' });
    engine.play({ id: 3, buffer, group: 'hit' });
    expect(fake.sources.map((source) => source.stopCount)).toEqual([0, 1, 0]);
    expect(engine.stats().stolen).toBe(1);
  });

  it('changing to an unpositioned voice resets its farthest distance to zero', () => {
    const { fake, engine, buffer } = setup({
      concurrency: { hit: { max: 2, rule: 'stopFarthest', retriggerMs: 0 } },
    });
    engine.play({ id: 9, buffer, pos: [100, 0, 0] });
    engine.stop(9);
    engine.play({ id: 1, buffer, group: 'hit' });
    engine.play({ id: 2, buffer, group: 'hit', pos: [1, 0, 0] });
    engine.play({ id: 3, buffer, group: 'hit' });
    expect(fake.sources.map((source) => source.stopCount)).toEqual([1, 0, 1, 0]);
  });

  it('does not retrigger-block after a failed start', () => {
    const { fake, engine, buffer } = setup();
    const create = fake.createBufferSource.bind(fake);
    fake.createBufferSource = () => {
      const source = create();
      source.start = () => {
        throw new Error('closed');
      };
      return source;
    };
    expect(() => {
      engine.play({ id: 1, buffer });
    }).toThrow('closed');
    fake.createBufferSource = create;
    engine.play({ id: 1, buffer });
    expect(engine.stats().voices).toBe(1);
    expect(engine.stats().dropped).toBe(0);
  });
});
