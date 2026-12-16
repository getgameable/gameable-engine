import { describe, expect, it } from 'vitest';
import { FrameInputs, type DeformationFrameInputs } from './frameInputs.js';

function inputs(): DeformationFrameInputs {
  return {
    controls: new Float32Array(8),
    matrices: new Float32Array(32),
    weights: new Float32Array(4),
    axes: new Float32Array(8),
    lipOpen: new Float32Array(2),
    camera: new Float64Array([1, 2, 3]),
    mouth: new Float64Array(60),
    hidden: false,
    bandCap: true,
    corrective: true,
  };
}

const lanes = ['controls', 'matrices', 'weights', 'axes', 'lipOpen', 'camera', 'mouth'] as const;

describe('FrameInputs', () => {
  it('dispatches the first frame, then skips repeated values even in different arrays', () => {
    const next = inputs();
    const frames = new FrameInputs(next);
    expect(frames.changed(next)).toBe(true);
    expect(frames.changed(next)).toBe(false);
    expect(frames.changed(inputs())).toBe(false);
  });

  for (const lane of lanes) {
    it(`copies every ${lane} element and detects in-place changes and returns to an earlier pose`, () => {
      const next = inputs();
      const frames = new FrameInputs(next);
      frames.changed(next);
      for (let i = 0; i < next[lane].length; i++) {
        const before = next[lane][i];
        next[lane][i] = before + 0.25;
        expect(frames.changed(next)).toBe(true);
        expect(frames.changed(next)).toBe(false);
        next[lane][i] = before;
        expect(frames.changed(next)).toBe(true);
        expect(frames.changed(next)).toBe(false);
      }
    });
  }

  for (const flag of ['hidden', 'bandCap', 'corrective'] as const) {
    it(`dispatches when ${flag} changes even with equal numeric inputs`, () => {
      const next = inputs();
      const frames = new FrameInputs(next);
      frames.changed(next);
      next[flag] = !next[flag];
      expect(frames.changed(next)).toBe(true);
      expect(frames.changed(next)).toBe(false);
    });
  }

  for (const readsCamera of [false, true]) {
    it(`camera-only movement reports changed=${String(readsCamera)} when readsCamera=${String(readsCamera)}`, () => {
      const next = inputs();
      const frames = new FrameInputs(next, readsCamera);
      expect(frames.changed(next)).toBe(true);
      next.camera[0] += 1;
      expect(frames.changed(next)).toBe(readsCamera);
      expect(frames.changed(next)).toBe(false);
      // A mouth's own view still matters, even without bound-point harmonics.
      next.mouth[0] += 1;
      expect(frames.changed(next)).toBe(true);
      expect(frames.changed(next)).toBe(false);
      next.controls[0] += 1;
      expect(frames.changed(next)).toBe(true);
      expect(frames.changed(next)).toBe(false);
    });
  }

  it('compares camera doubles exactly without float32 rounding or an epsilon', () => {
    const next = inputs();
    const frames = new FrameInputs(next);
    frames.changed(next);
    next.camera[0] += Number.EPSILON;
    expect(frames.changed(next)).toBe(true);
    expect(frames.changed(next)).toBe(false);
  });

  it('takes a complete snapshot when multiple inputs change together', () => {
    const next = inputs();
    const frames = new FrameInputs(next);
    frames.changed(next);
    for (const lane of lanes) next[lane].fill(2);
    next.hidden = true;
    expect(frames.changed(next)).toBe(true);
    expect(frames.changed(next)).toBe(false);
  });

  it('dispatches again after invalidation, even with identical inputs', () => {
    const next = inputs();
    const frames = new FrameInputs(next);
    frames.changed(next);
    frames.invalidate();
    expect(frames.changed(next)).toBe(true);
    expect(frames.changed(next)).toBe(false);
  });

  it('keeps dispatching non-finite NaN inputs conservatively', () => {
    const next = inputs();
    next.controls[0] = Number.NaN;
    const frames = new FrameInputs(next);
    expect(frames.changed(next)).toBe(true);
    expect(frames.changed(next)).toBe(true);
  });

  it('rejects changing dimensions rather than silently keeping a partial snapshot', () => {
    const next = inputs();
    const frames = new FrameInputs(next);
    frames.changed(next);
    next.controls = new Float32Array(9);
    expect(() => frames.changed(next)).toThrow('input dimensions changed');
  });
});
