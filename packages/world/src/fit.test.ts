import { describe, expect, it } from 'vitest';

import { fitOf } from './fit.js';

describe('fitOf', () => {
  it("fits by the height when the model is the record's shape", () => {
    expect(fitOf([3.998, 0.715, 1.704], [3.967, 0.71, 1.68], 1)).toBeCloseTo(0.715 / 0.71, 6);
  });

  it('fits a model in another unit by its height', () => {
    expect(fitOf([2, 1, 2], [200, 100, 200], 1)).toBeCloseTo(0.01, 9);
  });

  it('takes the width and depth when only the height is short (a lighter copy without its tallest parts)', () => {
    // court-v1.2's road edge: the lighter copy without its cypresses
    expect(fitOf([93.196, 9.351, 81.464], [93.196, 2.456, 81.464], 1)).toBeCloseTo(1, 6);
  });

  it('keeps the height when the width and the depth disagree with each other', () => {
    expect(fitOf([4, 2, 1], [1, 0.5, 2], 1)).toBeCloseTo(4, 9);
  });

  it('keeps the height when it agrees with one other side', () => {
    expect(fitOf([2, 1, 2], [1, 0.5, 1.9], 1)).toBeCloseTo(2, 9);
  });

  it('falls back to the given scale for a model with no height', () => {
    expect(fitOf([1, 1, 1], [1, 0, 1], 0.5)).toBe(0.5);
  });

  it('fits a flat record by its height when the record has no width', () => {
    expect(fitOf([0, 1, 0], [0, 0.5, 0], 1)).toBeCloseTo(2, 9);
  });
});
