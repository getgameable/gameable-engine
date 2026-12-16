import { describe, expect, it } from 'vitest';

import { createAudioEngine } from './engine';
import { FX_PRESETS } from './fx';
import { asAudioContext, createFakeAudioContext } from './testing/fakeAudioContext';

/** Gains the engine creates before any effect: four buses and the two music decks. */
const ENGINE_GAINS = 6;

function setup() {
  const fake = createFakeAudioContext();
  const engine = createAudioEngine({ context: asAudioContext(fake) });
  return { fake, engine };
}

describe('bus effects', () => {
  it('builds the dry and wet paths once, including master effects, and tears down every node', () => {
    const { fake, engine } = setup();
    expect(fake.biquads).toHaveLength(0);
    engine.setBusFx('sfx', { preset: 'room' });
    const [high, low] = fake.biquads;
    const [convolver] = fake.convolvers;
    const [compressor] = fake.compressors;
    const [dry, wet] = fake.gains.slice(ENGINE_GAINS);
    expect(fake.gains[1].outputs).toEqual([high]);
    expect(high.type).toBe('highpass');
    expect(high.outputs).toEqual([low]);
    expect(low.type).toBe('lowpass');
    expect(low.outputs).toEqual([dry, convolver]);
    expect(dry.gain.value).toBe(1);
    expect(dry.outputs).toEqual([compressor]);
    expect(convolver.outputs).toEqual([wet]);
    expect(wet.outputs).toEqual([compressor]);
    expect(compressor.outputs).toEqual([fake.gains[0]]);
    engine.setBusFx('sfx', { preset: 'hall' });
    expect(fake.biquads).toHaveLength(2);
    expect(fake.gains[1].outputs).toEqual([high]);
    engine.setBusFx('master', { preset: 'radio' });
    expect(fake.gains[0].outputs).toEqual([fake.biquads[2]]);
    expect(fake.compressors[1].outputs).toEqual([fake.destination]);
    engine.dispose();
    for (const node of [...fake.gains, ...fake.biquads, ...fake.convolvers, ...fake.compressors]) {
      expect(node.outputs).toEqual([]);
    }
    expect(convolver.buffer).toBeNull();
  });

  const expected = [
    [0, 0, 10, 22000, false],
    [0.18, 0.6, 10, 22000, false],
    [0.32, 2.4, 10, 22000, false],
    [0.45, 3.5, 10, 9000, false],
    [0.2, 1.5, 10, 500, false],
    [0, 0, 400, 3200, true],
    [0, 0, 10, 900, false],
    [0.25, 1.8, 10, 22000, true],
  ] as const;
  it.each(FX_PRESETS)('applies %s and resets every field from the previous preset', (preset) => {
    const { fake, engine } = setup();
    engine.setBusFx('voice', { reverb: 0.9, lowpassHz: 100, highpassHz: 800, compressor: true });
    engine.setBusFx('voice', {
      preset,
      reverb: undefined,
      lowpassHz: undefined,
      highpassHz: undefined,
      compressor: undefined,
    });
    const [wet, ir, high, low, on] = expected[FX_PRESETS.indexOf(preset)];
    expect(fake.gains[ENGINE_GAINS + 1].gain.value).toBe(wet);
    expect(fake.biquads[0].frequency.value).toBe(high);
    expect(fake.biquads[1].frequency.value).toBe(low);
    const compressor = fake.compressors[0];
    expect(compressor.threshold.value).toBe(on ? -18 : 0);
    expect(compressor.knee.value).toBe(on ? 12 : 0);
    expect(compressor.ratio.value).toBe(on ? 4 : 1);
    expect(compressor.attack.value).toBe(0.003);
    expect(compressor.release.value).toBe(0.25);
    if (ir) expect(fake.convolvers[0].buffer?.length).toBe(Math.round(ir * fake.sampleRate));
  });

  it('overrides every field, including false and zero; uses the default IR for dry reverb', () => {
    const { fake, engine } = setup();
    engine.setBusFx('sfx', {
      preset: 'arena',
      reverb: 0,
      lowpassHz: 1234,
      highpassHz: 123,
      compressor: false,
    });
    expect(fake.gains[ENGINE_GAINS + 1].gain.value).toBe(0);
    expect(fake.biquads[0].frequency.value).toBe(123);
    expect(fake.biquads[1].frequency.value).toBe(1234);
    expect(fake.compressors[0].ratio.value).toBe(1);
    engine.setBusFx('sfx', { reverb: 0.5 });
    expect(fake.convolvers[0].buffer?.duration).toBe(1.2);
  });

  it('ramps from transparent values on the context clock', () => {
    const { fake, engine } = setup();
    fake.currentTime = 3;
    engine.setBusFx('sfx', { preset: 'underwater', compressor: true }, 1000);
    const low = fake.biquads[1].frequency;
    expect(low.events.slice(0, 3)).toEqual([
      { type: 'cancelScheduledValues', time: 3 },
      { type: 'setValueAtTime', value: 22000, time: 3 },
      { type: 'linearRampToValueAtTime', value: 500, time: 4 },
    ]);
    expect(low.valueAt(3.5)).toBe(11250);
    expect(fake.gains[ENGINE_GAINS + 1].gain.valueAt(3.5)).toBeCloseTo(0.1);
    expect(fake.compressors[0].ratio.valueAt(3.5)).toBeCloseTo(2.5);
    fake.currentTime = 4;
    engine.setBusFx('sfx', { preset: 'dry' });
    expect(low.valueAt(4)).toBe(22000);
  });

  it('generates deterministic decaying stereo noise and caches it per engine and length', () => {
    const a = setup();
    const b = setup();
    a.engine.setBusFx('sfx', { preset: 'room' });
    b.engine.setBusFx('sfx', { preset: 'room' });
    const impulse = a.fake.convolvers[0].buffer!;
    const other = b.fake.convolvers[0].buffer!;
    expect(impulse).not.toBe(other);
    expect(impulse.numberOfChannels).toBe(2);
    expect(impulse.length).toBe(Math.round(0.6 * a.fake.sampleRate));
    expect(a.fake.convolvers[0].normalize).toBe(true);
    for (let channel = 0; channel < 2; channel += 1) {
      const samples = impulse.getChannelData(channel);
      expect(samples).toEqual(other.getChannelData(channel));
      let head = 0;
      let tail = 0;
      for (let i = 0; i < 1000; i += 1) {
        head += samples[i] ** 2;
        tail += samples[samples.length - 1000 + i] ** 2;
      }
      expect(tail / head).toBeLessThan(0.00001);
    }
    expect(impulse.getChannelData(0)).not.toEqual(impulse.getChannelData(1));
    a.engine.setBusFx('music', { preset: 'room' });
    expect(a.fake.convolvers[1].buffer).toBe(impulse);
    a.engine.setBusFx('sfx', { preset: 'hall' });
    expect(a.fake.convolvers[0].buffer).not.toBe(impulse);
    a.engine.setBusFx('sfx', { preset: 'room' });
    expect(a.fake.convolvers[0].buffer).toBe(impulse);
  });
});
