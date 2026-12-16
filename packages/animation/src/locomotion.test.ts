import { describe, expect, it } from 'vitest';

import {
  advanceLocomotionPhase,
  blendLocomotion,
  createLocomotionBlend,
  createLocomotionPhase,
  readStrides,
  type LocomotionIndex,
  sortLocomotionClips,
  timeScaleFor,
  validateLocomotionIndex,
  writeLocomotionWeights,
} from './locomotion';

/** A three-clip blend space: idle, walk, run. */
const INDEX: LocomotionIndex = {
  clips: [
    { name: 'run', file: 'run.glb', loop: true, speed: 4 },
    { name: 'idle', file: 'idle.glb', loop: true, speed: 0 },
    { name: 'walk', file: 'walk.glb', loop: true, speed: 1.4 },
  ],
};

describe('sortLocomotionClips', () => {
  it('orders by authored speed and does not mutate the index', () => {
    const sorted = sortLocomotionClips(INDEX);
    expect(sorted.map((c) => c.name)).toEqual(['idle', 'walk', 'run']);
    expect(INDEX.clips[0].name).toBe('run');
  });
});

describe('blendLocomotion', () => {
  const sorted = sortLocomotionClips(INDEX);
  const out = createLocomotionBlend();

  it('clamps to idle at a standstill', () => {
    blendLocomotion(sorted, 0, out);
    expect(out.a).toBe('idle');
    expect(out.b).toBe('idle');
    expect(out.alpha).toBe(0);
    expect(out.timeScale).toBe(1);
  });

  it('brackets idle and walk at a slow speed', () => {
    blendLocomotion(sorted, 0.7, out);
    expect(out.a).toBe('idle');
    expect(out.b).toBe('walk');
    expect(out.alpha).toBeCloseTo(0.5, 6);
  });

  it('lands exactly on a clip at its authored speed', () => {
    blendLocomotion(sorted, 1.4, out);
    expect(out.alpha).toBeCloseTo(1, 6);
    expect(out.b).toBe('walk');
  });

  it('brackets walk and run in between, each at the rate that carries the ground speed', () => {
    blendLocomotion(sorted, 2.7, out);
    expect(out.a).toBe('walk');
    expect(out.b).toBe('run');
    expect(out.alpha).toBeCloseTo(0.5, 6);
    expect(out.timeScale).toBeCloseTo(2.7 / 1.4, 6);
    expect(out.timeScaleB).toBeCloseTo(2.7 / 4, 6);
  });

  it('clamps above the fastest clip and speeds its playback instead', () => {
    blendLocomotion(sorted, 6, out);
    expect(out.a).toBe('run');
    expect(out.b).toBe('run');
    expect(out.timeScale).toBeCloseTo(1.5, 6);
  });

  it('never stretches the stride past the usable range', () => {
    blendLocomotion(sorted, 100, out);
    expect(out.timeScale).toBe(2);
  });

  it('treats a negative speed as a standstill', () => {
    blendLocomotion(sorted, -3, out);
    expect(out.a).toBe('idle');
  });

  it('degrades to the single clip it has', () => {
    blendLocomotion(sortLocomotionClips({ clips: [INDEX.clips[0]] }), 2, out);
    expect(out.a).toBe('run');
    expect(out.b).toBe('run');
  });

  it('returns nothing for an empty blend space', () => {
    blendLocomotion([], 2, out);
    expect(out.a).toBeNull();
  });
});

describe('timeScaleFor', () => {
  it('is 1 for an in-place idle', () => {
    expect(timeScaleFor(3, 0)).toBe(1);
  });

  it('matches the stride to the ground speed', () => {
    expect(timeScaleFor(2.1, 1.4)).toBeCloseTo(1.5, 6);
  });

  it('clamps to [0.5, 2]', () => {
    expect(timeScaleFor(0.01, 1.4)).toBe(0.5);
    expect(timeScaleFor(14, 1.4)).toBe(2);
  });
});

describe('writeLocomotionWeights', () => {
  it('writes one weight for a clamped blend and two for a bracketed one', () => {
    const sorted = sortLocomotionClips(INDEX);
    const weights = new Map<string, number>();
    const speeds = new Map<string, number>();

    writeLocomotionWeights(blendLocomotion(sorted, 0, createLocomotionBlend()), weights, speeds);
    expect([...weights]).toEqual([['idle', 1]]);

    writeLocomotionWeights(blendLocomotion(sorted, 0.7, createLocomotionBlend()), weights, speeds);
    expect(weights.get('idle')).toBeCloseTo(0.5, 6);
    expect(weights.get('walk')).toBeCloseTo(0.5, 6);
    expect(speeds.get('idle')).toBe(1);
    expect(speeds.get('walk')).toBeCloseTo(0.5, 6);
  });
});

describe('advanceLocomotionPhase', () => {
  const sorted = sortLocomotionClips(INDEX);
  const speeds = new Map(sorted.map((c) => [c.name, c.speed]));
  const durations = new Map([
    ['idle', 2.5],
    ['walk', 1.4],
    ['run', 0.7],
  ]);

  /** The ground speed the mix carries at the phase's cadence: the test's own sum. */
  function carried(blend: ReturnType<typeof createLocomotionBlend>, cadence: number): number {
    if (blend.a === null || blend.b === null) return 0;
    const same = blend.a === blend.b;
    const wa = same ? 1 : 1 - blend.alpha;
    const wb = same ? 0 : blend.alpha;
    const travel = (name: string, w: number): number =>
      w * (speeds.get(name) ?? 0) * cadence * (durations.get(name) ?? 0);
    return travel(blend.a, wa) + travel(blend.b, wb);
  }

  it('runs a held backward gait at a negative rate while keeping phase and clip time in range', () => {
    const phase = createLocomotionPhase();
    const times = new Map<string, number>();
    const blend = blendLocomotion(sorted, 6, createLocomotionBlend());
    advanceLocomotionPhase(blend, 6, speeds, durations, 0.1, phase, times, undefined, -1);
    expect(phase.phase).toBeCloseTo(1 - 0.15 / 0.7, 6);
    expect(times.get('run')).toBeCloseTo(0.7 - 0.15, 6);
    expect(phase.looped).toBe(1);
  });

  it('cycles one clip at its own rate when it has the whole weight', () => {
    const phase = createLocomotionPhase();
    const times = new Map<string, number>();
    const blend = blendLocomotion(sorted, 6, createLocomotionBlend());
    advanceLocomotionPhase(blend, 6, speeds, durations, 0.1, phase, times);
    // The run at 6 m/s plays at 1.5: 0.1 s of wall clock is 0.15 s of clip, 0.214 of a cycle.
    expect(phase.phase).toBeCloseTo(0.15 / 0.7, 6);
    expect(times.get('run')).toBeCloseTo(0.15, 6);
    expect(times.size).toBe(1);
  });

  it('puts both clips of a bracket on one phase, at the cadence that carries the ground speed', () => {
    const phase = createLocomotionPhase();
    const times = new Map<string, number>();
    const blend = blendLocomotion(sorted, 2.7, createLocomotionBlend());
    advanceLocomotionPhase(blend, 2.7, speeds, durations, 0.05, phase, times);
    const cadence = phase.phase / 0.05;
    expect(carried(blend, cadence)).toBeCloseTo(2.7, 6);
    expect(times.get('walk')).toBeCloseTo(phase.phase * 1.4, 6);
    expect(times.get('run')).toBeCloseTo(phase.phase * 0.7, 6);
  });

  it('turns clips that say their strides to one landing, a two-stride loop at half a loop a cycle', () => {
    // The walk holds two strides and its left foot lands a quarter in; the run holds one.
    const strides = new Map([
      ['walk', { strides: 2, offset: 0.25 }],
      ['run', { strides: 1, offset: 0.5 }],
    ]);
    const phase = createLocomotionPhase();
    const times = new Map<string, number>();
    const blend = blendLocomotion(sorted, 2.7, createLocomotionBlend());
    advanceLocomotionPhase(blend, 2.7, speeds, durations, 0.05, phase, times, strides);
    // One cycle is one stride: the walk gives half its loop to it, the run all of it.
    const cadence = phase.phase / 0.05;
    const wa = 1 - blend.alpha;
    const walk = speeds.get('walk') ?? 0;
    const run = speeds.get('run') ?? 0;
    expect(wa * walk * cadence * (1.4 / 2) + blend.alpha * run * cadence * 0.7).toBeCloseTo(2.7, 6);
    expect(times.get('walk')).toBeCloseTo((phase.phase / 2 + 0.25) * 1.4, 6);
    expect(times.get('run')).toBeCloseTo(((phase.phase + 0.5) % 1) * 0.7, 6);
    // The second stride of the walk is the second half of its loop.
    phase.phase = 0.99;
    advanceLocomotionPhase(blend, 2.7, speeds, durations, 0.05, phase, times, strides);
    expect(phase.cycle).toBe(1);
    expect(times.get('walk')).toBeCloseTo(((1 + phase.phase) / 2 + 0.25) * 1.4, 6);
  });

  it("reads a loop's strides and its left landing off its contacts", () => {
    const track = (text: string): number[] => Array.from(text, (c) => (c === '1' ? 1 : 0));
    // Two strides; the left foot lands at frame 5 of 20; a one-frame flicker is not a stance.
    expect(
      readStrides({
        left: track('00000111100100011110'),
        right: track('11100000011100000001'),
        fps: 30,
        authored: true,
      }),
    ).toEqual({ strides: 2, offset: 0.25 });
    // A stance across the seam is one stance, from where it begins.
    expect(
      readStrides({
        left: track('1100000011'),
        right: track('0001110000'),
        fps: 30,
        authored: true,
      }),
    ).toEqual({ strides: 1, offset: 0.8 });
    // Nothing said: one stride from the loop's start.
    expect(
      readStrides({ left: track('0000'), right: track('0000'), fps: 30, authored: false }),
    ).toEqual({ strides: 1, offset: 0 });
  });

  it('leaves an in-place idle to the mixer and still carries the ground speed', () => {
    const phase = createLocomotionPhase();
    const times = new Map<string, number>();
    const blend = blendLocomotion(sorted, 0.7, createLocomotionBlend());
    advanceLocomotionPhase(blend, 0.7, speeds, durations, 0.05, phase, times);
    expect(times.has('idle')).toBe(false);
    expect(times.has('walk')).toBe(true);
    const cadence = phase.phase / 0.05;
    expect(carried(blend, cadence)).toBeCloseTo(0.7, 6);
    // At half weight the walk plays at its own rate: its feet carry half of 1.4.
    expect(cadence).toBeCloseTo(1 / 1.4, 6);
  });

  it('holds still at a standstill and wraps with a loop count', () => {
    const phase = createLocomotionPhase();
    const times = new Map<string, number>();
    const still = blendLocomotion(sorted, 0, createLocomotionBlend());
    advanceLocomotionPhase(still, 0, speeds, durations, 1, phase, times);
    expect(phase.phase).toBe(0);
    expect(times.size).toBe(0);
    phase.phase = 0.9;
    const run = blendLocomotion(sorted, 4, createLocomotionBlend());
    advanceLocomotionPhase(run, 4, speeds, durations, 0.14, phase, times);
    expect(phase.looped).toBe(1);
    expect(phase.phase).toBeCloseTo(0.1, 6);
  });
});

describe('validateLocomotionIndex', () => {
  it('accepts a well-formed index and defaults loop to true', () => {
    const index = validateLocomotionIndex({
      clips: [{ name: 'idle', file: 'idle.glb', speed: 0 }],
    });
    expect(index.clips[0].loop).toBe(true);
  });

  it('rejects the shapes an offline tool can get wrong', () => {
    expect(() => validateLocomotionIndex(null)).toThrow(/expected an object/);
    expect(() => validateLocomotionIndex({})).toThrow(/must be an array/);
    expect(() => validateLocomotionIndex({ clips: [{ file: 'a.glb', speed: 0 }] })).toThrow(/name/);
    expect(() => validateLocomotionIndex({ clips: [{ name: 'a', speed: 0 }] })).toThrow(/file/);
    expect(() => validateLocomotionIndex({ clips: [{ name: 'a', file: 'a.glb' }] })).toThrow(
      /speed/,
    );
    expect(() =>
      validateLocomotionIndex({ clips: [{ name: 'a', file: 'a.glb', speed: -1 }] }),
    ).toThrow(/speed/);
  });
});
